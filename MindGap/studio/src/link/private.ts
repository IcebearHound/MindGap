import type { Wire } from './wire.ts';
import {
  encode,
  join,
  loadMaterial,
  derive,
  open,
  seal,
  secret,
  utf8,
  type Bytes,
} from '../network/codec.ts';

export type PrivateEvents = {
  verify: (code: string, confirm: () => Promise<void>) => void;
  ready: (send: (data: Bytes) => Promise<void>) => void;
  message: (data: Bytes) => Promise<void> | void;
  closed: (reason: string) => void;
};
const fail = () => Error('无法核对这次连接。请断开后重新配对。');
const code = (bytes: Bytes) =>
  (new DataView(bytes.buffer, bytes.byteOffset).getUint32(0) % 1000000).toString().padStart(6, '0');
const commitment = async (key: Bytes) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', join(utf8('MG/commit/1'), key)));
const ec = { name: 'ECDH', namedCurve: 'P-256' };
export const maxClear = 16355;

/** The inviter commits to its ephemeral public key before receiving its peer's.
 * Compare the six digits on both physical screens. No filenames, profile names or
 * content on the link until both sides explicitly confirm the match. */
export function secureLink(wire: Wire, host: boolean, callbacks: PrivateEvents) {
  let phase: 'start' | 'peerKey' | 'reveal' | 'check' | 'up' | 'end' = 'start';
  let local = false,
    other = false;
  let tx = 0,
    rx = 0;
  let committed: Bytes;
  let read: CryptoKey, write: CryptoKey;
  let waiting = 0;
  let receiveQueue = Promise.resolve(),
    sending = Promise.resolve();
  const timer = setTimeout(() => stop('核对已超时。请重新配对。'), 100000);
  let remove = () => {};
  const pair = crypto.subtle.generateKey(ec, false, ['deriveBits']);
  const raw = pair
    .then((k) => crypto.subtle.exportKey('raw', k.publicKey))
    .then((value) => new Uint8Array(value));
  void raw.catch((e) => stop(String(e)));
  function stop(reason = '已断开连接。') {
    if (phase === 'end') return;
    phase = 'end';
    clearTimeout(timer);
    remove();
    wire.close();
    callbacks.closed(reason);
  }
  function valid() {
    if (phase === 'end') throw Error('两台设备已断开。');
  }
  function send(data: Bytes, confirm = false) {
    const task = sending.then(async () => {
      valid();
      if (!confirm && (phase !== 'up' || !data.length || data.length > maxClear)) throw fail();
      const body = await seal(write, data, 'MG/1/' + tx++);
      valid();
      await wire.send(join(Uint8Array.of(confirm ? 4 : 5), body));
    });
    sending = task.catch(() => stop('无法向另一台设备发送。请保持两端都在前台。'));
    return task;
  }
  function ready() {
    if (!local || !other || phase !== 'check') return;
    clearTimeout(timer);
    phase = 'up';
    callbacks.ready((data) => send(data));
  }
  async function exchange(remote: Bytes) {
    const peer = await crypto.subtle.importKey('raw', remote, ec, false, []);
    const ephemeral = await pair,
      own = await raw;
    if (encode(own) === encode(remote)) throw fail();
    const salt = encode(host ? join(own, remote) : join(remote, own));
    const shared = new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, ephemeral.privateKey, 256),
    );
    const root = await loadMaterial(shared);
    shared.fill(0);
    const [keyA, keyB, sas] = await Promise.all([
      secret(root, salt, 'host to guest'),
      secret(root, salt, 'guest to host'),
      derive(root, salt, 'comparison'),
    ]);
    read = host ? keyB : keyA;
    write = host ? keyA : keyB;
    valid();
    phase = 'check';
    let pending = false;
    callbacks.verify(code(sas), async () => {
      if (phase !== 'check' || local || pending) return;
      pending = true;
      local = true;
      const sent = send(new Uint8Array(), true);
      ready();
      await sent;
    });
  }
  async function handle(packet: Bytes) {
    valid();
    const kind = packet[0],
      content = packet.subarray(1);
    if (!host && phase === 'start' && kind === 1 && content.length === 32) {
      committed = content;
      phase = 'reveal';
      await wire.send(join(Uint8Array.of(2), await raw));
      return;
    }
    if (host && phase === 'peerKey' && kind === 2 && content.length === 65) {
      await wire.send(join(Uint8Array.of(3), await raw));
      await exchange(content);
      return;
    }
    if (!host && phase === 'reveal' && kind === 3 && content.length === 65) {
      if (encode(await commitment(content)) !== encode(committed)) throw fail();
      await exchange(content);
      return;
    }
    if (kind === 4 && phase === 'check' && !other && content.length === 28) {
      await open(read, content, 'MG/1/' + rx++);
      other = true;
      ready();
      return;
    }
    if (kind === 5 && phase === 'up' && content.length > 28) {
      const data = await open(read, content, 'MG/1/' + rx++);
      valid();
      await callbacks.message(data);
      return;
    }
    throw fail();
  }
  remove = wire.subscribe(
    (message) => {
      if (!message.byteLength || message.byteLength > 16384 || ++waiting > 1024) {
        stop('配对数据过多，请重试。');
        return;
      }
      const packet = new Uint8Array(message);
      receiveQueue = receiveQueue
        .then(() => handle(packet))
        .catch(() => stop(fail().message))
        .finally(() => {
          waiting--;
        });
    },
    (reason) => stop(reason),
  );
  if (host)
    void (async () => {
      const digest = await commitment(await raw);
      valid();
      phase = 'peerKey';
      await wire.send(join(Uint8Array.of(1), digest));
    })().catch(() => stop(fail().message));
  return stop;
}
