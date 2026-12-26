import type { Wire } from '../wire.ts';

const maxPacket = 16384;
const high = 256 * 1024;
const low = 64 * 1024;
const waitMs = 20_000;
type Listener = { message: (bytes: Uint8Array) => void; closed: (reason?: string) => void };

/** One reliable, ordered RTC message is one application packet. The upper
 * layer serializes sends; queued writes still share a single bounded pump. */
export class WifiWire implements Wire {
  private readonly early: Uint8Array[] = [];
  private listener?: Listener;
  private end?: Error;
  private outgoing: { data: Uint8Array<ArrayBuffer>; resolve: () => void; reject: (error: Error) => void }[] =
    [];
  private bytes = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly channel: RTCDataChannel;
  private readonly stop: (reason: Error, graceful?: boolean) => void;

  constructor(channel: RTCDataChannel, stop: (reason: Error, graceful?: boolean) => void) {
    this.channel = channel;
    this.stop = stop;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = low;
    channel.onbufferedamountlow = () => this.pump();
    channel.onmessage = (e) => {
      if (this.end) return;
      if (!(e.data instanceof ArrayBuffer) || !e.data.byteLength || e.data.byteLength > maxPacket) {
        stop(Error('收到无效的数据包，连接已关闭。'));
        return;
      }
      const bytes = new Uint8Array(e.data);
      if (!this.listener) {
        if (this.early.length >= 16) {
          stop(Error('接收尚未就绪，请重新配对。'));
          return;
        }
        this.early.push(bytes);
      } else this.deliver(this.listener, bytes);
    };
  }
  private deliver(listener: Listener, data: Uint8Array) {
    try {
      listener.message(data);
    } catch {
      this.stop(Error('未能处理接收到的数据。'));
    }
  }
  subscribe(message: Listener['message'], closed: Listener['closed']) {
    if (this.listener) throw Error('此通道已有接收方。');
    const listener = { message, closed };
    this.listener = listener;
    if (this.end) {
      this.listener = undefined;
      closed(this.end.message);
    } else
      while (this.listener === listener && this.early.length) this.deliver(listener, this.early.shift()!);
    return () => {
      if (this.listener === listener) this.listener = undefined;
    };
  }
  send(data: Uint8Array) {
    return new Promise<void>((resolve, reject) => {
      if (this.end) throw this.end;
      if (!(data instanceof Uint8Array) || !data.byteLength || data.byteLength > maxPacket)
        throw Error('每个数据包须为 1 到 16384 字节。');
      if (this.outgoing.length >= 64 || this.bytes + data.byteLength > high)
        throw Error('等待发送的数据过多，请按顺序发送。');
      this.outgoing.push({ data: new Uint8Array(data), resolve, reject });
      this.bytes += data.byteLength;
      this.pump();
    });
  }
  private pump() {
    if (this.end) return;
    const dc = this.channel;
    while (this.outgoing.length) {
      if (dc.readyState !== 'open') {
        this.stop(Error('Wi-Fi 通道已关闭。'));
        return;
      }
      const first = this.outgoing[0];
      if (dc.bufferedAmount + first.data.byteLength > high) {
        this.timer ??= setTimeout(() => this.stop(Error('传输等待超时，请检查两端网络。')), waitMs);
        return;
      }
      clearTimeout(this.timer);
      this.timer = undefined;
      try {
        dc.send(first.data);
      } catch {
        this.stop(Error('Wi-Fi 发送失败，请重新配对。'));
        return;
      }
      this.outgoing.shift();
      this.bytes -= first.data.byteLength;
      first.resolve();
    }
  }
  finish(reason: Error) {
    if (this.end) return;
    this.end = reason;
    clearTimeout(this.timer);
    this.channel.onbufferedamountlow = null;
    this.channel.onmessage = null;
    this.early.length = 0;
    for (const item of this.outgoing) item.reject(reason);
    this.outgoing = [];
    this.bytes = 0;
    const listener = this.listener;
    this.listener = undefined;
    listener?.closed(reason.message);
  }
  close() {
    this.stop(Error('Wi-Fi 连接已关闭。'), true);
  }
}
