import { z } from 'zod';
import { type Bytes, utf8, stringOf, join } from '../network/codec.ts';
import { maxClear } from './private.ts';
import { lineFile, lineLimit, lineName } from './markText.ts';
const key = z.uuid();
const press = z.enum(['question', 'keypoint']);
export type Press = z.infer<typeof press>;
export const pressLabel = { question: '没跟上', keypoint: '记重点' } as const;
const position = z.object({
  textKey: z.uuidv4().optional(),
  page: z.number().int().min(0).max(20000),
  time: z
    .number()
    .int()
    .min(0)
    .max(7 * 86400),
});
export type Receipt = z.infer<typeof position>;

// A button press is a fixed short memo on older clients. Only a new client
// can deliberately accept it as a mark and acknowledge a durable position.
function pressMemo(kind: Press) {
  const label = pressLabel[kind];
  return new File(['随堂标记：' + label], label + '.txt', { type: 'text/plain' });
}
const desc = z
  .object({
    id: key,
    name: z
      .string()
      .min(1)
      .max(240)
      .regex(/^[^\u0000-\u001f/\\:*?"<>|\u202a-\u202e\u2066-\u2069]+$/),
    type: z
      .string()
      .max(150)
      .regex(/^[\x20-\x7e]*$/),
    size: z.number().int().positive(),
    kind: z.enum(['photo', 'note', 'file', 'lesson', 'library', 'sync', 'reply']),
    replyTo: key.optional(),
    photoFor: key.optional(),
    mark: press.optional(),
    markFor: z.uuidv4().optional(),
  })
  .refine(
    (v) =>
      !v.markFor ||
      (!v.mark &&
        v.kind === 'note' &&
        v.name === lineName &&
        v.type === 'text/plain' &&
        v.size <= lineLimit * 3),
  )
  .refine((v) => !v.photoFor || v.kind === 'photo')
  .refine((v) => {
    if (!v.mark) return true;
    const fixed = pressMemo(v.mark);
    return v.kind === 'note' && v.name === fixed.name && v.type === fixed.type && v.size === fixed.size;
  })
  .refine((v) => (v.kind === 'reply') === !!v.replyTo);
export type Offer = z.infer<typeof desc>;
export type Status = 'waiting' | 'progress' | 'delivered' | 'declined' | 'cancelled' | 'failed';
export type FileState = { file: Offer; state: Status; bytes: number; reason?: string; receipt?: Receipt };
export type Lane = 'from' | 'to';
type Events = {
  change: (lane: Lane, info: FileState) => void;
  arrived: (meta: Offer, file: File) => void;
  mark?: (meta: Offer, kind: Press) => Promise<Receipt>;
  added?: (id: string) => void;
  askPhoto: (id: string, anchored: boolean) => void;
  endPhoto?: (id: string, reason: 'declined' | 'cancelled' | 'failed') => void;
};
type Incoming = FileState & { blobs: Blob[]; pieces: Bytes[]; notified: number };
type Outgoing = FileState & { source: File; ack: number; run?: () => void };
const control = z.discriminatedUnion('op', [
  z.object({ op: z.literal('offer'), item: desc }),
  z.object({ op: z.literal('begin'), id: key }),
  z.object({ op: z.literal('photo'), id: key, anchored: z.literal(true).optional() }),
  z.object({
    op: z.literal('stop'),
    id: key,
    reason: z.enum(['declined', 'cancelled', 'failed']),
    invitation: z.literal(true).optional(),
  }),
  z.object({ op: z.literal('ack'), id: key, bytes: z.number().int().positive() }),
  z.object({ op: z.literal('done'), id: key, receipt: position.optional() }),
  z.object({ op: z.literal('added'), id: key }),
]);
const malformed = () => Error('接收的数据不是完整的传输消息。');
const group = 32;
const chunk = maxClear - 37;
export type Transport = 'wifi' | 'offline' | 'bluetooth' | 'bridge';
export const cameraGap = 5000;
export const maxSize = (mode: Transport) =>
  (mode === 'bluetooth' ? 6 : mode === 'bridge' ? 16 : 512) * 1024 * 1024;
export const limitOf = (kind: Offer['kind'], mode: Transport) =>
  Math.min(maxSize(mode), kind === 'photo' ? 50 * 1024 * 1024 : kind === 'note' ? 64000 : Infinity);
function publicState(x: FileState): FileState {
  return { file: x.file, state: x.state, bytes: x.bytes, reason: x.reason, receipt: x.receipt };
}

/** One file in each direction; the recipient grants space before the first byte.
 * At most two batches are awaiting acknowledgement; an interrupted partial file
 * never appears in the inbox, and bytes are discarded when the pair is closed. */
export function mailbox(mode: Transport, post: (data: Bytes) => Promise<void>, events: Events) {
  let rx: Incoming | undefined,
    tx: Outgoing | undefined,
    closed = false;
  let lastQuestion = -Infinity;
  let photoReceipt: ReturnType<typeof setTimeout> | undefined;
  function emit(k: Lane, item: FileState) {
    if (!closed) events.change(k, publicState(item));
  }
  const send = (p: z.infer<typeof control>) => post(join(Uint8Array.of(1), utf8(JSON.stringify(p))));
  function sealBatch(file: Incoming) {
    if (!file.pieces.length) return;
    file.blobs.push(new Blob(file.pieces));
    file.pieces = [];
  }
  function end(lane: Lane, state: Status, reason?: string) {
    if (lane === 'from' && rx) {
      const item = rx;
      rx = undefined;
      emit('from', { ...item, state, reason });
    } else if (lane === 'to' && tx) {
      const item = tx;
      tx = undefined;
      clearTimeout(photoReceipt);
      item.run?.();
      emit('to', { ...item, state, reason });
    }
  }
  async function stop(lane: Lane, state: 'declined' | 'cancelled' | 'failed' = 'cancelled') {
    const item = lane === 'from' ? rx : tx;
    if (!item) return;
    end(lane, state);
    await send({ op: 'stop', id: item.file.id, reason: state });
  }
  async function offer(
    source: File,
    kind: Offer['kind'],
    extra: Pick<Offer, 'replyTo' | 'mark' | 'markFor' | 'photoFor'>,
  ) {
    if (closed) throw Error('连接已断开，请重新配对。');
    if (tx) throw Error('请等待上一项传送完成。');
    const size = source.size;
    if (!size) throw Error('不能发送空文件。');
    if (size > limitOf(kind, mode)) {
      if (kind === 'note') throw Error('文字过长，请改用文件发送。');
      if (mode === 'bluetooth') throw Error('蓝牙直传每份限 6 MB。请压缩照片或使用 Wi-Fi。');
      if (mode === 'bridge') throw Error('跨网接力每份限 16 MB。大文件请用同一 Wi-Fi 直传或账号同步。');
      throw Error(
        kind === 'photo' ? '照片超过 50 MB，请压缩后发送。' : '文件超过 512 MB，请按节导出学习包。',
      );
    }
    const name =
      source.name.replace(/[\u0000-\u001f/\\:*?"<>|\u202a-\u202e\u2066-\u2069]/g, '_').slice(-240) ||
      '课堂附件';
    const file = desc.parse({
      id: crypto.randomUUID(),
      name,
      size,
      kind,
      ...extra,
      type: source.type.slice(0, 150),
    });
    tx = { file, source, state: 'waiting', bytes: 0, ack: 0 };
    emit('to', tx);
    try {
      await send({ op: 'offer', item: file });
      return file.id;
    } catch (e) {
      end('to', 'failed');
      throw e;
    }
  }
  async function pump(item: Outgoing) {
    const id = item.file.id;
    const prefix = join(Uint8Array.of(2), utf8(id));
    let flushed = performance.now();
    while (tx === item && item.bytes < item.file.size) {
      if (item.bytes - item.ack >= 2 * group * chunk) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('等待对方接收超时。')), 60000);
          item.run = () => {
            clearTimeout(timer);
            item.run = undefined;
            resolve();
          };
        });
        continue;
      }
      const start = item.bytes;
      const batch = new Uint8Array(await item.source.slice(start, start + group * chunk).arrayBuffer());
      if (batch.length !== Math.min(group * chunk, item.file.size - start))
        throw Error('原文件未能完整读出。');
      for (let offset = 0; offset < batch.length; offset += chunk) {
        if (tx !== item) return;
        const part = batch.subarray(offset, offset + chunk);
        item.bytes += part.length;
        await post(join(prefix, part));
        if (tx === item && (performance.now() - flushed > 120 || item.bytes === item.file.size)) {
          flushed = performance.now();
          emit('to', item);
        }
      }
    }
    // All bytes sent is not proof of delivery. A missing final 'done' must
    // not lock the sender's camera indefinitely on an otherwise open link.
    if (tx === item && item.file.kind === 'photo')
      photoReceipt = setTimeout(() => {
        if (tx === item) void stop('to', 'failed').catch(() => {});
      }, 60_000);
  }
  async function accept(id: string) {
    if (!rx || rx.file.id !== id || rx.state !== 'waiting') throw Error('这份邀请已失效。');
    rx.state = 'progress';
    rx.notified = performance.now();
    emit('from', rx);
    await send({ op: 'begin', id });
  }
  async function handle(data: Bytes) {
    if (closed) return;
    if (data[0] === 2) {
      if (data.length <= 37 || data.length > maxClear) throw malformed();
      const id = stringOf(data.subarray(1, 37));
      // A cancel message can cross the final in-flight batch on a full-duplex link.
      if (!rx || rx.file.id !== id) return;
      const n = data.length - 37;
      if (rx.state !== 'progress' || n !== Math.min(chunk, rx.file.size - rx.bytes)) throw malformed();
      rx.pieces.push(data.subarray(37));
      rx.bytes += n;
      if (rx.bytes === rx.file.size) {
        const item = rx;
        sealBatch(item);
        const file = new File(item.blobs, item.file.name, { type: item.file.type });
        if (file.size !== item.file.size) throw malformed();
        if (item.file.mark && events.mark) {
          const expected = utf8('随堂标记：' + pressLabel[item.file.mark]);
          const body = data.subarray(37);
          if (body.length !== expected.length || expected.some((b, i) => b !== body[i])) {
            await stop('from', 'failed');
            return;
          }
          try {
            item.receipt = position.parse(await events.mark(item.file, item.file.mark));
          } catch {
            if (rx === item) await stop('from', 'failed');
            return;
          }
          if (rx !== item) return;
          end('from', 'delivered');
          await send({ op: 'done', id, receipt: item.receipt });
          return;
        }
        end('from', 'delivered');
        events.arrived(item.file, file);
        await send({ op: 'done', id });
      } else {
        if (performance.now() - rx.notified > 120) {
          rx.notified = performance.now();
          emit('from', rx);
        }
        if (rx.pieces.length === group) {
          sealBatch(rx);
          await send({ op: 'ack', id, bytes: rx.bytes });
        }
      }
      return;
    }
    if (data[0] !== 1 || data.length > 2800) throw malformed();
    const p = control.parse(JSON.parse(stringOf(data.subarray(1))));
    if (p.op === 'added') {
      events.added?.(p.id);
      return;
    }
    if (p.op === 'photo') {
      if (Date.now() - lastQuestion >= cameraGap) {
        lastQuestion = Date.now();
        events.askPhoto(p.id, !!p.anchored);
      } else if (p.anchored) await send({ op: 'stop', id: p.id, invitation: true, reason: 'failed' });
      return;
    }
    if (p.op === 'offer') {
      const file = p.item;
      if (rx || file.size > limitOf(file.kind, mode) || tx?.file.id === file.id) {
        await send({ op: 'stop', id: file.id, reason: 'failed' });
        return;
      }
      rx = { file, bytes: 0, state: 'waiting', notified: 0, blobs: [], pieces: [] };
      emit('from', rx);
      return;
    }
    if (p.op === 'stop') {
      if (p.invitation) {
        events.endPhoto?.(p.id, p.reason);
        return;
      }
      if (tx?.file.id === p.id) end('to', p.reason);
      if (rx?.file.id === p.id) end('from', p.reason);
      return;
    }
    if (!tx || tx.file.id !== p.id) return;
    if (p.op === 'begin') {
      if (tx.state !== 'waiting') throw malformed();
      tx.state = 'progress';
      emit('to', tx);
      const active = tx;
      void pump(active).catch(() => {
        if (tx === active) void stop('to', 'failed').catch(() => {});
      });
    } else if (p.op === 'ack') {
      if (tx.state !== 'progress' || p.bytes > tx.bytes || p.bytes <= tx.ack) throw malformed();
      tx.ack = p.bytes;
      tx.run?.();
    } else if (p.op === 'done') {
      if (tx.bytes !== tx.file.size || (p.receipt && !tx.file.mark)) throw malformed();
      tx.receipt = p.receipt;
      end('to', 'delivered');
    }
  }
  return {
    handle,
    offer: (source: File, kind: Offer['kind'], replyTo?: string) => offer(source, kind, { replyTo }),
    mark: (kind: Press) => offer(pressMemo(kind), 'note', { mark: kind }),
    addLine: (text: string, markFor: string) => offer(lineFile(text), 'note', { markFor }),
    added: (id: string) => send({ op: 'added', id }),
    replyPhoto: (source: File, photoFor: string) => offer(source, 'photo', { photoFor }),
    accept,
    stop,
    askCamera: (id?: string) =>
      send({ op: 'photo', id: id ?? crypto.randomUUID(), anchored: id ? true : undefined }),
    endPhoto: (id: string, reason: 'cancelled' | 'declined') =>
      send({ op: 'stop', id, reason, invitation: true }),
    close() {
      end('from', 'failed', '连接已断开');
      end('to', 'failed', '连接已断开');
      closed = true;
    },
  };
}
export type Mailbox = ReturnType<typeof mailbox>;
