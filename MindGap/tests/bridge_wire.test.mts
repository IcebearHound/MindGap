import assert from 'node:assert/strict';
import { afterEach, beforeEach, test, type TestContext } from 'node:test';
import { connectBridge } from '../studio/src/link/bridge/index.ts';
import { maxClear, secureLink } from '../studio/src/link/private.ts';
import { cleanCode, newCode } from '../studio/src/link/room.ts';
import { derive, encode, loadMaterial, utf8, type Bytes } from '../studio/src/network/codec.ts';

const url = 'wss://relay.invalid/v1/link';
const pin = '0123-ABCD-HJKM-WXYZ';
const protocol = 'mindgap-link-v1';
const original = globalThis.WebSocket;
const controllers: AbortController[] = [];
class Socket {
  static OPEN = 1;
  static created: (socket: Socket) => void;
  url: string;
  offered: string[];
  protocol = '';
  binaryType = 'blob';
  bufferedAmount = 0;
  readyState = 0;
  onopen?: () => void;
  onerror?: () => void;
  onmessage?: (event: { data: unknown }) => void;
  onclose?: (event: { code: number; reason: string }) => void;
  sent: Bytes[] = [];
  controls: string[] = [];
  peer?: Socket;
  constructor(url: string, offered: string[]) {
    this.url = url;
    this.offered = offered;
    Socket.created(this);
  }
  open(selected = protocol) {
    this.protocol = selected;
    this.readyState = Socket.OPEN;
    this.onopen!();
  }
  receive(data: unknown) {
    this.onmessage?.({ data });
  }
  send(data: Bytes | string) {
    if (typeof data === 'string') {
      this.controls.push(data);
      return;
    }
    this.sent.push(data);
    if (this.peer) queueMicrotask(() => this.peer?.receive(data.slice().buffer));
  }
  close() {
    this.readyState = 3;
  }
}
beforeEach(() => {
  globalThis.WebSocket = Socket as unknown as typeof WebSocket;
});
afterEach(() => {
  for (const c of controllers.splice(0)) c.abort();
  globalThis.WebSocket = original;
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}
async function dial(host = false, input = pin, onWaiting?: () => void) {
  const controller = new AbortController();
  controllers.push(controller);
  let shown = 0;
  const created = deferred<Socket>();
  Socket.created = created.resolve;
  const result = connectBridge(url, input, host, controller.signal, () => {
    shown++;
    onWaiting?.();
  });
  const socket = await created.promise;
  return { socket, result, controller, shown: () => shown };
}
async function pairGuest() {
  const { socket, result, controller } = await dial();
  socket.open();
  socket.receive('ready');
  return { socket, controller, wire: await result };
}

function noTimers(t: TestContext) {
  const now = Date.now();
  t.mock.timers.runAll();
  assert.equal(Date.now(), now, '断开后仍有计划任务');
}

test('接力仅在子协议里传角色和独立房间标识，主机收到 waiting 才能亮码', async () => {
  const host = await dial(true);
  const guest = await dial(false, ' ol23 abcd hjkm wxyz ');
  const base = await loadMaterial(utf8(cleanCode(pin)));
  const room = encode(await derive(base, 'MG-Bridge', 'room'));
  assert.match(room, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(room, encode(await derive(base, 'MG-WiFi', 'room')));
  for (const [role, client] of [
    ['host', host],
    ['guest', guest],
  ] as const) {
    const { socket } = client;
    assert.equal(socket.url, url);
    assert.deepEqual(socket.offered, [protocol, role + '.' + room]);
    assert.equal(socket.binaryType, 'arraybuffer');
    socket.open();
    assert.equal(client.shown(), 0);
  }
  host.socket.receive('waiting');
  assert.equal(host.shown(), 1);
  for (const { socket, result } of [host, guest]) {
    assert.deepEqual(socket.sent, []);
    socket.receive('ready');
    (await result).close();
  }
  assert.equal(guest.shown(), 0);
});

test(
  '双向接力沿用双屏核对：单方确认不能发，双方确认后最大帧和反向消息可解密',
  { timeout: 5000 },
  async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    function idle(seconds: number, ...sockets: Socket[]) {
      for (let i = 0; i < Math.floor(seconds / 20); i++) {
        const before = sockets.map((s) => s.controls.length);
        t.mock.timers.tick(20_000);
        for (const [index, socket] of sockets.entries()) {
          assert.deepEqual(socket.controls.slice(before[index]), ['mg:ping']);
          socket.receive('mg:pong');
        }
      }
      t.mock.timers.tick((seconds % 20) * 1000);
    }
    const code = newCode();
    const host = await dial(true, code);
    host.socket.open();
    host.socket.receive('waiting');
    idle(70, host.socket);
    const guest = await dial(false, code);
    host.socket.peer = guest.socket;
    guest.socket.peer = host.socket;
    guest.socket.open();
    const peers = [host, guest];
    const checks = peers.map(() => deferred<{ code: string; confirm: () => Promise<void> }>());
    const senders = peers.map(() => deferred<(bytes: Bytes) => Promise<void>>());
    const received = peers.map(() => deferred<Bytes>());
    let active = 0;
    for (const [i, { socket, result }] of peers.entries()) {
      socket.receive('ready');
      secureLink(await result, !i, {
        verify: (code, confirm) => checks[i].resolve({ code, confirm }),
        ready(send) {
          active++;
          senders[i].resolve(send);
        },
        message: received[i].resolve,
        closed() {},
      });
    }
    const [a, b] = await Promise.all(checks.map((p) => p.promise));
    assert.match(a.code, /^\d{6}$/);
    assert.equal(a.code, b.code);
    await a.confirm();
    assert.equal(active, 0);
    idle(60, host.socket, guest.socket);
    assert.equal(host.socket.sent.length + guest.socket.sent.length, 4);
    await b.confirm();
    const [sendA, sendB] = await Promise.all(senders.map((p) => p.promise));
    idle(90, host.socket, guest.socket);
    const packet = new Uint8Array(maxClear).fill(79);
    const reply = utf8('课堂笔记');
    await Promise.all([sendA(packet), sendB(reply)]);
    assert.deepEqual(await received[1].promise, packet);
    assert.deepEqual(await received[0].promise, reply);
    assert.equal(host.socket.sent.at(-1)!.length, 16384);
    assert.equal(Buffer.from(guest.socket.sent.at(-1)!).includes('课堂笔记'), false);
  },
);

test('握手前后均可取消，非法输入和提前取消不建立连接', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let opened = 0;
  Socket.created = () => opened++;
  const c = new AbortController();
  const connect = (input: string) => connectBridge(url, input, true, c.signal, () => {});
  await assert.rejects(connect('wrong'), /16 位/);
  const pending = connect(pin);
  c.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(connect(''), { name: 'AbortError' });
  assert.equal(opened, 0);
  const host = await dial(true);
  host.socket.open();
  host.socket.receive('waiting');
  host.controller.abort();
  await assert.rejects(host.result, { name: 'AbortError' });
  assert.equal(host.socket.readyState, 3);
  const { wire, socket, controller } = await pairGuest();
  const closed: string[] = [];
  wire.subscribe(
    () => assert.fail(),
    (why) => closed.push(why!),
  );
  socket.bufferedAmount = 256 * 1024;
  const write = wire.send(Uint8Array.of(1));
  controller.abort();
  await assert.rejects(write, { name: 'AbortError' });
  wire.close();
  assert.equal(closed.length, 1);
  assert.match(closed[0], /取消/);
  assert.equal(socket.onmessage, null);
  noTimers(t);
});

