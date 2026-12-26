import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';

const log = (...args) => console.log(new Date().toISOString(), ...args);

// Keep a second room busy without sending any application data on the idle pair.
function transfer(peers, start, expected) {
  const data = [randomBytes(4096), randomBytes(64)];
  const received = [0, 0];
  let sent = 0;
  peers.forEach((ws, i) => {
    ws.binaryType = 'arraybuffer';
    ws.onmessage = ({ data: payload }) => {
      assert.ok(data[1 - i].equals(Buffer.from(payload)));
      received[i]++;
    };
  });
  function exchange() {
    if (Date.now() - start >= expected - 10000) return;
    peers.forEach((ws, i) => ws.send(data[i]));
    sent++;
  }
  exchange();
  const timer = setInterval(exchange, 24000);
  return () => {
    clearInterval(timer);
    assert.deepEqual(received, [sent, sent]);
    log('active: verified messages in each direction:', sent);
  };
}

// Stay idle at the application layer. Automatic replies must not defer either
// the invitation deadline or the paired session deadline.
function heartbeat(peers, start, expected) {
  let sent = 0;
  const received = peers.map(() => 0);
  peers.forEach((ws, i) => {
    ws.onmessage = ({ data }) => {
      assert.equal(data, 'mg:pong');
      assert.ok(++received[i] <= sent, 'extra pong');
    };
  });
  const timer = setInterval(() => {
    if (Date.now() - start >= expected - 10000) return;
    sent++;
    for (const ws of peers) ws.send('mg:ping');
  }, 20000);
  return () => {
    clearInterval(timer);
    assert.ok(sent >= 3);
    assert.deepEqual(
      received,
      peers.map(() => sent),
    );
    log('heartbeat: verified pongs per socket:', sent);
  };
}

async function check(mode, exercise) {
  const room = randomBytes(32).toString('base64url');
  const connect = (role) =>
    new WebSocket('ws://127.0.0.1:8797/v1/link', {
      protocols: ['mindgap-link-v1', role + '.' + room],
      headers: { Origin: 'https://icebearhound.github.io' },
    });
  const host = connect('host');
  assert.equal((await once(host, 'message'))[0].data, 'waiting');
  const peers = [host];
  const paired = !mode.startsWith('waiting');
  if (paired) {
    peers.push(connect('guest'));
    for (const [event] of await Promise.all(peers.map((ws) => once(ws, 'message'))))
      assert.equal(event.data, 'ready');
  }
  const start = Date.now();
  const expected = (paired ? 12 : 3) * 60000;
  const signal = AbortSignal.timeout(expected + 30000);
  log(mode, 'started, expected timeout in ms:', expected);
  const verify = exercise?.(peers, start, expected);
  await Promise.all(
    peers.map(async (ws, i) => {
      const [event] = await once(ws, 'close', { signal });
      const elapsed = Date.now() - start;
      log(mode, i ? 'guest' : 'host', 'closed:', event.code, 'elapsed ms:', elapsed);
      if (event.code === 1006)
        throw Error(
          'No close frame. Check for a Wrangler restart, including changes to parent package.json.',
        );
      assert.equal(event.code, 4004);
      assert.equal(event.reason, '');
      assert.ok(elapsed >= expected - 2000, 'a socket closed before its deadline');
    }),
  );
  verify?.();
  assert.equal((await once(connect('guest'), 'close'))[0].code, 4001);
  log('OK:', mode, 'expired; new guest refused');
}

if (process.argv.includes('--paired'))
  await Promise.all([check('idle'), check('active', transfer), check('paired-heartbeat', heartbeat)]);
else await Promise.all([check('waiting'), check('waiting-heartbeat', heartbeat)]);
