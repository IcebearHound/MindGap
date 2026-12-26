import type { Wire } from '../wire.ts';

export const serviceId = '8dd5a100-93ed-4d50-b475-18095f2e4d47';
export const receiveId = '8dd5a101-93ed-4d50-b475-18095f2e4d47';
export const indicateId = '8dd5a102-93ed-4d50-b475-18095f2e4d47';
const HELLO = 0x01,
  READY = 0x02,
  ACK = 0x03,
  GOODBYE = 0x04,
  DATA = 0x10;
const HEADER = 7,
  MAX = 16384;
const read = (v: Uint8Array, p: number) => v[p] | (v[p + 1] << 8);
const next = (n: number) => (n + 1) & 0xffff;
const control = (tag: number, value: number) => Uint8Array.of(tag, value, value >>> 8);
type Sender = (frame: Uint8Array) => Promise<void>;
type Message = { value: Uint8Array; resolve: () => void; reject: (e: Error) => void };
type Timer = ReturnType<typeof setTimeout>;

// The two device adapters only handle a single ATT value at a time. They
// never need to see the application's keys, files or pairing messages.
export type Port = {
  active: () => boolean;
  cleanup: (fn: () => void) => void;
  start: (write: Sender, maxFrame?: number) => void;
  receive: (frame: Uint8Array) => void;
  fail: (error: unknown) => void;
};