test('拒绝错误子协议、握手乱序和重复控制消息，网络错误及关闭码不回显服务端原文', async () => {
  const bad = await dial();
  bad.socket.open(bad.socket.offered[1]);
  await assert.rejects(bad.result, /协议/);
  for (const [host, packets] of [
    [true, ['ready']],
    [true, ['waiting', 'waiting']],
    [true, ['mg:pong']],
    [true, ['waiting', 'mg:pong']],
    [false, ['mg:pong']],
    [false, ['waiting']],
    [false, [new ArrayBuffer(1)]],
  ] as const) {
    const { socket, result } = await dial(host);
    socket.open();
    for (const packet of packets) socket.receive(packet);
    await assert.rejects(result, /协议/);
    assert.equal(socket.readyState, 3);
  }
  const offline = await dial();
  offline.socket.onerror!();
  await assert.rejects(offline.result, /检查网络/);
  for (const [i, expected] of [/找不到/, /占用/, /繁忙/, /超时/, /上限/, /协议/, /离线/].entries()) {
    const { socket, result } = await dial();
    socket.open();
    socket.onclose!({ code: 4001 + i, reason: pin });
    await assert.rejects(
      result,
      (error: Error) => expected.test(error.message) && !error.message.includes(pin),
    );
  }
});

test('握手、亮码、配对和背压各自有时限，切换阶段会清理之前的计时器', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  function idle(socket: Socket, count: number) {
    for (let i = 1; i <= count; i++) {
      t.mock.timers.tick(20_000);
      assert.deepEqual(socket.controls, Array(i).fill('mg:ping'));
      socket.receive('mg:pong');
    }
    t.mock.timers.tick(19_999);
    assert.equal(socket.readyState, Socket.OPEN);
    t.mock.timers.tick(1);
    assert.equal(socket.controls.length, count);
  }
  for (const open of [false, true]) {
    const slow = await dial();
    if (open) slow.socket.open();
    t.mock.timers.tick(15_000);
    await assert.rejects(slow.result, /超时/);
    assert.deepEqual(slow.socket.controls, []);
    noTimers(t);
  }
  const host = await dial(true);
  host.socket.open();
  host.socket.receive('waiting');
  idle(host.socket, 8);
  await assert.rejects(host.result, /超时/);
  noTimers(t);
  const { wire, socket } = await pairGuest();
  idle(socket, 35);
  await assert.rejects(wire.send(Uint8Array.of(8)), /超时/);
  noTimers(t);
  const blocked = await pairGuest();
  blocked.socket.bufferedAmount = 256 * 1024;
  const write = blocked.wire.send(Uint8Array.of(8));
  t.mock.timers.tick(20_000);
  await assert.rejects(write, /超时/);
  assert.deepEqual(blocked.socket.controls, []);
  noTimers(t);
});

