import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';

type Build = { version: string; records: [string, number, string, boolean][]; readers: string[] };
const { publicAsset, packagePwa } = createRequire(import.meta.url)('../tools/pwa.mjs') as {
  publicAsset: (path: string) => boolean;
  packagePwa: (path: string) => Build;
};
const scope = 'https://sample.invalid/MindGap/';
const shared = fileURLToPath(new URL('../../.work/pwa/', import.meta.url));
function fixture(t: test.TestContext) {
  mkdirSync(shared, { recursive: true });
  const dir = mkdtempSync(join(shared, 'unit-'));
  t.after(() => {
    if (dirname(dir) === join(shared, '.').replace(/[\\/]$/, '') && basename(dir).startsWith('unit-'))
      rmSync(dir, { recursive: true });
  });
  for (const folder of ['assets', 'models/bge', 'models/temp'])
    mkdirSync(join(dir, folder), { recursive: true });
  const write = (path: string, text: string) => writeFileSync(join(dir, path), text);
  write(
    'index.html',
    '<!DOCTYPE html><html><head><script type="module" src="./assets/index-12345678.js"></script></head></html>',
  );
  copyFileSync(new URL('../studio/public/logo.svg', import.meta.url), join(dir, 'logo.svg'));
  write('touch.png', 'sample image fixture');
  write('assets/index-12345678.js', 'void 0');
  write('assets/lecture-ABCDEFGH.wav', '123456789');
  write('models/bge/vocab.txt', 'first');
  write('models/temp/account.json', 'not a public asset');
  write('private.txt', 'unlisted');
  return { dir, write };
}
test('只允许发布清单中的课堂静态资源，不纳入备份、二维码、账号或第三方资源', () => {
  for (const path of [
    'index.html',
    'manifest.webmanifest',
    'quick-review.png',
    'reading-android.png',
    'assets/semantic.worker-HGs34__1.js',
    'assets/queue-lesson-12345678.pdf',
    'assets/queue-projection-aBc21__x.png',
    'assets/queue-chalk-89az__xD.jpg',
    'reader/pdf/cmaps/A1.bcmap',
    'ort/ort-wasm-simd-threaded.wasm',
    'models/bge/model_quantized.onnx',
  ])
    assert.ok(publicAsset(path), path);
  for (const path of [
    '.env',
    'account.json',
    'quick-mine.png',
    'quick-resume.svg',
    'quick-record.png?title=personal',
    'reading-other.png',
    'network.txt',
    'mindgap-sw.js',
    'assets/qrcode-ABCDEFGH.png',
    'assets/notes-ABCDEFGH.pdf',
    'assets/queue-lesson-ABCDEFGH.png',
    'assets/queue-projection-ABCDEFGH.pdf',
    'assets/queue-projection.png',
    'assets/queue-chalk-ABCDEFGH.jpeg',
    'assets/queue-chalk.jpg',
    'assets/classroom-ABCDEFGH.jpg',
    'assets/link.mgpack',
    'models/bge/user.json',
    'models/perception/tokens.txt?v=1',
    'assets/profile.js',
    'reader/pdf/../../x.js',
    'https://example.com/assets/index-12345678.js',
    '../index.html',
    '/sibling/index.html',
  ])
    assert.ok(!publicAsset(path), path);
});
test('按需打开的小模块和共享依赖首次安装即离线可用，不接受课堂文件或缺失文件', (t) => {
  const { dir, write } = fixture(t);
  const entry = (files: string) =>
    write(
      'index.html',
      '<!DOCTYPE html><html><head><meta name="mindgap-shell" content="' +
        files +
        '"><script type="module" src="./assets/index-12345678.js"></script></head></html>',
    );
  for (const name of [
    'assets/Session-abcdefgh.js',
    'assets/Records-abcdefgh.js',
    'assets/Session-abcdefgh.css',
  ])
    write(name, '/* deferred */');
  entry('assets/Session-abcdefgh.js assets/Records-abcdefgh.js assets/Session-abcdefgh.css');
  const result = packagePwa(dir);
  assert.ok(
    result.records.filter((x) => x[0].endsWith('.js') || x[0].endsWith('.css')).every((row) => row[3]),
  );
  assert.deepEqual(packagePwa(dir), result);
  entry('assets/lecture-ABCDEFGH.wav');
  assert.throws(() => packagePwa(dir), /不接受/);
  entry('assets/Sketch-00000000.js');
  assert.throws(() => packagePwa(dir), /缺少/);
});

