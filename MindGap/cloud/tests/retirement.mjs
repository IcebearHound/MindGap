import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const api = 'http://127.0.0.1:8798/v1/';
const id = () => randomBytes(32).toString('base64url');
const proof = id();
const register = await fetch(api + 'register', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: 'grace_' + randomBytes(9).toString('hex'), proof }),
});
assert.equal(register.status, 200);
const { token } = await register.json();
const headers = { Authorization: 'Bearer ' + token };
const json = { ...headers, 'Content-Type': 'application/json' };
const block = (id) => 'blocks/' + id;
const status = async (id) => (await fetch(api + block(id), { headers })).status;
const commit = async (revision, blocks) =>
  (await fetch(api + 'commit', { method: 'POST', headers: json, body: JSON.stringify({ revision, blocks }) }))
    .status;
const [old, active, pending] = [id(), id(), id()];
try {
  for (const key of [old, active, pending]) {
    const put = await fetch(api + block(key), { method: 'PUT', headers, body: randomBytes(1024) });
    assert.equal(put.status, 200);
  }
  assert.equal(await commit(0, [old, active]), 200);
  assert.equal(await commit(1, [active]), 200);
  assert.equal(await status(old), 200);
  await delay(122000);
  assert.equal(await status(old), 404);
  assert.equal(await status(active), 200);
  assert.equal(await status(pending), 200);
  assert.equal(await commit(2, [old, pending]), 409);
  assert.deepEqual((await fetch(api + 'head', { headers }).then((r) => r.json())).blocks, [active]);
  assert.equal(await commit(2, [active, pending]), 200);
  console.log('Retired block expired after grace; active and staged blocks survived.');
} finally {
  assert.equal(
    (await fetch(api + 'account', { method: 'DELETE', headers: json, body: JSON.stringify({ proof }) }))
      .status,
    200,
  );
}
