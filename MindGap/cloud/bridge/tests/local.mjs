import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { on, once } from 'node:events';
import { get } from 'node:http';
import { afterEach, test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';

// Deliberately loopback-only. Never spend a production room or transfer private content.
const base = 'http://127.0.0.1:8797/v1/';
const origin = 'https://icebearhound.github.io';
const protocol = 'mindgap-link-v1';
const id = () => randomBytes(32).toString('base64url');
const active = new Set();
afterEach(() => {
  for (const ws of active) ws.close();
});

function connect(role, room, Origin = origin) {
  const ws = new WebSocket('ws://127.0.0.1:8797/v1/link', {
    protocols: [protocol, role + '.' + room],
    headers: { Origin },
  });
  active.add(ws);
  ws.binaryType = 'arraybuffer';
  const messages = on(ws, 'message', { close: ['close'] });
  const closed = once(ws, 'close').then(([event]) => {
    active.delete(ws);
    return event;
  });
  async function next() {
    const { value, done } = await messages.next();
    assert.equal(ws.protocol, protocol);
    if (done) return (await closed).code;
    const data = value[0].data;
    return typeof data === 'string' ? data : Buffer.from(data);
  }
  async function ended(code) {
    assert.equal((await closed).reason, '');
    assert.equal(await next(), code, 'unexpected data or close code');
  }
  return { ws, next, ended, closed };
}

async function pair(delay = 0) {
  const room = id();
  const host = connect('host', room, 'http://localhost:4176');
  assert.equal(await host.next(), 'waiting');
  if (delay) await pause(delay);
  const guest = connect('guest', room, 'http://127.0.0.1:4186');
  assert.equal(await host.next(), 'ready');
  assert.equal(await guest.next(), 'ready');
  return [host, guest];
}

async function ping(peer) {
  peer.ws.send('mg:ping');
  assert.equal(await peer.next(), 'mg:pong');
}

function upgrade(path, Origin, protocols) {
  return new Promise((resolve, reject) => {
    const req = get(base + path, {
      headers: {
        ...(Origin ? { Origin } : {}),
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Protocol': protocols,
      },
    });
    req.once('upgrade', (response, socket) => resolve({ status: response.statusCode, socket }));
    req.once('error', reject);
    req.once('response', (response) => {
      response.resume();
      resolve({ status: response.statusCode });
    });
  });
}

async function refused(...args) {
  const { status, socket } = await upgrade(...args);
  socket?.destroy();
  return status;
}

test('Health, origins, strict route and protocol handshake', async () => {
  for (const Origin of [origin, 'https://studio.mindgap.invalid', 'https://appassets.androidplatform.net']) {
    const r = await fetch(base + 'health', { headers: { Origin } });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('access-control-allow-origin'), Origin);
    assert.deepEqual(await r.json(), { ok: true, version: 1 });
    await connect('guest', id(), Origin).ended(4001);
  }
  const valid = protocol + ', guest.' + id();
  for (const bad of [undefined, 'null', origin + '.bad.test', 'http://localhost:3000'])
    assert.equal(await refused('link', bad, valid), 403);
  assert.equal(await refused('link?room=x', origin, valid), 400);
  assert.equal(await refused('link/extra', origin, valid), 404);
  assert.equal((await fetch(base + 'link', { headers: { Origin: origin } })).status, 426);
  for (const bad of [
    protocol,
    protocol + ', host.' + 'A'.repeat(42) + 'B',
    protocol + ', host.' + id() + '=',
    protocol + ', join.' + id(),
    valid + ', extra',
    'host.' + id() + ', ' + protocol,
  ])
    assert.equal(await refused('link', origin, bad), 400);
});

test('Only one host and one guest win; loss tears down both and prevents re-entry', async () => {
  const room = id();
  async function race(role, expected) {
    const peers = [connect(role, room), connect(role, room)];
    const results = await Promise.all(peers.map((p) => p.next()));
    assert.deepEqual(new Set(results), new Set([expected, 4002]));
    return peers[results.indexOf(expected)];
  }
  const host = await race('host', 'waiting');
  const guest = await race('guest', 'ready');
  assert.equal(await host.next(), 'ready');
  await connect('host', room).ended(4002);
  await connect('guest', room).ended(4002);
  host.ws.send(Buffer.of(1));
  assert.deepEqual(await guest.next(), Buffer.of(1));
  guest.ws.close(4001, 'never forward this reason');
  await host.ended(4007);
  await connect('guest', room).ended(4001);
  await connect('host', room).ended(4002);
});