test('构建可重复，内容而非时间决定版本；图标和作用域可直接用于项目子目录', (t) => {
  const { dir, write } = fixture(t);
  const a = packagePwa(dir);
  assert.deepEqual(packagePwa(dir), a);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.webmanifest'), 'utf8'));
  for (const key of ['start_url', 'scope', 'id']) assert.equal(new URL(manifest[key], scope).href, scope);
  assert.equal(manifest.display, 'standalone');
  assert.deepEqual(
    manifest.shortcuts,
    [
      ['resume', '继续学习'],
      ['record', '开始记课'],
      ['review', '复习'],
    ].map(([action, name]) => ({
      name,
      url: './#open/' + action,
      icons: [{ src: './quick-' + action + '.png', type: 'image/png', sizes: '96x96' }],
    })),
  );
  for (const entry of manifest.shortcuts) {
    assert.equal(new URL(entry.url, scope).pathname, '/MindGap/');
    const file = entry.icons[0].src.slice(2);
    const bytes = readFileSync(join(dir, file));
    assert.equal(bytes.readUInt32BE(16), 96);
    assert.equal(bytes.readUInt32BE(20), 96);
    assert.ok(a.records.find(([path]) => path === file)?.[3]);
  }
  const art = a.records.find(([path]) => path === 'reading-android.png');
  assert.ok(art && art[1] < 125000 && !art[3]);
  assert.ok(!a.readers.includes('reading-android.png'));
  for (const icon of manifest.icons.filter((i: { sizes: string }) => i.sizes === '512x512')) {
    const data = readFileSync(join(dir, icon.src));
    assert.equal(data.readUint32BE(16), 512);
    assert.equal(data.readUint32BE(20), 512);
  }
  const text = readFileSync(join(dir, 'index.html'), 'utf8');
  assert.equal(text.match(/rel="manifest"/g)?.length, 1);
  assert.equal(a.records.find((row) => row[0] === 'models/bge/vocab.txt')?.[3], false);
  assert.ok(a.records.find((row) => row[0] === 'assets/index-12345678.js')?.[3]);
  assert.ok(!a.records.some((row) => row[0].includes('account') || row[0].includes('private')));
  write('private.txt', 'ignored');
  assert.equal(packagePwa(dir).version, a.version);
  write('models/bge/vocab.txt', 'other');
  assert.notEqual(packagePwa(dir).version, a.version);
});

type Cache = Map<string, Response>;
function worker(dir: string, cache: Cache, http = new Map<string, Response>()) {
  const hooks: Record<string, (event: unknown) => void> = {};
  const read: string[] = [];
  const store = {
    async keys() {
      return [...cache.keys()].map((url) => new Request(url));
    },
    async match(key: string) {
      return cache.get(key)?.clone();
    },
    async put(key: string, r: Response) {
      cache.set(key, r);
    },
    async delete(key: string | Request) {
      return cache.delete(typeof key === 'string' ? key : key.url);
    },
  };
  const src = readFileSync(join(dir, 'mindgap-sw.js'), 'utf8');
  const self = {
    registration: { scope },
    location: new URL('mindgap-sw.js', scope),
    navigator: { onLine: true },
    clients: { async claim() {} },
    addEventListener: (name: string, fn: (event: unknown) => void) => {
      hooks[name] = fn;
    },
  };
  const context = {
    self,
    URL,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
    crypto,
    caches: {
      open: async (name: string) => {
        assert.equal(name, 'mindgap-offline:1:' + scope);
        return store;
      },
    },
    fetch: async (url: string, init: RequestInit) => {
      assert.ok(url.startsWith(scope));
      assert.equal(init.credentials, 'omit');
      assert.equal(init.redirect, 'error');
      read.push(url);
      if (init.cache === 'force-cache') {
        assert.match(url.slice(scope.length), /^assets\/[\w.-]+-[\w-]{8}\.(?:js|css|woff2?)$/);
        const hit = http.get(url);
        if (hit) return hit.clone();
      } else assert.equal(init.cache, 'no-store');
      return new Response(readFileSync(join(dir, url.slice(scope.length))));
    },
  };
  runInNewContext(src, context);
  function run(type: string, properties: object = {}) {
    let result: Promise<unknown> | undefined;
    hooks[type]({
      ...properties,
      waitUntil: (p: Promise<unknown>) => (result = p),
      respondWith: (p: Promise<unknown>) => (result = p),
    });
    return result;
  }
  const get = (path: string, init?: RequestInit) =>
    run('fetch', { request: new Request(new URL(path, scope), init) }) as Promise<Response> | undefined;
  async function command(version: string, op: string, loaded: string[] = []) {
    const messages: {
      type: string;
      info?: { complete: boolean; readingMissing: number; sampleMissing: number };
    }[] = [];
    await run('message', {
      data: { kind: 'mindgap-web', version, op, loaded },
      source: { url: scope, type: 'window' },
      ports: [{ postMessage: (message: { type: string }) => messages.push(message), close() {} }],
    });
    return messages.at(-1);
  }
  return { run, get, read, command, navigator: self.navigator };
}

