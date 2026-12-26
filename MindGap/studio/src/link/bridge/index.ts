import { derive, encode, loadMaterial, utf8, type Bytes } from '../../network/codec.ts';
import { cleanCode } from '../room.ts';
import type { Wire } from '../wire.ts';

const protocol = 'mindgap-link-v1';
const maxPacket = 16_384;
const highWater = 256 * 1024;
const idleMs = 20_000;
const reasons: Record<number, string> = {
  4001: '找不到正在等待的接力码。请检查输入，或让对方生成新码。',
  4002: '这个接力码已被占用，请重新生成。',
  4003: '接力服务繁忙或请求过于频繁，请稍后再试。',
  4004: '这次接力已超时，请重新配对。',
  4005: '这次接力已达传输上限。请重新配对或改用 Wi-Fi 直连。',
  4006: '接力协议异常，请确认两端都已更新后重新配对。',
  4007: '另一台设备已离线，请重新配对。',
};
const cancelled = () => new DOMException('已取消接力连接。', 'AbortError');
const unavailable = () => Error('无法连接加密接力。请检查网络，或改用直连。');
const interrupted = () => Error('接力连接已中断，请检查网络。');
type Listener = { message: (data: Uint8Array) => void; closed: (reason?: string) => void };
type Write = { bytes: Bytes; resolve: () => void; reject: (error: Error) => void };

/** The subprotocol carries a room identifier, never the pin. Once paired, each
 * binary message is exactly one secureLink packet in either direction. */
