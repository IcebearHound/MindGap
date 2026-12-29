// The build step prepends { version, records, readers, launches } to this classic service worker.
// No dynamic code, imports, push messages or background sync.
const scope = self.registration.scope;
if (new URL(scope).pathname !== '/MindGap/' || scope !== new URL('./', self.location.href).href)
  throw Error('无效的知隙离线范围。');
const namespace = 'mindgap-offline:1:' + scope;
const readers = new Set(build.readers);
const items = build.records.map(([path, size, hash, core]) => ({
  path,
  size,
  hash,
  core,
  sample: path.endsWith('.wav'),
  reading: core || readers.has(path),
  url: new URL(path, scope).href,
  key: new URL('.offline/' + hash + '/' + path, scope).href,
}));
const index = items.find((x) => x.path === 'index.html');
const byUrl = new Map(items.map((x) => [x.url, x]));
byUrl.set(scope, index);
const launches = new Set(build.launches.map((path) => new URL(path, scope).href));
const size = (list) => list.reduce((n, item) => n + item.size, 0);
const total = size(items);
const open = () => caches.open(namespace);
let downloading = false,
  epoch = 0;
const writes = new Set();

function textError(e) {
  if (e?.name === 'QuotaExceededError') return '剩余空间不足。请先释放设备存储空间，再继续下载。';
  if (e?.name === 'AbortError') return '下载已取消，已完成的文件会保留。';
  if (e instanceof OfflineError) return e.message;
  return '下载中断。请检查网络与存储空间，稍后可继续下载。';
}
class OfflineError extends Error {}

// Never put a response into Cache Storage merely because its URL matches.
// A newly published, unversioned model can otherwise enter an older release.
// Verify the exact decoded bytes, and keep no cookies or response metadata.
async function retrieve(item, signal, advance, cache = 'no-store') {
  const timer = new AbortController();
  const abort = () => timer.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  let timeout;
  function keepAlive() {
    clearTimeout(timeout);
    timeout = setTimeout(abort, 35000);
  }
  keepAlive();
  try {
    const response = await fetch(item.url, {
      mode: 'same-origin',
      credentials: 'omit',
      redirect: 'error',
      cache,
      referrerPolicy: 'no-referrer',
      signal: timer.signal,
    });
    if (
      response.status !== 200 ||
      response.redirected ||
      !response.body ||
      /private|no-store/i.test(response.headers.get('Cache-Control') || '')
    )
      throw new OfflineError('资源暂不可用，请联网检查更新后重试。');
    const reader = response.body.getReader();
    const bytes = new Uint8Array(item.size);
    let offset = 0;
    const changed = '网页资源已更新或下载不完整。请检查更新，关闭知隙的所有窗口后重新打开。';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      keepAlive();
      if (offset + value.length > item.size) throw new OfflineError(changed);
      bytes.set(value, offset);
      offset += value.length;
      advance?.(value.length);
    }
    if (offset !== item.size) throw new OfflineError(changed);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-384', bytes));
    if (hash.some((b, i) => b !== parseInt(item.hash.slice(2 * i, 2 * i + 2), 16)))
      throw new OfflineError(changed);
    const ext = item.path.split('.').at(-1);
    const type =
      {
        js: 'text/javascript',
        mjs: 'text/javascript',
        wasm: 'application/wasm',
        wav: 'audio/wav',
        html: 'text/html; charset=utf-8',
        webmanifest: 'application/manifest+json',
      }[ext] ||
      response.headers.get('Content-Type') ||
      'application/octet-stream';
    return new Response(bytes, { headers: { 'Content-Type': type, 'Content-Length': String(bytes.length) } });
  } catch (error) {
    if (!signal?.aborted && timer.signal.aborted)
      throw new OfflineError('网络响应超时，请检查连接后继续下载。');
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
    abort();
  }
}