test('从亮码起空闲 20 秒保活，跨 ready 的回声不占早收缓存，不重复启用计时器', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { socket, result, shown } = await dial(true);
  socket.open();
  t.mock.timers.tick(12_000);
  socket.receive('waiting');
  t.mock.timers.tick(19_999);
  assert.deepEqual(socket.controls, []);
  t.mock.timers.tick(1);
  assert.deepEqual(socket.controls, ['mg:ping']);
  t.mock.timers.tick(7_000);
  socket.receive('ready');
  const wire = await result;
  socket.receive('mg:pong');
  assert.equal(shown(), 1);
  for (let i = 0; i < 16; i++) socket.receive(Uint8Array.of(i).buffer);
  const packets: number[] = [];
  const closed: string[] = [];
  wire.subscribe(
    (d) => packets.push(...d),
    (why) => closed.push(why!),
  );
  assert.deepEqual(
    packets,
    Array.from({ length: 16 }, (_, i) => i),
  );
  t.mock.timers.tick(19_999);
  assert.equal(socket.controls.length, 1);
  t.mock.timers.tick(1);
  assert.deepEqual(socket.controls, ['mg:ping', 'mg:ping']);
  socket.receive('mg:pong');
  assert.equal(packets.length, 16);
  assert.deepEqual(closed, []);
  socket.receive('mg:pong');
  assert.match(closed[0], /协议/);
  noTimers(t);
});

test('发包和收包都推迟保活；浏览器缓冲及待发队列均优先，不插入业务帧', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { socket, wire } = await pairGuest();
  const incoming: number[] = [];
  wire.subscribe(
    (d) => incoming.push(...d),
    () => {},
  );
  t.mock.timers.tick(19_999);
  await wire.send(Uint8Array.of(1));
  t.mock.timers.tick(19_999);
  socket.receive(Uint8Array.of(2).buffer);
  t.mock.timers.tick(19_999);
  assert.deepEqual(socket.controls, []);
  socket.bufferedAmount = 256 * 1024;
  t.mock.timers.tick(1);
  t.mock.timers.tick(19_999);
  const queued = wire.send(Uint8Array.of(3));
  socket.bufferedAmount = 0;
  t.mock.timers.tick(1);
  assert.deepEqual(socket.controls, []);
  t.mock.timers.tick(24);
  await queued;
  assert.deepEqual(socket.sent, [Uint8Array.of(1), Uint8Array.of(3)]);
  assert.deepEqual(incoming, [2]);
  t.mock.timers.tick(20_000);
  assert.deepEqual(socket.controls, ['mg:ping']);
  socket.receive('mg:pong');
  socket.receive('mg:ping');
  await assert.rejects(wire.send(Uint8Array.of(4)), /协议/);
  noTimers(t);
});

test('迟到回声、页面恢复和持续传输不误断；前台连续三次空闲探测无应答才报中断', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { socket, wire } = await pairGuest();
  const reasons: string[] = [];
  wire.subscribe(
    () => {},
    (reason) => reasons.push(reason!),
  );
  for (let i = 0; i < 3; i++) t.mock.timers.tick(20_000);
  t.mock.timers.tick(65_000); // A suspended tab runs only its one overdue timer.
  assert.deepEqual(socket.controls, Array(4).fill('mg:ping'));
  for (let i = 0; i < 4; i++) socket.receive('mg:pong');
  for (let i = 0; i < 3; i++) t.mock.timers.tick(20_000);
  for (let i = 0; i < 10; i++) {
    t.mock.timers.tick(12_000);
    socket.receive(Uint8Array.of(i).buffer);
  }
  assert.equal(socket.controls.length, 7);
  for (let i = 0; i < 3; i++) t.mock.timers.tick(20_000);
  t.mock.timers.tick(19_999);
  assert.equal(socket.controls.length, 10);
  assert.deepEqual(reasons, []);
  t.mock.timers.tick(1);
  assert.equal(reasons.length, 1);
  assert.match(reasons[0], /检查网络/);
  noTimers(t);
});

