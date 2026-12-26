import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowed, reserve } from '../src/policy.js';

test('Origins match exactly, development opt-in is explicit', () => {
  for (const host of ['localhost', '127.0.0.1']) {
    for (const port of [4176, 4177, 4186]) {
      const origin = 'http://' + host + ':' + port;
      assert.equal(allowed(origin), false);
      assert.equal(allowed(origin, 'false'), false);
      assert.equal(allowed(origin, 'true'), true);
    }
  }
  for (const origin of ['null', null, 'http://127.0.0.1:4175', 'https://icebearhound.github.io.bad.test'])
    assert.equal(allowed(origin, 'true'), false);
});

function storage() {
  const values = new Map();
  return {
    get: (k) => structuredClone(values.get(k)),
    put: (k, v) => values.set(k, structuredClone(v)),
  };
}

test('80 total starts, 20 per minute, no lost guest slot, reset at UTC midnight', () => {
  const kv = storage();
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 20; j++) assert.ok(reserve(kv, i * 60000, true));
    assert.equal(reserve(kv, i * 60000, true), false);
  }
  assert.equal(reserve(kv, 86399999, true), false);
  assert.ok(reserve(kv, 86399999, false));
  assert.ok(reserve(kv, 86400000, true));
});

test('60 attempts per minute and 1,200 per day including misses', () => {
  const kv = storage();
  for (let i = 0; i < 20; i++) {
    for (let j = 0; j < 60; j++) assert.ok(reserve(kv, i * 60000, false));
    assert.equal(reserve(kv, i * 60000, false), false);
  }
  assert.equal(reserve(kv, 86399999, false), false);
  assert.ok(reserve(kv, 86400000, false));
});
