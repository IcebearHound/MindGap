import {
  decode,
  derive,
  encode,
  fresh,
  loadMaterial,
  params,
  secret,
  open,
  seal,
  utf8,
  type Bytes,
} from './codec.ts';
import { request } from './api.ts';

export type Session = {
  name: string;
  token: string;
  expires: number;
  key: CryptoKey;
  index: CryptoKey;
  tag: string;
  passwordSalt?: string; // absent on a remembered pre-password session
};
export function accountName(value: string) {
  const name = value.trim().toLowerCase();
  if (!/^[a-z0-9_]{4,32}$/.test(name)) throw Error('账号须为 4 至 32 位英文字母、数字或下划线。');
  return name;
}
// This derivation stays identical across password changes and MG1 upgrades:
// snapshots, workspace IDs, attachment IDs and local sync exclusions all depend on it.
export async function workspaceKeys(name: string, raw: Bytes) {
  const material = await loadMaterial(raw);
  const salt = 'account:' + name;
  const [key, index, tag] = await Promise.all([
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
  return { key, index, tag: encode(tag) };
}

function legacyCard(value: string) {
  const parts = value.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'MG1') throw Error('请提供旧版保存的完整账号凭据。');
  const name = accountName(parts[1]);
  try {
    return { name, raw: decode(parts[2], 32) };
  } catch {
    throw Error('旧版凭据不完整，请重新复制。');
  }
}
async function legacyProof(name: string, raw: Bytes) {
  return encode(await derive(await loadMaterial(raw), 'account:' + name, 'login'));
}

export function checkPassword(password: string) {
  const length = Array.from(password).length;
  if (length < 15 || length > 128 || !password.trim())
    throw Error('密码需为 15–128 个字符，可以用一句好记的长句。');
  if (/^(.)\1+$/u.test(password) || /^1234567890?1234567890?$/.test(password))
    throw Error('这个密码很容易猜到，请换一句更独特的长句。');
}

// Fixed client parameters. A server response can neither lower the work factor
// nor increase it arbitrarily. The login proof cannot be used as the wrapping key.
async function passwordKeys(name: string, password: string, passwordSalt: string) {
  decode(passwordSalt, 32);
  const domain = 'mindgap/password/v1/' + name + '/' + passwordSalt;
  const input = utf8(password);
  const source = await crypto.subtle.importKey('raw', input, 'PBKDF2', false, ['deriveBits']);
  input.fill(0);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: utf8(domain), iterations: 600000 },
      source,
      256,
    ),
  );
  const material = await loadMaterial(bits);
  bits.fill(0);
  const proof = encode(await derive(material, domain, 'authenticate'));
  return { proof, domain, wrapping: await secret(material, domain, 'wrap workspace') };
}
type Grant = Pick<Session, 'name' | 'token' | 'expires'> & { wrapped: string };
type PasswordKeys = Awaited<ReturnType<typeof passwordKeys>>;
async function unwrap(keys: PasswordKeys, wrapped: string) {
  const box = decode(wrapped, 60);
  return open(keys.wrapping, box, keys.domain);
}

async function session(
  name: string,
  passwordSalt: string,
  grant: Grant,
  keys: PasswordKeys,
): Promise<Session> {
  if (grant.name !== name || !Number.isSafeInteger(grant.expires) || grant.expires <= Date.now())
    throw Error('登录信息异常，请检查系统时间。');
  decode(grant.token, 32);
  const raw = await unwrap(keys, grant.wrapped);
  try {
    return {
      name,
      passwordSalt,
      token: grant.token,
      expires: grant.expires,
      ...(await workspaceKeys(name, raw)),
    };
  } finally {
    raw.fill(0);
  }
}

async function setPassword(
  action: 'register' | 'upgrade' | 'change',
  name: string,
  password: string,
  raw: Bytes,
  previousProof?: string,
  token?: string,
) {
  try {
    checkPassword(password);
    const passwordSalt = encode(fresh());
    const keys = await passwordKeys(name, password, passwordSalt);
    const wrapped = encode(await seal(keys.wrapping, raw, keys.domain));
    const grant = await request<Grant>('/password/' + action, {
      method: 'POST',
      token,
      body: { name, passwordSalt, wrapped, proof: keys.proof, previousProof },
    });
    if (grant.wrapped !== wrapped) throw Error('未能核对账号信息，请重新登录。');
    return await session(name, passwordSalt, grant, keys);
  } finally {
    raw.fill(0);
  }
}

export async function authenticate(mode: 'register' | 'login', username: string, password: string) {
  const name = accountName(username);
  if (mode === 'register') return setPassword(mode, name, password, fresh());
  const { passwordSalt } = await request<{ passwordSalt: string }>('/password/salt', {
    method: 'POST',
    body: { name },
  });
  const keys = await passwordKeys(name, password, passwordSalt);
  const grant = await request<Grant>('/password/login', {
    method: 'POST',
    body: { name, proof: keys.proof },
  });
  return session(name, passwordSalt, grant, keys);
}

export async function upgradeAccount(card: string, password: string, current?: Session) {
  const { name, raw } = legacyCard(card);
  try {
    if (
      current &&
      (current.name !== name || current.passwordSalt || (await workspaceKeys(name, raw)).tag !== current.tag)
    )
      throw Error('请使用当前账号的旧版凭据。');
    return await setPassword('upgrade', name, password, raw, await legacyProof(name, raw));
  } finally {
    raw.fill(0);
  }
}

export async function changePassword(current: Session, password: string, next: string) {
  const { name, token, passwordSalt } = current;
  if (!passwordSalt) throw Error('请先升级旧版账号。');
  if (password === next) throw Error('新密码不能与当前密码相同。');
  checkPassword(next);
  const keys = await passwordKeys(name, password, passwordSalt);
  const { wrapped } = await request<{ wrapped: string }>('/password/unlock', {
    method: 'POST',
    token,
    body: { name, proof: keys.proof },
  });
  const raw = await unwrap(keys, wrapped);
  if ((await workspaceKeys(name, raw)).tag !== current.tag) {
    raw.fill(0);
    throw Error('当前账号已变化，请重新登录。');
  }
  return setPassword('change', name, next, raw, keys.proof, token);
}

export async function invalidate(session: Session, mode: 'logout' | 'revoke' | 'delete', confirm = '') {
  const { name, token, passwordSalt } = session;
  if (mode !== 'delete') return request('/' + mode, { token, method: 'POST' });
  let proof;
  if (passwordSalt) {
    proof = (await passwordKeys(name, confirm, passwordSalt)).proof;
  } else {
    const old = legacyCard(confirm);
    try {
      if (old.name !== name) throw Error('请使用当前账号的旧版凭据。');
      proof = await legacyProof(name, old.raw);
    } finally {
      old.raw.fill(0);
    }
  }
  return request('/account', { token, method: 'DELETE', body: { proof } });
}
