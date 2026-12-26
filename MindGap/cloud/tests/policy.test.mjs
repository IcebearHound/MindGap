import assert from 'node:assert/strict';
import { test } from 'node:test';
import { read, respond, json } from '../src/http.js';

const origin = 'https://icebearhound.github.io';
const method = 'OPTIONS';
const request = (Origin) => new Request('https://localhost.invalid/v1/head', { method, headers: { Origin } });
test('Production rejects dev origins and config never echoes wildcards', async () => {
  assert.equal((await respond(request(origin), {})).status, 204);
  for (const bad of [
    'http://127.0.0.1:4176',
    'http://127.0.0.1:4177',
    'http://localhost:4177',
    'null',
    'https://icebearhound.github.io.example.net',
  ]) {
    const response = await respond(request(bad), {});
    assert.equal(response.status, 403);
    assert.equal(response.headers.has('access-control-allow-origin'), false);
  }
  assert.equal((await respond(request(origin), { CORS_ORIGINS: '*' })).status, 403);
});

test('Stream without Content-Length is stopped at the same byte limit', async () => {
  const body = new ReadableStream({
    start(c) {
      c.enqueue(new Uint8Array(200));
      c.enqueue(new Uint8Array(57));
      c.close();
    },
  });
  const request = new Request('https://localhost.invalid/v1/test', { method: 'PUT', body, duplex: 'half' });
  assert.equal(request.headers.has('content-length'), false);
  const response = await respond(request, {}, async () => json({ data: await read(request, 256) }));
  assert.equal(response.status, 413);
});

test('Internal exception messages never enter the response', async () => {
  const r = new Request('https://localhost.invalid/v1/health', { headers: { Origin: origin } });
  const response = await respond(r, {}, async () => {
    throw Error('internal-secret-marker');
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.doesNotMatch(await response.text(), /internal-secret-marker/);
});