export async function connectBridge(
  url: string,
  pin: string,
  host: boolean,
  signal: AbortSignal,
  waiting: () => void,
): Promise<Wire> {
  if (signal.aborted) throw cancelled();
  if (typeof WebSocket !== 'function' || !globalThis.crypto?.subtle)
    throw Error('当前环境不支持加密接力，请使用新版浏览器或客户端。');
  const material = await loadMaterial(utf8(cleanCode(pin)));
  const room = encode(await derive(material, 'MG-Bridge', 'room'));
  if (signal.aborted) throw cancelled();
  let socket: WebSocket;
  try {
    socket = new WebSocket(url, [protocol, (host ? 'host.' : 'guest.') + room]);
  } catch {
    throw unavailable();
  }
  socket.binaryType = 'arraybuffer';
  return new Promise<Wire>((resolve, reject) => {
    let phase: 'opening' | 'register' | 'waiting' | 'ready' = 'opening';
    let ended: Error | undefined;
    let listener: Listener | undefined;
    const early: Bytes[] = [];
    const writes: Write[] = [];
    let queued = 0;
    let poll: ReturnType<typeof setTimeout> | undefined;
    let stalled: ReturnType<typeof setTimeout> | undefined;
    let idle: ReturnType<typeof setTimeout> | undefined;
    let pendingPongs = 0;
    let unanswered = 0;
    let lastProbe = 0;
    let deadline = setTimeout(() => stop(Error('连接接力服务超时，请检查网络。')), 15_000);
    const abort = () => stop(cancelled());

    function stop(reason: Error) {
      if (ended) return;
      ended = reason;
      signal.removeEventListener('abort', abort);
      clearTimeout(deadline);
      clearTimeout(poll);
      clearTimeout(stalled);
      clearTimeout(idle);
      socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
      socket.close();
      early.length = 0;
      for (const item of writes.splice(0)) item.reject(reason);
      if (phase !== 'ready') reject(reason);
      const old = listener;
      listener = undefined;
      old?.closed(reason.message);
    }

    // Only waiting/ready from the server or an actual application packet arms
    // the idle probe. It never moves the independent pairing/session deadline.
    function activity() {
      unanswered = 0;
      clearTimeout(idle);
      idle = setTimeout(probe, idleMs);
    }

    function probe() {
      if (ended) return;
      if (socket.readyState !== WebSocket.OPEN) return stop(interrupted());
      if (!writes.length && !socket.bufferedAmount) {
        const now = Date.now();
        // Count consecutive foreground probes, not wall time spent asleep
        // (e.g. while using the camera). A late pong can still cross ready.
        if (globalThis.document?.hidden || now - lastProbe > idleMs * 1.5) unanswered = 0;
        if (unanswered >= 3) return stop(interrupted());
        lastProbe = now;
        unanswered++;
        pendingPongs++;
        try {
          socket.send('mg:ping');
        } catch {
          return stop(interrupted());
        }
      }
      if (!ended) idle = setTimeout(probe, idleMs);
    }

    // Unlike RTCDataChannel, WebSocket has no bufferedamountlow event. Only
    // poll when the head write is blocked, with one shared stall deadline.
    function pump() {
      while (writes.length) {
        if (socket.readyState !== WebSocket.OPEN) return stop(Error('接力连接已断开。'));
        const first = writes[0];
        if (socket.bufferedAmount + first.bytes.length > highWater) {
          stalled ??= setTimeout(() => stop(Error('接力传输超时，请检查两端网络。')), 20_000);
          poll = setTimeout(pump, 25);
          return;
        }
        clearTimeout(stalled);
        stalled = undefined;
        try {
          socket.send(first.bytes);
        } catch {
          return stop(Error('接力发送失败，请重新配对。'));
        }
        activity();
        writes.shift();
        queued -= first.bytes.length;
        first.resolve();
      }
    }

    function deliver(bytes: Bytes) {
      if (!listener) {
        if (early.length >= 16) return stop(Error('接收尚未就绪，请重新配对。'));
        early.push(bytes);
        return;
      }
      try {
        listener.message(bytes);
      } catch {
        stop(Error('未能处理收到的接力数据。'));
      }
    }

    const wire: Wire = {
      send(data) {
        return new Promise<void>((resolve, reject) => {
          if (ended) throw ended;
          if (!(data instanceof Uint8Array) || !data.length || data.length > maxPacket)
            throw Error('每个数据包须为 1 到 16384 字节。');
          if (writes.length >= 64 || queued + data.length > highWater)
            throw Error('等待发送的数据过多，请按顺序发送。');
          writes.push({ bytes: new Uint8Array(data), resolve, reject });
          queued += data.length;
          if (writes.length === 1) pump();
        });
      },
      subscribe(message, closed) {
        if (listener) throw Error('此通道已有接收方。');
        const current = { message, closed };
        if (ended) closed(ended.message);
        else {
          listener = current;
          while (listener === current && early.length) deliver(early.shift()!);
        }
        return () => {
          if (listener === current) listener = undefined;
        };
      },
      close: () => stop(Error('接力连接已关闭。')),
    };

    signal.addEventListener('abort', abort, { once: true });
    socket.onerror = () => stop(phase === 'ready' ? interrupted() : unavailable());
    socket.onclose = ({ code }) => stop(Error(reasons[code] ?? '接力连接已断开，请检查网络后重试。'));
    socket.onopen = () => {
      if (socket.protocol !== protocol) return stop(Error(reasons[4006]));
      phase = host ? 'register' : 'waiting';
    };
    socket.onmessage = ({ data }) => {
      if (data === 'mg:pong' && pendingPongs > 0) {
        pendingPongs--;
        unanswered = 0;
      } else if (phase === 'register' && data === 'waiting') {
        phase = 'waiting';
        clearTimeout(deadline);
        deadline = setTimeout(() => stop(Error(reasons[4004])), 180_000);
        activity();
        try {
          waiting();
        } catch {
          stop(Error('无法显示接力码，请重新配对。'));
        }
      } else if (phase === 'waiting' && data === 'ready') {
        phase = 'ready';
        clearTimeout(deadline);
        deadline = setTimeout(() => stop(Error(reasons[4004])), 720_000);
        activity();
        resolve(wire);
      } else if (
        phase === 'ready' &&
        data instanceof ArrayBuffer &&
        data.byteLength > 0 &&
        data.byteLength <= maxPacket
      ) {
        activity();
        deliver(new Uint8Array(data));
      } else stop(Error(reasons[4006]));
    };
  });
}
