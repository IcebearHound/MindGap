import assert from 'node:assert/strict';
import test from 'node:test';
import { openTransport, type Port } from '../studio/src/link/bluetooth/transport.ts';

const bytes = (len: number, seed = 1) => Uint8Array.from({ length: len }, (_, i) => (i * 29 + seed) & 255);
const frame = (seq: number, offset: number, total: number, ...value: number[]) =>
  Uint8Array.of(0x10, seq, seq >> 8, offset, offset >> 8, total, total >> 8, ...value);
const ack = (seq: number) => Uint8Array.of(3, seq, seq >> 8);

async function connect(frameSize: number) {
  const ctrl = new AbortController();
  let mobile!: Port, web!: Port;
  const directions = (peer: () => Port) => {
    let writing = false;
    return async (v: Uint8Array) => {
      assert.ok(!writing, 'concurrent ATT writes');
      assert.ok(v.byteLength <= frameSize);
      writing = true;
      peer().receive(v.slice());
      await Promise.resolve();
      writing = false;
    };
  };
  const a = openTransport('peripheral', ctrl.signal, (p) => {
    mobile = p;
    p.start(
      directions(() => web),
      frameSize,
    );
  });
  const b = openTransport('central', ctrl.signal, (p) => {
    web = p;
    p.start(directions(() => mobile));
  });
  const [phone, pc] = await Promise.all([a, b]);
  return { phone, pc, ctrl };
}

// An independent minimal peer for exact byte vectors, protocol faults and callback races.
async function central(sender?: (v: Uint8Array) => Promise<void>, timeout = 3000) {
  const ctrl = new AbortController();
  let port!: Port;
  const sent: Uint8Array[] = [];
  const wire = await openTransport(
    'central',
    ctrl.signal,
    (p) => {
      port = p;
      p.start(async (v) => {
        sent.push(v);
        if (v[0] === 1) p.receive(Uint8Array.of(2, 20, 0));
        else await sender?.(v);
      });
    },
    timeout,
  );
  assert.deepEqual(sent, [Uint8Array.of(1)]);
  const received: Uint8Array[] = [];
  let closed!: (reason?: string) => void;
  const reason = new Promise<string | undefined>((r) => (closed = r));
  wire.subscribe((v) => received.push(v), closed);
  return { wire, port, ctrl, sent, received, reason };
}

test('双向同时分片：默认及协商的 ATT 容量、满长、排队顺序、发送后源数组可复用', async () => {
  for (const mtu of [20, 128, 244, 512]) {
    const { phone, pc, ctrl } = await connect(mtu);
    const receivedPhone: Uint8Array[] = [],
      receivedPc: Uint8Array[] = [];
    pc.subscribe(
      (v) => receivedPc.push(v),
      () => {},
    );
    phone.subscribe(
      (v) => receivedPhone.push(v),
      () => {},
    );
    const payload = [bytes(16384), bytes(1), bytes(mtu - 7), bytes(mtu - 6), bytes(16383)];
    const other = [bytes(16384, 2), bytes(1157, 47)];
    const copied = payload.map((v) => v.slice());
    const sending = [...copied.map((v) => pc.send(v)), ...other.map((v) => phone.send(v))];
    for (const v of copied) v.fill(0);
    await Promise.all(sending);
    assert.deepEqual(receivedPhone, payload);
    assert.deepEqual(receivedPc, other);
    ctrl.abort();
  }
});

test('订阅前按序暂存四包，取消订阅不丢后续早到包；第五包不静默丢弃', async () => {
  const { phone, pc, ctrl } = await connect(20);
  for (let i = 0; i < 4; i++) await pc.send(bytes(i + 1));
  const received: Uint8Array[] = [];
  const unsub = phone.subscribe(
    (v) => received.push(v),
    () => {},
  );
  assert.deepEqual([...received], [bytes(1), bytes(2), bytes(3), bytes(4)]);
  assert.throws(
    () =>
      phone.subscribe(
        () => {},
        () => {},
      ),
    /接收方/,
  );
  unsub();
  await pc.send(bytes(13));
  phone.subscribe(
    (v) => received.push(v),
    () => {},
  )();
  assert.deepEqual(received.at(-1), bytes(13));
  for (let i = 0; i < 4; i++) await pc.send(bytes(i + 1));
  const extra = pc.send(bytes(5));
  const failure = await new Promise<string | undefined>((resolve) => phone.subscribe(() => {}, resolve));
  assert.match(failure!, /尚未就绪/);
  ctrl.abort();
  await assert.rejects(extra, { name: 'AbortError' });
});

test('固定小端向量：仅收到末片 ATT 成功或仅收到整包 ACK 都不算发送完成', async () => {
  let release!: () => void;
  const hold = new Promise<void>((r) => (release = r));
  const { wire, port, sent, received } = await central(async (v) => {
    if (v[3] === 13) await hold;
  });
  let done = false;
  const p = wire.send(bytes(14)).then(() => (done = true));
  await new Promise<void>((r) => setImmediate(r));
  assert.deepEqual(sent.slice(1), [frame(0, 0, 14, ...bytes(13)), frame(0, 13, 14, bytes(14)[13])]);
  port.receive(ack(0));
  await Promise.resolve();
  assert.equal(done, false);
  release();
  await p;
  assert.equal(done, true);
  done = false;
  const p2 = wire.send(bytes(1)).then(() => (done = true));
  await new Promise<void>((r) => setImmediate(r));
  assert.equal(done, false);
  assert.deepEqual(sent.at(-1), frame(1, 0, 1, 1));
  port.receive(ack(1));
  await p2;
  port.receive(frame(0, 0, 3, 7));
  port.receive(frame(0, 1, 3, 8, 9));
  assert.deepEqual(received, [Uint8Array.of(7, 8, 9)]);
  assert.deepEqual(sent.at(-1), ack(0));
  wire.close();
});

