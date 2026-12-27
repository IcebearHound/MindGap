// Fixed loopback only. Exercise the actual client, Worker, D1 and original
// content derivation without ever using a real account. One case per minute.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  authenticate,
  changePassword,
  invalidate,
  upgradeAccount,
  workspaceKeys,
} from '../../studio/src/network/account.ts';
import { encode, derive, fresh, loadMaterial, open, seal, utf8 } from '../../studio/src/network/codec.ts';
import { request, ServiceError } from '../../studio/src/network/api.ts';

const name = 'local_' + randomBytes(8).toString('hex');
const password = ' 长句 ' + encode(fresh()) + ' 🌸 ';
const next = '🍃' + encode(fresh());
const raw = fresh();
const fetchLocal = globalThis.fetch;
const bodies = [];
globalThis.fetch = (url, options) => {
  const path = new URL(url).pathname;
  assert.ok(path.startsWith('/v1/'));
  if (typeof options.body === 'string') {
    for (const value of [password, next, encode(raw), 'MG1.']) assert.ok(!options.body.includes(value));
    const body = JSON.parse(options.body);
    if (path === '/v1/password/change') bodies.push(body);
  }
  return fetchLocal('http://127.0.0.1:8798' + path, options);
};
const post = (path, body, token) => request(path, { method: 'POST', body, token });
const head = (token) => request('/head', { token });
const denied = (call, status = 401) =>
  assert.rejects(call, (e) => e instanceof ServiceError && e.status === status);
const checkSession = (s) => {
  for (const field of ['password', 'proof', 'wrapped', 'wrapping', 'raw', 'previousProof'])
    assert.ok(!(field in s));
  assert.ok(!s.key.extractable && !s.index.extractable);
};
const sample = utf8('一段随堂笔记');
async function publish(account) {
  const id = encode(fresh());
  const data = await seal(account.key, sample, 'local/password');
  const token = account.token;
  await request('/blocks/' + id, { method: 'PUT', body: data, token });
  await post('/commit', { revision: 0, blocks: [id] }, token);
  return async (s) => {
    checkSession(s);
    assert.equal(s.tag, account.tag);
    const h = await head(s.token);
    assert.equal(h.revision, 1);
    assert.deepEqual(h.blocks, [id]);
    const bytes = await request('/blocks/' + id, { binary: true, token: s.token });
    assert.deepEqual(await open(s.key, bytes, 'local/password'), sample);
  };
}

async function migrate() {
  const proof = encode(await derive(await loadMaterial(raw), 'account:' + name, 'login'));
  const legacy = await post('/register', { name, proof });
  const previous = { ...legacy, ...(await workspaceKeys(name, raw)) };
  const verify = await publish(previous);
  const card = 'MG1.' + name + '.' + encode(raw);
  await denied(upgradeAccount('MG1.' + name + '.' + encode(fresh()), password));
  await verify(previous);
  const upgraded = await upgradeAccount(card, password, previous);
  await denied(head(previous.token));
  await denied(upgradeAccount(card, next));
  await denied(post('/login', { name, proof }));
  await denied(invalidate(upgraded, 'delete', next), 403);
  await verify(upgraded);
  const other = await authenticate('login', name, password);
  await verify(other);
  await invalidate(upgraded, 'delete', password);
  await denied(head(other.token));
  console.log(
    'OK: legacy data and IDs preserved, invalid upgrade refused, old credentials and sessions retired.',
  );
}

async function accounts() {
  const user = await authenticate('register', name.toUpperCase(), password);
  assert.equal(user.name, name);
  const verify = await publish(user);
  await denied(authenticate('register', name, next), 409);
  await denied(authenticate('login', name, password.trim()));
  const second = await authenticate('login', name, password);
  await verify(second);
  await denied(changePassword(user, next, password.trim()));
  await verify(user);
  const changed = await changePassword(user, password, next);
  await denied(head(user.token));
  await denied(head(second.token));
  assert.notEqual(changed.passwordSalt, user.passwordSalt);
  await verify(changed);
  // Replaying a stale change cannot overwrite the new envelope or create a session.
  await denied(post('/password/change', bodies[0], user.token));
  await denied(authenticate('login', name, password));
  const again = await authenticate('login', name, next);
  await verify(again);
  await denied(invalidate(again, 'delete', password), 403);
  await invalidate(changed, 'revoke');
  await denied(head(again.token));
  const last = await authenticate('login', name, next);
  await invalidate(last, 'delete', next);
  await denied(head(last.token));
  console.log(
    'OK: register, duplicate, wrong password, two devices, change, stale session, encrypted restore, revoke, deletion.',
  );
}
if (process.argv.includes('--upgrade')) await migrate();
else await accounts();