test('入口复用刚收到的脚本仍须核对字节，错误摘要和不可缓存的响应均强制重取', async (t) => {
  const { dir, write } = fixture(t);
  const file = 'assets/index-12345678.js';
  const url = scope + file;
  const data = 'void 0';
  packagePwa(dir);
  for (const hit of [
    new Response('void 1'),
    new Response('x'),
    new Response(data, { headers: { 'Cache-Control': 'private' } }),
    new Response(data, { headers: { 'Cache-Control': 'no-store' } }),
    new Response('', { status: 404 }),
  ]) {
    const sw = worker(dir, new Map(), new Map([[url, hit]]));
    await sw.run('install');
    assert.equal(await (await sw.get(file)!).text(), data);
    assert.equal(sw.read.filter((v) => v === url).length, 2);
  }
  // A correct HTTP-cache entry can still seed the verified shell when
  // the server has moved on. A second bad copy must abort the install.
  write(file, 'void 3');
  const ok = worker(dir, new Map(), new Map([[url, new Response(data)]]));
  await ok.run('install');
  assert.equal(await (await ok.get(file)!).text(), data);
  assert.equal(ok.read.filter((v) => v === url).length, 1);
  const cache: Cache = new Map();
  const bad = worker(dir, cache, new Map([[url, new Response('void 1')]]));
  await assert.rejects(bad.run('install')!, /更新/);
  assert.equal(cache.size, 0);
});

test('断网直达只匹配三个清单导航，复用同一份首页缓存', async (t) => {
  const { dir } = fixture(t);
  packagePwa(dir);
  const cache: Cache = new Map();
  const sw = worker(dir, cache);
  await sw.run('install');
  sw.read.length = 0;
  sw.navigator.onLine = false;
  const navigate = (path: string) =>
    sw.run('fetch', {
      request: { url: new URL(path, scope).href, headers: new Headers(), method: 'GET', mode: 'navigate' },
    }) as Promise<Response> | undefined;
  const size = cache.size;
  for (const name of ['resume', 'record', 'review']) {
    const path = '#open/' + name;
    const response = await navigate(path);
    assert.equal(await response?.text(), readFileSync(join(dir, 'index.html'), 'utf8'));
  }
  for (const path of [
    '?start=1#open/record',
    '#open/autoplay',
    '/#open/review',
    'touch.png#open/record',
    '#open/resume/2',
    '//outside.invalid/MindGap/#open/resume',
  ])
    assert.equal(navigate(path), undefined);
  assert.equal(cache.size, size);
  assert.deepEqual(sw.read, []);
});

test('首次接管页面时断网，跳过补存字体，联网后仍能补存', async (t) => {
  const { dir, write } = fixture(t);
  const font = 'assets/font-12345678.woff2';
  write(font, 'font bytes');
  const { version } = packagePwa(dir);
  const sw = worker(dir, new Map());
  await sw.run('install');
  await sw.run('activate');
  sw.navigator.onLine = false;
  assert.equal((await sw.command(version, 'start', [font]))?.type, 'done');
  assert.ok(!sw.read.includes(scope + font));
  sw.navigator.onLine = true;
  assert.equal((await sw.command(version, 'start', [font]))?.type, 'done');
  assert.ok(sw.read.includes(scope + font));
});

test('示例录音可单独下载，校验失败不标记可用，清理缓存后重新计算', async (t) => {
  const { dir, write } = fixture(t);
  const wav = 'assets/lecture-ABCDEFGH.wav';
  const { version } = packagePwa(dir);
  const sw = worker(dir, new Map());
  await sw.run('install');
  await sw.run('activate');
  const missing = async () => (await sw.command(version, 'status'))?.info?.sampleMissing;
  assert.equal(await missing(), 9);
  assert.ok(!sw.read.includes(scope + wav));
  write(wav, '123456780');
  assert.equal((await sw.command(version, 'sample'))?.type, 'error');
  assert.equal(await missing(), 9);
  write(wav, '123456789');
  sw.read.length = 0;
  const done = (await sw.command(version, 'sample'))?.info;
  assert.equal(done?.complete, false);
  assert.equal(done?.sampleMissing, 0);
  assert.deepEqual(sw.read, [scope + wav]);
  const res = await sw.get(wav, { headers: { Range: 'bytes=1-3' } });
  assert.equal(await res?.text(), '234');
  assert.equal((await sw.command(version, 'sample'))?.type, 'done');
  assert.deepEqual(sw.read, [scope + wav]);
  assert.equal((await sw.command(version, 'clear'))?.info?.sampleMissing, 9);
});