test('非法帧、重复握手、跳号、偏移与总长变化、过早 ACK 均关闭，不能交付截断数据', async () => {
  for (const invalid of [
    [new Uint8Array(0)],
    [Uint8Array.of(2, 20, 0)],
    [ack(0)],
    [Uint8Array.of(0xff)],
    [Uint8Array.of(4, 0)],
    [frame(0, 0, 0)],
    [frame(0, 0, 1, 5, 6)],
    [frame(0, 0, 16385, 5)],
    [frame(1, 0, 1, 2)],
    [frame(0, 0, 16, ...bytes(16))],
    [frame(0, 0, 4, 5), frame(0, 0, 4, 1, 2, 3, 4)],
    [frame(0, 0, 4, 5), frame(0, 1, 3, 1, 2)],
    [frame(0, 0, 4, 5), frame(0, 2, 4, 1, 2)],
  ]) {
    const { port, received, reason } = await central();
    invalid.forEach(port.receive);
    assert.match((await reason)!, /格式/);
    assert.equal(port.active(), false);
    assert.equal(received.length, 0);
  }
  const { wire, port } = await central(() => new Promise(() => {}));
  const sending = wire.send(bytes(47));
  port.receive(ack(0));
  await assert.rejects(sending, /顺序/);
});

test('手机主动挂断后，中心端不等底层断连、不会回 ACK 或交付半包', async () => {
  const { wire, port, sent, received, reason } = await central();
  const pending = wire.send(bytes(1));
  port.receive(frame(0, 0, 2, 7));
  port.receive(Uint8Array.of(4));
  port.receive(frame(0, 1, 2, 8));
  port.receive(ack(0));
  await assert.rejects(pending, /手机已关闭/);
  assert.match((await reason)!, /手机已关闭/);
  assert.equal(port.active(), false);
  assert.deepEqual(received, []);
  assert.equal(sent.length, 2); // HELLO and the single outgoing DATA frame.
});

test('关闭时取消等待和挂起写入；不接受未发出 ACK 就发来的下一包', async () => {
  const stop = new AbortController();
  stop.abort();
  let attached = false;
  await assert.rejects(
    openTransport('central', stop.signal, () => {
      attached = true;
    }),
    { name: 'AbortError' },
  );
  assert.equal(attached, false);
  const { wire, ctrl, reason, port } = await central(() => new Promise(() => {}));
  let disposed = 0;
  port.cleanup(() => disposed++);
  const writes = [wire.send(bytes(1)), wire.send(bytes(2))];
  ctrl.abort();
  wire.close();
  port.fail(Error('late error'));
  await Promise.all(writes.map((p) => assert.rejects(p, { name: 'AbortError' })));
  await assert.rejects(wire.send(bytes(3)), { name: 'AbortError' });
  assert.equal(disposed, 1);
  assert.match((await reason)!, /取消/);
  const c = await central(() => new Promise(() => {}));
  const p = c.wire.send(bytes(1));
  c.port.receive(frame(0, 0, 1, 4));
  c.port.receive(frame(1, 0, 1, 5));
  await assert.rejects(p, /顺序/);
  assert.deepEqual(c.received, [Uint8Array.of(4)]);
});

test('协商容量和握手校验；拒绝非法包长与过多排队', async () => {
  const { signal } = new AbortController();
  for (const invalid of [[2, 19, 0], [2, 1, 2], [2, 0], [1], [3, 20, 0]]) {
    await assert.rejects(
      openTransport('central', signal, (p) =>
        p.start(async () => {
          p.receive(Uint8Array.from(invalid));
        }),
      ),
      /格式/,
    );
  }
  await assert.rejects(
    openTransport('peripheral', signal, (p) => {
      p.start(async () => {});
      p.receive(ack(1));
    }),
    /格式/,
  );
  for (const len of [0, 16385]) {
    const c = await central();
    await assert.rejects(c.wire.send(bytes(len)), /16384/);
    assert.ok(!c.port.active());
  }
  const c = await central(() => new Promise(() => {}));
  const queue = Array.from({ length: 17 }, () => c.wire.send(bytes(1)));
  await Promise.all(queue.map((p) => assert.rejects(p, /过多/)));
});

test('超时区分协商、分片、半包及整包回执', async () => {
  await assert.rejects(
    openTransport('peripheral', new AbortController().signal, (p) => p.start(async () => {}), 20),
    /协商超时/,
  );
  const stalled = await central(() => new Promise(() => {}), 20);
  await assert.rejects(stalled.wire.send(bytes(1)), /分片发送超时/);
  const noAck = await central(undefined, 20);
  await assert.rejects(noAck.wire.send(bytes(1)), /没有确认/);
  const partial = await central(undefined, 20);
  partial.port.receive(frame(0, 0, 3, 1));
  assert.match((await partial.reason)!, /未收完整/);
});
