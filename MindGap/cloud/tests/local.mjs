import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

// Intentionally not configurable. Uses disposable random accounts on a
// loopback-only Wrangler instance, never a real login or a remote database.
const api = 'http://127.0.0.1:8798/v1/';
const web = 'https://icebearhound.github.io';
const id = () => randomBytes(32).toString('base64url');
const identity = () => ({ name: 'local_' + randomBytes(10).toString('hex'), proof: id() });
const limit = 128 * 1024 * 1024;
const empty = { revision: 0, blocks: [], size: 0, limit };

async function call(path, method = 'GET', token, body, extra = {}) {
  const headers = { Origin: web, ...extra };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body instanceof Uint8Array) headers['Content-Type'] = 'application/octet-stream';
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch(api + path, { method, headers, body });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  if (headers.Origin === web) assert.equal(response.headers.get('access-control-allow-origin'), web);
  let value;
  if (response.status === 204) value = undefined;
  else if (response.headers.get('content-type')?.startsWith('application/octet-stream')) {
    value = Buffer.from(await response.arrayBuffer());
  } else {
    value = await response.json();
    if (!response.ok) {
      assert.deepEqual(Object.keys(value), ['error']);
      assert.match(value.error, /[\p{Script=Han}]/u);
    }
  }
  return { status: response.status, value, headers: response.headers };
}

async function expect(status, ...args) {
  const result = await call(...args);
  assert.equal(
    result.status,
    status,
    (args[1] || 'GET') + ' ' + args[0].split('/')[0] + ' expected ' + status + ', got ' + result.status,
  );
  return result.value;
}
const head = (t) => expect(200, 'head', 'GET', t);
const put = (t, key, bytes, code = 200) => expect(code, 'blocks/' + key, 'PUT', t, bytes);
const load = (t, key, code = 200) => expect(code, 'blocks/' + key, 'GET', t);
const commit = (t, revision, blocks, code = 200) => expect(code, 'commit', 'POST', t, { revision, blocks });
const login = (account) => expect(200, 'login', 'POST', undefined, account);
const register = (account) => expect(200, 'register', 'POST', undefined, account);
const remove = (t, proof, code = 200) => expect(code, 'account', 'DELETE', t, { proof });

async function origins() {
  for (const Origin of [
    web,
    'https://studio.mindgap.invalid',
    'https://appassets.androidplatform.net',
    'http://localhost:4177',
    'http://127.0.0.1:4176',
    'http://127.0.0.1:4177',
  ]) {
    const preflight = await call('head', 'OPTIONS', undefined, undefined, {
      Origin,
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization,if-match',
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), Origin);
    assert.match(preflight.headers.get('access-control-allow-headers'), /If-Match/i);
    assert.equal(preflight.headers.has('access-control-allow-credentials'), false);
  }
  for (const Origin of [
    'https://icebearhound.github.io.example.net',
    'null',
    'http://localhost:4176',
    'https://example.org',
  ]) {
    const denied = await call('health', 'GET', undefined, undefined, { Origin });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.has('access-control-allow-origin'), false);
  }
  assert.equal((await expect(200, 'health')).ok, true);
  await expect(401, 'head');
  await expect(401, 'head', 'GET', id());
  await expect(400, 'login', 'POST', undefined, { name: 'ABC', proof: id() });
  await expect(400, 'register', 'POST', undefined, { name: 'abcd', proof: 'A'.repeat(42) + 'B' });
  await expect(400, 'head?token=invalid');
  await expect(404, 'missing');
  console.log('OK: CORS, preflight, errors and canonical ID validation');
}