test('阅读包只取清单内的阅读器和公式，损坏的文件可重试，完整包复用已验收的字节', async (t) => {
  const { dir, write } = fixture(t);
  const entry = 'assets/pdf-12345678.js';
  const font = 'assets/KaTeX_Main-Regular-abcdefgh.woff2';
  const runner = 'reader/pdf/worker.js';
  const text = 'reader';
  mkdirSync(join(dir, 'reader/pdf'), { recursive: true });
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const declare = (path: string) =>
    write(
      'index.html',
      html.replace('</head>', '<meta name="mindgap-reading" content="' + path + '"></head>'),
    );
  declare('models/bge/vocab.txt');
  assert.throws(() => packagePwa(dir), /不接受/);
  declare(entry);
  assert.throws(() => packagePwa(dir), /缺少/);
  for (const path of [entry, font, runner]) write(path, text);
  const { version, readers } = packagePwa(dir);
  assert.deepEqual(readers, [entry, font, runner].sort());
  const sw = worker(dir, new Map());
  await sw.run('install');
  await sw.run('activate');
  const missing = async () => (await sw.command(version, 'status'))?.info?.readingMissing;
  assert.equal(await missing(), 3 * text.length);
  // The first two assets may have come from a previous online visit.
  await sw.get(entry);
  await sw.get(font);
  write(runner, 'broken');
  assert.equal((await sw.command(version, 'reading'))?.type, 'error');
  assert.equal(await missing(), text.length);
  write(runner, text);
  sw.read.length = 0;
  const ready = (await sw.command(version, 'reading'))?.info;
  assert.equal(ready?.readingMissing, 0);
  assert.equal(ready?.complete, false);
  assert.deepEqual(sw.read, [scope + runner]);
  sw.read.length = 0;
  assert.equal((await sw.command(version, 'fill'))?.info?.complete, true);
  assert.ok(!sw.read.some((url) => readers.includes(url.slice(scope.length))));
  assert.equal((await sw.command(version, 'clear'))?.info?.readingMissing, 3 * text.length);
});

test('生成的 SW 按需缓存、校验已发布字节、支持录音区间、隔离旧版和其他页面', async (t) => {
  const { dir, write } = fixture(t);
  const data = new Map<string, Response>();
  const unrelated = scope + 'other';
  data.set(unrelated, new Response('untouched'));
  const old = packagePwa(dir);
  const a = worker(dir, data);
  await a.run('install');
  await a.run('activate');
  assert.ok(!a.read.some((url) => url.includes('models/') || url.endsWith('.wav')));
  assert.equal(a.get('/other/'), undefined);
  assert.equal(a.get('https://example.org/MindGap/index.html'), undefined);
  assert.equal(a.get('index.html?token=secret'), undefined);
  assert.equal(a.get('api/lessons'), undefined);
  assert.equal(a.get('models/bge/vocab.txt', { headers: { Authorization: 'private' } }), undefined);
  assert.equal(a.get('models/bge/vocab.txt', { method: 'POST' }), undefined);
  assert.equal(a.get('assets/lecture-ABCDEFGH.wav', { cache: 'no-store' }), undefined);
  const ranged = await a.get('assets/lecture-ABCDEFGH.wav', { headers: { Range: 'bytes=1-3' } })!;
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get('Content-Range'), 'bytes 1-3/9');
  assert.equal(await ranged.text(), '234');
  assert.equal(
    (await a.get('assets/lecture-ABCDEFGH.wav', { headers: { Range: 'bytes=9-10' } })!).status,
    416,
  );
  write('models/bge/vocab.txt', 'other');
  await assert.rejects(a.get('models/bge/vocab.txt')!, /版本|更新/);
  write('models/bge/vocab.txt', 'first');
  assert.equal((await a.command(old.version, 'fill'))?.info?.complete, true);
  write('models/bge/vocab.txt', 'other');
  const next = packagePwa(dir);
  const b = worker(dir, data);
  await b.run('install');
  assert.equal(await (await a.get('models/bge/vocab.txt')!).text(), 'first');
  assert.ok((await (await a.get('')!).text()).includes(old.version));
  await b.run('activate');
  assert.ok((await (await b.get('')!).text()).includes(next.version));
  assert.equal((await b.command(old.version, 'clear'))?.type, 'error');
  assert.equal(await (await b.get('models/bge/vocab.txt')!).text(), 'other');
  assert.equal((await b.command(next.version, 'clear'))?.info?.complete, false);
  assert.ok(data.has(unrelated));
  assert.equal(data.size, next.records.filter((row) => row[3]).length + 1);
});