// A new tab has often just downloaded the same hashed startup files.
// Read those bytes once from the browser cache if possible. They must
// still pass the exact same size and digest checks as a fresh download.
// Mutable paths always bypass the HTTP cache, even on a fast redeploy.
async function startup(item) {
  if (/^assets\/[\w.-]+-[\w-]{8}\.(?:js|css|woff2?)$/.test(item.path)) {
    try {
      return await retrieve(item, undefined, undefined, 'force-cache');
    } catch (error) {
      if (!(error instanceof OfflineError)) throw error;
    }
  }
  return retrieve(item);
}
async function remember(store, item, response) {
  const job = store.put(item.key, response);
  writes.add(job);
  try {
    await job;
  } finally {
    writes.delete(job);
  }
}
async function inventory(store) {
  const keys = new Set((await store.keys()).map((request) => request.url));
  const missing = items.filter((i) => !keys.has(i.key));
  return {
    missing,
    info: {
      total,
      saved: total - size(missing),
      optional: size(items.filter((i) => !i.core && keys.has(i.key))),
      readingMissing: size(missing.filter((i) => i.reading)),
      sampleMissing: size(missing.filter((i) => i.sample)),
      complete: missing.length === 0,
      downloading,
    },
  };
}
async function pool(list, concurrency, work) {
  let pos = 0,
    error;
  const run = async () => {
    while (pos < list.length && !error) {
      const item = list[pos++];
      try {
        await work(item);
      } catch (e) {
        error ??= e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, run));
  if (error) throw error;
}

// Wait for every existing window before activation. Older tabs keep their
// exact entry point. Shared bytes from unchanged resources stay in place.
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const store = await open();
      const { missing } = await inventory(store);
      const added = [];
      try {
        await pool(
          missing.filter((i) => i.core),
          3,
          async (i) => {
            await remember(store, i, await startup(i));
            added.push(i.key);
          },
        );
      } catch (error) {
        await Promise.all(added.map((k) => store.delete(k)));
        throw error;
      }
    })(),
  ),
);
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      const store = await open();
      const keep = new Set(items.map((i) => i.key));
      for (const req of await store.keys()) {
        if (req.url.startsWith(scope + '.offline/') && !keep.has(req.url)) await store.delete(req);
      }
    })(),
  ),
);

// The demo recording is a public build asset. Media elements issue range
// requests even for a first play. Store one full file; never cache a 206.
async function audioRange(response, header, total) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  const invalid = () => new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + total } });
  if (!match || (!match[1] && !match[2])) return invalid();
  const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
  if (start > end || start >= total) return invalid();
  return new Response((await response.blob()).slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': 'audio/wav',
      'Accept-Ranges': 'bytes',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
      'Content-Length': String(end - start + 1),
    },
  });
}
async function serve(item, range) {
  const started = epoch;
  const store = await open().catch(() => null);
  let response = await store?.match(item.key).catch(() => null);
  if (!response) {
    response = await retrieve(item);
    if (store && (item.core || started === epoch)) {
      // Quota loss must not break a verified online read.
      await remember(store, item, response.clone()).catch(() => {});
    }
  }
  return range ? audioRange(response, range, item.size) : response;
}
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.cache === 'no-store' || req.headers.has('authorization')) return;
  // Chromium can preserve fragments in navigation requests. Reuse the
  // verified start page only for exact shortcuts from this build's manifest.
  const item = req.mode === 'navigate' && launches.has(req.url) ? index : byUrl.get(req.url);
  if (!item) return;
  const range = req.headers.get('Range');
  if (range && !item.path.endsWith('.wav')) return;
  event.respondWith(serve(item, range));
});

