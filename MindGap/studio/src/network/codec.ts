/** Single, canonical byte encoding for key cards, pairing and encrypted block IDs. */
export type Bytes = Uint8Array<ArrayBuffer>;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
export const utf8 = (text: string) => encoder.encode(text);
export const stringOf = (bytes: Bytes) => decoder.decode(bytes);
export function join(...parts: Uint8Array[]): Bytes {
  const bytes = new Uint8Array(parts.reduce((sum, p) => sum + p.byteLength, 0));
  let offset = 0;
  for (const p of parts) {
    bytes.set(p, offset);
    offset += p.byteLength;
  }
  return bytes;
}
export const fresh = (count = 32) => crypto.getRandomValues(new Uint8Array(count));
export function encode(data: Uint8Array) {
  let value = '';
  for (let i = 0; i < data.length; i += 8192) value += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(value).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export function decode(value: string, count?: number): Bytes {
  if (!/^[a-zA-Z0-9_-]+$/.test(value) || value.length % 4 === 1 || value.length > 48000)
    throw Error('编码格式不正确。');
  const raw = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  if ((count !== undefined && count !== bytes.length) || encode(bytes) !== value)
    throw Error('编码长度或结尾不正确。');
  return bytes;
}
export const loadMaterial = (raw: Bytes) =>
  crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey', 'deriveBits']);
export const params = (salt: string, purpose: string) => ({
  name: 'HKDF',
  hash: 'SHA-256',
  salt: utf8(salt),
  info: utf8('mindgap/v1/' + purpose),
});
export async function derive(material: CryptoKey, salt: string, purpose: string) {
  return new Uint8Array(await crypto.subtle.deriveBits(params(salt, purpose), material, 256));
}
export const secret = (material: CryptoKey, salt: string, purpose: string) =>
  crypto.subtle.deriveKey(params(salt, purpose), material, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
export async function seal(key: CryptoKey, data: Bytes, domain: string) {
  const iv = fresh(12);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8(domain) },
    key,
    data,
  );
  return join(iv, new Uint8Array(encrypted));
}
export async function open(key: CryptoKey, envelope: Bytes, domain: string) {
  if (envelope.length < 28) throw Error('加密内容不完整。');
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: envelope.subarray(0, 12), additionalData: utf8(domain) },
        key,
        envelope.subarray(12),
      ),
    );
  } catch {
    throw Error('内容校验失败。请检查账号、配对码或重新传输。');
  }
}