async function sync() {
  const a = identity(),
    b = identity();
  let at, bt, other;
  try {
    const race = await Promise.all([
      call('register', 'POST', undefined, a),
      call('register', 'POST', undefined, a),
    ]);
    at = race.find((r) => r.status === 200)?.value?.token;
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
    const reg = race.find((r) => r.status === 200).value;
    assert.equal(reg.name, a.name);
    assert.equal(at.length, 43);
    assert.ok(reg.expires > Date.now() + 29 * 86400000 && reg.expires <= Date.now() + 31 * 86400000);
    bt = (await register(b)).token;
    await expect(401, 'login', 'POST', undefined, { name: a.name, proof: b.proof });
    other = (await login(a)).token;
    assert.ok(at !== other);
    assert.deepEqual(await head(at), empty);

    const first = id(),
      second = id(),
      absent = id();
    const full = randomBytes(524288),
      tiny = randomBytes(103);
    await put(at, first, Buffer.alloc(0), 400);
    await put(at, first, Buffer.alloc(524289), 413);
    await put(at, first, full);
    await put(other, first, full);
    await put(at, first, tiny, 409);
    assert.ok((await load(at, first)).equals(full));
    await load(bt, first, 404);
    await commit(bt, 0, [first], 409);
    await put(bt, first, tiny);
    assert.ok((await load(bt, first)).equals(tiny));
    assert.ok((await load(at, first)).equals(full));
    await put(other, second, tiny);
    await commit(at, 0, [absent, second], 409);
    await commit(at, 0, [second, second], 400);
    await commit(at, 0, [first + '='], 400);
    await commit(at, 0, Array(2049).fill(second), 413);
    await expect(409, 'commit', 'POST', at, { revision: 0, blocks: [] }, { 'If-Match': '"1"' });
    assert.deepEqual(await head(at), empty);
    const published = await call(
      'commit',
      'POST',
      at,
      { revision: 0, blocks: [second, first] },
      { 'If-Match': '"0"' },
    );
    assert.equal(published.status, 200);
    assert.equal(published.headers.get('etag'), '"1"');
    assert.deepEqual(published.value, {
      revision: 1,
      size: full.length + tiny.length,
      blocks: [second, first],
      limit,
    });
    assert.deepEqual(await head(other), published.value);
    assert.deepEqual(await head(bt), empty);
    console.log(
      'OK: immutable binary blocks, 512 KiB round trip, ownership, ordered manifest and failed CAS',
    );

    const writers = await Promise.all([
      call('commit', 'POST', at, { revision: 1, blocks: [first] }),
      call('commit', 'POST', other, { revision: 1, blocks: [second] }),
    ]);
    assert.deepEqual(writers.map((r) => r.status).sort(), [200, 409]);
    const winner = writers.find((r) => r.status === 200).value;
    assert.equal(winner.revision, 2);
    assert.deepEqual(await head(at), winner);
    assert.ok((await load(at, first)).equals(full));
    assert.ok((await load(at, second)).equals(tiny));
    const raceKey = id();
    const simultaneous = await Promise.all([
      call('blocks/' + raceKey, 'PUT', at, full),
      call('blocks/' + raceKey, 'PUT', other, tiny),
    ]);
    assert.deepEqual(simultaneous.map((r) => r.status).sort(), [200, 409]);
    assert.ok((await load(at, raceKey)).equals(simultaneous[0].status === 200 ? full : tiny));
    await commit(other, 2, [second, first]);
    assert.deepEqual(await commit(at, 3, []), { ...empty, revision: 4 });
    await expect(200, 'logout', 'POST', at);
    await expect(401, 'head', 'GET', at);
    assert.equal((await head(other)).revision, 4);
    at = (await login(a)).token;
    await expect(200, 'revoke', 'POST', other);
    await expect(401, 'head', 'GET', at);
    await expect(401, 'head', 'GET', other);
    at = (await login(a)).token;
    await remove(at, b.proof, 403);
    assert.equal((await head(at)).revision, 4);
    await remove(at, a.proof);
    await expect(401, 'head', 'GET', at);
    await expect(401, 'login', 'POST', undefined, a);
    assert.ok((await load(bt, first)).equals(tiny));
    at = (await register(a)).token;
    assert.deepEqual(await head(at), empty);
    await load(at, first, 404);
    console.log('OK: concurrent commits and PUT, logout/revocation, deletion and safe re-registration');
  } finally {
    if (at) await remove(at, a.proof);
    if (bt) await remove(bt, b.proof);
  }
}

async function pair() {
  const room = 'pair/' + id() + '/';
  const offer = room + 'offer',
    answer = room + 'answer';
  const data = 'z'.repeat(24576);
  await expect(404, offer);
  await expect(413, offer, 'POST', undefined, { data: data + 'x' });
  await expect(400, offer, 'POST', undefined, { data: '' });
  await expect(200, offer, 'POST', undefined, { data });
  await expect(409, offer, 'POST', undefined, { data: 'retry' });
  await expect(404, answer);
  assert.deepEqual(await expect(200, offer), { data });
  const replies = await Promise.all(['one', 'two'].map((data) => call(answer, 'POST', undefined, { data })));
  assert.deepEqual(replies.map((x) => x.status).sort(), [200, 409]);
  assert.equal((await expect(200, answer)).data, replies[0].status === 200 ? 'one' : 'two');
  await expect(404, 'pair/' + id() + '/answer');
  console.log('OK: pairing directions, size limit, isolation and one winning answer');
}

async function capacity() {
  const account = identity();
  const { token } = await register(account);
  try {
    const ids = Array.from({ length: 263 }, id);
    for (let i = 0; i < ids.length; i += 3)
      await Promise.all(ids.slice(i, i + 3).map((k) => put(token, k, randomBytes(524288))));
    const writers = await Promise.all(
      [id(), id()].map((k) => call('blocks/' + k, 'PUT', token, randomBytes(524288))),
    );
    assert.deepEqual(writers.map((r) => r.status).sort(), [200, 507]);
    const main = ids.slice(0, 256);
    const result = await commit(token, 0, main);
    assert.equal(result.size, limit);
    await commit(token, 1, ids.slice(0, 257), 413);
    assert.deepEqual(await head(token), result);
    const incremental = ids.slice(1, 257);
    assert.deepEqual((await commit(token, 1, incremental)).blocks, incremental);
    console.log(
      'OK: one last staging slot, 128 MiB live cap, 128.5 MiB rejected atomically, 255 reused blocks, one replacement',
    );
  } finally {
    await remove(token, account.proof);
  }
}

async function throttle() {
  const transient = identity();
  let limited = false;
  for (let i = 0; i < 24; i++) {
    const r = await call('login', 'POST', undefined, transient);
    if (r.status === 429) {
      assert.ok(Number(r.headers.get('retry-after')) > 0);
      limited = true;
      break;
    }
    assert.equal(r.status, 401);
  }
  assert.ok(limited);
  console.log('OK: fixed-window credential limit with Retry-After');
}
if (!process.argv.includes('--only')) {
  await origins();
  await sync();
  await pair();
}
if (process.argv.includes('--capacity')) await capacity();
if (process.argv.includes('--rate')) await throttle();
