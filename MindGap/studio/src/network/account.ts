import { decode, derive, encode, fresh, loadMaterial, params, secret } from './codec.ts';
import { request } from './api.ts';

export type Session = {
  name: string;
  token: string;
  expires: number;
  key: CryptoKey;
  index: CryptoKey;
  tag: string;
};
export type Login = { name: string; proof: string; key: CryptoKey; index: CryptoKey; tag: string };
export function accountName(value: string) {
  const name = value.trim().toLowerCase();
  if (!/^[a-z0-9_]{4,32}$/.test(name)) throw Error('账号须为 4 至 32 位英文字母、数字或下划线。');
  return name;
}
export function keyCard(name: string) {
  return 'MG1.' + accountName(name) + '.' + encode(fresh());
}
// Credentials are separate HKDF outputs. The server never receives the master or data keys.
export async function keysOf(card: string): Promise<Login> {
  const parts = card.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'MG1') throw Error('请使用以 MG1. 开头的完整账号密钥。');
  const name = accountName(parts[1]);
  let raw;
  try {
    raw = decode(parts[2], 32);
  } catch {
    throw Error('密钥长度或格式不正确，请重新复制。');
  }
  const material = await loadMaterial(raw);
  raw.fill(0);
  const salt = 'account:' + name;
  const [proof, key, index, tag] = await Promise.all([
    derive(material, salt, 'login'),
    secret(material, salt, 'contents'),
    crypto.subtle.deriveKey(
      params(salt, 'attachment IDs'),
      material,
      { name: 'HMAC', hash: 'SHA-256', length: 256 },
      false,
      ['sign'],
    ),
    derive(material, salt, 'workspace identity'),
  ]);
  return { name, proof: encode(proof), key, index, tag: encode(tag) };
}
export async function authenticate(
  mode: 'register' | 'login',
  card: string,
  signal?: AbortSignal,
): Promise<Session> {
  const { name, proof, key, index, tag } = await keysOf(card);
  const result = await request<{ name: string; token: string; expires: number }>('/' + mode, {
    method: 'POST',
    body: { name, proof },
    signal,
  });
  if (result.name !== name || !Number.isSafeInteger(result.expires) || result.expires <= Date.now())
    throw Error('登录信息异常，请检查系统时间。');
  decode(result.token, 32);
  return { name, token: result.token, expires: result.expires, key, index, tag };
}
export async function invalidate(session: Session, mode: 'logout' | 'revoke' | 'delete', confirm?: string) {
  const token = session.token;
  if (mode !== 'delete') return request('/' + mode, { token, method: 'POST' });
  const { name, proof, tag } = await keysOf(confirm || '');
  if (name !== session.name || tag !== session.tag) throw Error('请提供当前账号的完整密钥。');
  return request('/account', { token, method: 'DELETE', body: { proof } });
}
