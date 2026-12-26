import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

// No adjustable host and no time travel: runs on the local dev instance only.
const target = 'http://127.0.0.1:8798/v1/pair/' + randomBytes(32).toString('base64url') + '/';
const post = (side, data) =>
  fetch(target + side, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data }),
  });
const status = async (path) => (await fetch(target + path)).status;
assert.equal((await post('offer', 'local-1')).status, 200);
assert.equal(await status('offer'), 200);
await delay(15000);
assert.equal((await post('answer', 'local-2')).status, 200);
assert.equal(await status('answer'), 200);
await delay(288000);
assert.equal(await status('offer'), 404);
assert.equal(await status('answer'), 404);
assert.equal((await post('offer', 'local-new')).status, 200);
assert.equal(await status('answer'), 404);
console.log(
  'Both directions expired at the original 5-minute deadline; fresh offer did not inherit an answer.',
);
