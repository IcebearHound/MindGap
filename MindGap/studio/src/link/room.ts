import {
  encode,
  fresh,
  decode,
  open,
  seal,
  utf8,
  stringOf,
  derive,
  loadMaterial,
  secret,
} from '../network/codec.ts';
import { request, ServiceError } from '../network/api.ts';
const chars = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function newCode() {
  return Array.from(fresh(16), (v) => chars[v & 31])
    .join('')
    .match(/.{4}/g)!
    .join('-');
}
export function cleanCode(value: string) {
  const pin = value
    .replace(/[\s-]/g, '')
    .toUpperCase()
    .replace(/[IO L]/g, (v) => (v === 'O' ? '0' : '1'));
  if (pin.length !== 16 || Array.from(pin).some((v) => !chars.includes(v)))
    throw Error('请输入另一台设备的 16 位配对码，或使用完整的离线码。');
  return pin;
}
// Never infer permission to use the relay from a local pairing code.
export const bridgePrefix = 'MGR1.';
export function bridgePin(value: string) {
  const raw = value.trim().toUpperCase();
  const pin = raw.startsWith(bridgePrefix) ? raw.slice(bridgePrefix.length) : raw;
  if (!/^(?:[A-Z0-9]{16}|[A-Z0-9]{4}(?:[- ][A-Z0-9]{4}){3})$/.test(pin))
    throw Error('请输入跨网接力码，或扫描另一端「跨网」中的二维码。');
  return cleanCode(pin);
}
function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    function cancel() {
      clearTimeout(timer);
      reject(new DOMException('配对已取消。', 'AbortError'));
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
}
export async function room(pin: string, signal: AbortSignal) {
  const base = await loadMaterial(utf8(cleanCode(pin)));
  const key = await secret(base, 'MG-WiFi', 'signal');
  const path = '/pair/' + encode(await derive(base, 'MG-WiFi', 'room')) + '/';
  async function put(side: 'offer' | 'answer', code: string) {
    const data = encode(await seal(key, utf8(code), side));
    await request(path + side, { method: 'POST', body: { data }, signal, timeout: 14000 });
  }
  async function get(side: 'offer' | 'answer', wait = false) {
    const deadline = Date.now() + 158000;
    for (;;) {
      signal.throwIfAborted();
      try {
        const data = await request<{ data: string }>(path + side, { signal, timeout: 12000 });
        if (typeof data.data !== 'string' || data.data.length > 2600) throw Error('配对信息不完整。');
        return stringOf(await open(key, decode(data.data), side));
      } catch (e) {
        if (!(e instanceof ServiceError) || e.status !== 404) throw e;
        if (!wait) throw Error('找不到这个配对码，请检查输入或生成新的配对码。');
        if (Date.now() >= deadline) throw Error('配对已超时，请重新生成配对码。');
        await delay(2100, signal);
      }
    }
  }
  return { get, put };
}