test('Room isolation and ordered binary forwarding in both directions', async () => {
  const [a, b] = await pair();
  const [c, d] = await pair();
  const flow = async (from, to, sizes) => {
    const data = sizes.map((size) => randomBytes(size));
    for (const payload of data) from.ws.send(payload);
    for (const payload of data) assert.deepEqual(await to.next(), payload);
  };
  await Promise.all([flow(a, b, [1, 16384, 33]), flow(b, a, [123, 456]), flow(c, d, [50, 13])]);
  a.ws.close();
  await b.ended(4007);
  await flow(d, c, [76]);
  c.ws.close();
  await d.ended(4007);
});

test('Only exact text heartbeats stay on their own socket; matching bytes are data', async () => {
  const room = id();
  const host = connect('host', room);
  assert.equal(await host.next(), 'waiting');
  await ping(host);
  const guest = connect('guest', room);
  assert.equal(await host.next(), 'ready');
  assert.equal(await guest.next(), 'ready');

  // Only one side pings; a leaked control message would precede the bytes
  // received by the other (legacy) client. Swap roles after the idle period.
  await ping(host);
  if (process.argv.includes('--idle')) {
    for (let i = 0; i < 3; i++) {
      await pause(20000);
      await ping(host);
    }
  }
  for (const [sender, receiver] of [
    [host, guest],
    [guest, host],
  ]) {
    await ping(sender);
    for (const text of ['mg:ping', 'mg:pong']) {
      const bytes = Buffer.from(text);
      sender.ws.send(bytes);
      assert.deepEqual(await receiver.next(), bytes);
    }
  }
  guest.ws.send('mg:pong'); // only the runtime may send pong
  await Promise.all([host.ended(4006), guest.ended(4006)]);
});

test('An abrupt TCP disconnect also evicts the peer', async () => {
  const room = id();
  const host = connect('host', room);
  assert.equal(await host.next(), 'waiting');
  const guest = await upgrade('link', origin, protocol + ', guest.' + room);
  assert.equal(guest.status, 101);
  try {
    assert.equal(await host.next(), 'ready');
    host.ws.send(Buffer.of(1));
  } finally {
    guest.socket.destroy();
  }
  await host.ended(4007);
  await connect('guest', room).ended(4001);
});

test('Reject pre-pair, text, empty and oversize data without forwarding', async () => {
  const early = connect('host', id());
  assert.equal(await early.next(), 'waiting');
  early.ws.send(Buffer.from('mg:ping'));
  await early.ended(4006);
  for (const bad of ['ready', Buffer.alloc(0), randomBytes(16385)]) {
    const [a, b] = await pair();
    // Like secureLink, send a first frame from the host. A never-writing
    // socket may wait for TCP shutdown on local workerd (issue #9108).
    a.ws.send(Buffer.of(1));
    assert.deepEqual(await b.next(), Buffer.of(1));
    b.ws.send(bad);
    await Promise.all([a.ended(4006), b.ended(4006)]);
  }
});

async function transfer([sender, receiver], frames, size) {
  for (let sequence = 0; sequence < frames; sequence += 32) {
    const batch = Array.from({ length: Math.min(32, frames - sequence) }, (_, i) => {
      const payload = randomBytes(size);
      payload.writeUInt32BE(sequence + i);
      sender.ws.send(payload);
      return payload;
    });
    for (const payload of batch) assert.deepEqual(await receiver.next(), payload);
    [sender, receiver] = [receiver, sender];
  }
}

if (process.argv.includes('--idle')) {
  test('Join after idle; pre-idle bytes still count, over-budget message never arrives', async () => {
    const [host, guest] = await pair(12000);
    host.ws.send(Buffer.of(1));
    assert.deepEqual(await guest.next(), Buffer.of(1));
    await pause(12000);
    await transfer([guest, host], 3071, 16384);
    guest.ws.send(randomBytes(16384)); // one byte over the combined cap
    await Promise.all([host.ended(4005), guest.ended(4005)]);
  });
}

if (process.argv.includes('--limits')) {
  test('No ninth concurrent room', async () => {
    const hosts = Array.from({ length: 8 }, () => connect('host', id()));
    for (const host of hosts) assert.equal(await host.next(), 'waiting');
    await connect('host', id()).ended(4003);
    for (const host of hosts) host.ws.close();
    await Promise.all(hosts.map((host) => host.closed));
  });
  for (const [frames, size] of [
    [4096, 4],
    [3072, 16384],
  ]) {
    test('Both directions count towards ' + frames + ' × ' + size + '; last frame arrives', async () => {
      const peers = await pair();
      for (const peer of peers) await ping(peer);
      await transfer(peers, frames, size);
      await Promise.all(peers.map((peer) => peer.ended(4005)));
    });
  }
}