test('切到相机期间仍有心跳机会时，不把后台未派发的回声误判成断网', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const page = { hidden: true };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { value: page, configurable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const { socket, wire } = await pairGuest();
  for (let i = 0; i < 5; i++) t.mock.timers.tick(20_000);
  assert.deepEqual(socket.controls, Array(5).fill('mg:ping'));
  page.hidden = false;
  for (let i = 0; i < 5; i++) socket.receive('mg:pong');
  await wire.send(Uint8Array.of(1));
  wire.close();
  noTimers(t);
});

test('亮码失败、取消、主动断开、网络错误和保活发送失败均清理待执行任务', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const failed = await dial(true, pin, () => {
    throw Error(pin);
  });
  failed.socket.open();
  failed.socket.receive('waiting');
  await assert.rejects(failed.result, /无法显示/);
  noTimers(t);
  const host = await dial(true);
  host.socket.open();
  host.socket.receive('waiting');
  t.mock.timers.tick(20_000);
  host.controller.abort();
  await assert.rejects(host.result, { name: 'AbortError' });
  noTimers(t);
  for (const end of ['close', 'error', 'send']) {
    const { socket, wire } = await pairGuest();
    const reasons: string[] = [];
    wire.subscribe(
      () => assert.fail(),
      (reason) => reasons.push(reason!),
    );
    if (end === 'send')
      socket.send = () => {
        throw Error(pin);
      };
    t.mock.timers.tick(20_000);
    if (end === 'close') wire.close();
    if (end === 'error') socket.onerror!();
    assert.equal(reasons.length, 1);
    assert.match(reasons[0], end === 'close' ? /已关闭/ : /检查网络/);
    assert.ok(!reasons[0].includes(pin));
    assert.equal(socket.onmessage, null);
    noTimers(t);
  }
});

test('背压队列有界，源数组复用不串包，断开时拒绝全部排队写入', async () => {
  const { wire, socket } = await pairGuest();
  for (const n of [0, 16385]) await assert.rejects(wire.send(new Uint8Array(n)), /16384/);
  socket.bufferedAmount = 256 * 1024;
  const source = Uint8Array.of(1, 2, 3);
  const a = wire.send(source.subarray(1));
  source.fill(4);
  const b = wire.send(source);
  source.fill(0);
  assert.equal(socket.sent.length, 0);
  socket.bufferedAmount = 0;
  await Promise.all([a, b]);
  assert.deepEqual(socket.sent, [Uint8Array.of(2, 3), Uint8Array.of(4, 4, 4)]);
  socket.bufferedAmount = 256 * 1024;
  const writes = Array.from({ length: 16 }, () => wire.send(new Uint8Array(16384)));
  await assert.rejects(wire.send(source), /过多/);
  socket.onclose!({ code: 4005, reason: pin });
  await Promise.all(writes.map((p) => assert.rejects(p, /传输上限/)));
  await assert.rejects(wire.send(source), /传输上限/);
});

test('只缓存少量早到包，取消订阅与重新订阅不串包，超限或非二进制即关闭', async () => {
  const { wire, socket } = await pairGuest();
  const packets: number[] = [];
  const reasons: string[] = [];
  const listen = () =>
    wire.subscribe(
      (data) => packets.push(...data),
      (why) => reasons.push(why!),
    );
  socket.receive(Uint8Array.of(1).buffer);
  const remove = listen();
  assert.throws(listen, /已有/);
  remove();
  socket.receive(Uint8Array.of(2).buffer);
  listen();
  remove();
  socket.receive(Uint8Array.of(3).buffer);
  assert.deepEqual(packets, [1, 2, 3]);
  socket.receive('ready');
  wire.close();
  assert.equal(reasons.length, 1);
  assert.match(reasons[0], /协议/);
  for (const n of [0, 16385]) {
    const peer = await pairGuest();
    peer.socket.receive(new ArrayBuffer(n));
    await assert.rejects(peer.wire.send(Uint8Array.of(8)), /协议/);
  }
  const late = await pairGuest();
  for (let i = 0; i < 17; i++) late.socket.receive(new ArrayBuffer(1));
  late.wire.subscribe(
    () => assert.fail(),
    (why) => reasons.push(why!),
  );
  assert.match(reasons[1], /尚未就绪/);
});