async function fill(store, port, op) {
  if (downloading) throw new OfflineError('另一个窗口正在下载离线包。');
  downloading = true;
  const ctrl = new AbortController();
  port.onmessage = (e) => {
    if (e.data === 'cancel') ctrl.abort();
  };
  let last = 0;
  try {
    const { missing } = await inventory(store);
    const pending = op === 'fill' ? missing : missing.filter((i) => i[op]);
    const remaining = size(pending);
    if (!remaining) return;
    const target = op === 'fill' ? total : remaining;
    let loaded = target - remaining;
    const capacity = await self.navigator.storage?.estimate?.().catch(() => null);
    if (capacity?.quota && capacity.quota - (capacity.usage || 0) < remaining + 8 * 1024 * 1024) {
      throw new OfflineError('可用空间不足。请先释放存储空间，给学习资料留出余量。');
    }
    function advance(n) {
      loaded += n;
      if (Date.now() - last < 120) return;
      last = Date.now();
      port.postMessage({ type: 'progress', loaded, total: target });
    }
    advance(0);
    async function save(i) {
      try {
        ctrl.signal.throwIfAborted();
        const response = await retrieve(i, ctrl.signal, advance);
        ctrl.signal.throwIfAborted();
        await remember(store, i, response);
      } catch (e) {
        ctrl.abort();
        throw e;
      }
    }
    // Keep memory use predictable on phones. Only parallelise small files.
    await pool(
      pending.filter((i) => i.size < 1024 * 1024),
      4,
      save,
    );
    await pool(
      pending.filter((i) => i.size >= 1024 * 1024),
      1,
      save,
    );
    ctrl.signal.throwIfAborted();
  } finally {
    port.onmessage = null;
    downloading = false;
  }
}

async function command(msg, port) {
  const store = await open();
  if (msg.op === 'start') {
    await self.clients.claim();
    // Assets in use before the first activation (fonts, lazy chunks) may
    // have missed the fetch handler. Never treat a client URL as a fetch URL.
    const used = new Set(Array.isArray(msg.loaded) ? msg.loaded.slice(0, 200) : []);
    const { missing } = await inventory(store);
    const started = epoch;
    await pool(
      missing.filter((i) => used.has(i.path) && /^assets\/.+\.(woff2?|js)$/.test(i.path)),
      3,
      async (i) => {
        // The first page can go offline as soon as we claim it. Do not
        // queue speculative font or module fetches after it disconnects.
        if (started !== epoch || self.navigator.onLine === false) return;
        const response = await startup(i).catch(() => null);
        if (response && started === epoch) await remember(store, i, response).catch(() => {});
      },
    );
  } else if (msg.op === 'clear') {
    if (downloading) throw new OfflineError('请先取消正在进行的离线下载。');
    epoch++;
    await Promise.allSettled([...writes]);
    const extras = new Set(items.filter((i) => !i.core).map((i) => i.key));
    const requests = await store.keys();
    await pool(
      requests.filter((req) => extras.has(req.url)),
      4,
      (req) => store.delete(req),
    );
  } else if (msg.op === 'fill' || msg.op === 'reading' || msg.op === 'sample') {
    await fill(store, port, msg.op);
  } else if (msg.op !== 'status') throw new OfflineError('不支持此操作。');
  const { info } = await inventory(store);
  if (msg.op === 'reading' && info.readingMissing) throw new OfflineError('阅读包还没存完整，请继续下载。');
  if (msg.op === 'sample' && info.sampleMissing) throw new OfflineError('示例录音还没存完整，请继续下载。');
  if (msg.op === 'fill' && !info.complete) throw new OfflineError('离线包暂未存完整，请检查可用空间后继续。');
  return info;
}
self.addEventListener('message', (event) => {
  const port = event.ports[0],
    msg = event.data;
  if (!port || msg?.kind !== 'mindgap-web' || event.source?.type !== 'window') return;
  const client = new URL(event.source.url);
  if (
    client.origin !== self.location.origin ||
    !byUrl.has(client.origin + client.pathname) ||
    byUrl.get(client.origin + client.pathname) !== index
  )
    return;
  if (msg.version !== build.version) {
    port.postMessage({ type: 'error', message: '网页版本不一致。请关闭所有知隙窗口，再重新打开。' });
    port.close();
    return;
  }
  event.waitUntil(
    command(msg, port)
      .then(
        (info) => port.postMessage({ type: 'done', info }),
        (e) => port.postMessage({ type: 'error', message: textError(e) }),
      )
      .finally(() => port.close()),
  );
});