export function openTransport(
  role: 'central' | 'peripheral',
  signal: AbortSignal,
  attach: (port: Port) => void | Promise<void>,
  timeout = 15000,
): Promise<Wire> {
  return new Promise((resolve, reject) => {
    let ended: Error | undefined;
    let sendFrame: Sender | undefined;
    let frameSize = 20;
    let gotHello = false,
      sentHello = false,
      connected = false;
    let rxSeq = 0,
      txSeq = 0;
    let rx: Uint8Array | undefined,
      rxOffset = 0,
      receiptQueued = false;
    const inbox: Uint8Array[] = [];
    const messages: Message[] = [];
    const dispose = new Set<() => void>();
    let subscription: { receive: (bytes: Uint8Array) => void; closed: (reason?: string) => void } | undefined;
    let writeTimer: Timer | undefined, readTimer: Timer | undefined, ackTimer: Timer | undefined;
    let waitTimer = setTimeout(() => fail(Error('蓝牙连接等待超时，请重新发起配对。')), 150000);
    const att: { value: Uint8Array; done: () => void }[] = [];
    let writing = false,
      txOffset = 0,
      expectingAck = false,
      acknowledged = false,
      sent = false;
    const abort = () => fail(new DOMException('已取消蓝牙连接。', 'AbortError'));

    function fail(reason: unknown) {
      if (ended) return;
      ended = reason instanceof Error ? reason : Error('蓝牙已断开，请重新连接。');
      signal.removeEventListener('abort', abort);
      clearTimeout(waitTimer);
      clearTimeout(writeTimer);
      clearTimeout(readTimer);
      clearTimeout(ackTimer);
      att.length = 0;
      inbox.length = 0;
      rx = undefined;
      sendFrame = undefined;
      for (const m of messages.splice(0)) m.reject(ended);
      for (const fn of dispose) {
        try {
          fn();
        } catch {
          /* adapter may already be gone */
        }
      }
      dispose.clear();
      if (!connected) reject(ended);
      const old = subscription;
      subscription = undefined;
      if (old) queueMicrotask(() => old.closed(reason == null ? undefined : ended!.message));
    }

    // Exactly one outstanding write/indication. Receipt ACKs share this queue,
    // not the packet queue: two peers can finish a large send simultaneously.
    function drain() {
      if (ended || writing || !att.length) return;
      const current = att[0];
      writing = true;
      writeTimer = setTimeout(() => fail(Error('蓝牙分片发送超时，请让两台设备保持靠近。')), timeout);
      try {
        if (current.value[0] === DATA && txOffset === messages[0].value.length) expectingAck = true;
        // A new packet can legally arrive before the ACK's ATT callback,
        // but not before that ACK has actually been dispatched.
        if (current.value[0] === ACK) receiptQueued = false;
        sendFrame!(current.value)
          .then(() => {
            if (ended) return;
            clearTimeout(writeTimer);
            att.shift();
            writing = false;
            current.done();
            drain();
          })
          .catch(fail);
      } catch (error) {
        fail(error);
      }
    }
    function enqueue(value: Uint8Array, done = () => {}) {
      if (ended) return;
      if (att.length >= 4) {
        fail(Error('蓝牙写入队列拥塞，请重新连接。'));
        return;
      }
      att.push({ value, done });
      drain();
    }
    function finishPacket() {
      if (!acknowledged || !sent || ended) return;
      clearTimeout(ackTimer);
      const m = messages.shift()!;
      txSeq = next(txSeq);
      txOffset = 0;
      expectingAck = acknowledged = sent = false;
      m.resolve();
      if (messages.length) fragment();
    }
    function fragment() {
      const bytes = messages[0].value,
        size = bytes.length;
      const end = Math.min(size, txOffset + frameSize - HEADER);
      const frame = new Uint8Array(HEADER + end - txOffset);
      frame.set([DATA, txSeq, txSeq >>> 8, txOffset, txOffset >>> 8, size, size >>> 8]);
      frame.set(bytes.subarray(txOffset, end), HEADER);
      txOffset = end;
      enqueue(frame, () => {
        if (end < size) {
          fragment();
          return;
        }
        sent = true;
        ackTimer = setTimeout(() => fail(Error('对端没有确认收到蓝牙数据。')), timeout);
        finishPacket();
      });
    }

    const wire: Wire = {
      send(bytes) {
        if (ended) return Promise.reject(ended);
        if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX)
          fail(Error('每个蓝牙数据包必须为 1–16384 字节。'));
        if (messages.length >= 16) fail(Error('待发送的蓝牙数据过多，请等待上一包发送完成。'));
        if (ended) return Promise.reject(ended);
        return new Promise<void>((resolve, reject) => {
          messages.push({ value: new Uint8Array(bytes), resolve, reject });
          if (messages.length === 1) fragment();
        });
      },
      subscribe(receive, closed) {
        if (ended) {
          queueMicrotask(() => closed(ended!.message));
          return () => {};
        }
        if (subscription) throw Error('当前蓝牙连接已有接收方。');
        const current = { receive, closed };
        subscription = current;
        try {
          while (inbox.length && subscription === current) receive(inbox.shift()!);
        } catch (error) {
          fail(error);
        }
        return () => {
          if (subscription === current) subscription = undefined;
        };
      },
      close() {
        fail(undefined);
      },
    };

    function completeHello() {
      if (!gotHello || !sentHello || ended || connected) return;
      clearTimeout(waitTimer);
      connected = true;
      resolve(wire);
    }
    function helloSent() {
      sentHello = true;
      completeHello();
    }
    function validSize(n: number) {
      return Number.isInteger(n) && n >= 20 && n <= 512;
    }
    function bad() {
      throw Error('蓝牙帧格式、长度或顺序异常，已停止传输。');
    }
    function accept(v: Uint8Array) {
      if (!sendFrame || !v.length || v.length > frameSize) bad();
      if (!gotHello) {
        if (role === 'central') {
          if (v.length !== 3 || v[0] !== READY || !validSize(read(v, 1))) bad();
          frameSize = read(v, 1);
          gotHello = true;
          completeHello();
        } else {
          if (v.length !== 1 || v[0] !== HELLO) bad();
          gotHello = true;
          enqueue(control(READY, frameSize), helloSent);
        }
        return;
      }
      if (v[0] === GOODBYE) {
        if (role !== 'central' || v.length !== 1) bad();
        fail(Error('手机已关闭蓝牙连接，请重新配对。'));
        return;
      }
      if (v[0] === ACK) {
        if (v.length !== 3 || !expectingAck || acknowledged || read(v, 1) !== txSeq) bad();
        acknowledged = true;
        finishPacket();
        return;
      }
      if (
        receiptQueued ||
        v[0] !== DATA ||
        v.length <= HEADER ||
        read(v, 1) !== rxSeq ||
        read(v, 3) !== rxOffset
      )
        bad();
      const size = read(v, 5);
      if (!size || size > MAX || rxOffset + v.length - HEADER > size || (rx && rx.length !== size)) bad();
      if (!rx) rx = new Uint8Array(size);
      rx.set(v.subarray(HEADER), rxOffset);
      rxOffset += v.length - HEADER;
      clearTimeout(readTimer);
      if (rxOffset < size) {
        readTimer = setTimeout(() => fail(Error('蓝牙数据未收完整，请重新连接。')), timeout);
        return;
      }
      const data = rx,
        seq = rxSeq;
      rx = undefined;
      rxSeq = next(rxSeq);
      rxOffset = 0;
      receiptQueued = true;
      if (subscription) subscription.receive(data);
      else if (inbox.length < 4) inbox.push(data);
      else throw Error('蓝牙接收方尚未就绪，请重新连接。');
      enqueue(control(ACK, seq));
    }
    const port: Port = {
      active: () => !ended,
      cleanup(fn) {
        if (ended) fn();
        else dispose.add(fn);
      },
      start(write, maxFrame = 20) {
        if (ended) return;
        if (sendFrame || !validSize(maxFrame)) {
          fail(Error('蓝牙连接协商异常。'));
          return;
        }
        sendFrame = write;
        frameSize = maxFrame;
        clearTimeout(waitTimer);
        waitTimer = setTimeout(() => fail(Error('蓝牙连接协商超时，请重新连接。')), timeout);
        if (role === 'central') enqueue(Uint8Array.of(HELLO), helloSent);
      },
      receive(v) {
        if (!ended)
          try {
            accept(v);
          } catch (error) {
            fail(error);
          }
      },
      fail,
    };
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    try {
      Promise.resolve(attach(port)).catch(fail);
    } catch (error) {
      fail(error);
    }
  });
}
