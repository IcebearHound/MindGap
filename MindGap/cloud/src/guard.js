import { Problem, key, requireThat, missingSession } from './http.js';

export const minute = 60000;
export const day = 1440 * minute;
const utf8 = new TextEncoder();
const encode = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
export const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export async function digest(input) {
  const bytes = typeof input === 'string' ? utf8.encode(input) : input;
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

export function bearer(request) {
  const match = /^Bearer ([A-Za-z0-9_-]+)$/i.exec(request.headers.get('authorization') || '');
  requireThat(key(match?.[1]), 401, missingSession);
  return digest('bearer/v1:' + match[1]);
}

// A first-pass local burst filter keeps read floods away from D1. Only a
// rotating, truncated digest is retained here. No correctness depends on it.
const bursts = new Map();
let window = -1;
export async function burst(request, pair) {
  const minuteId = Math.floor(Date.now() / minute);
  const ip = request.headers.get('CF-Connecting-IP') || 'loopback';
  const identity = (await digest('edge/v1:' + minuteId + ':' + ip)).slice(0, 22);
  if (window !== minuteId) {
    bursts.clear();
    window = minuteId;
  }
  const bucket = (pair ? 'pair:' : 'sync:') + identity;
  const used = bursts.get(bucket) || 0;
  if (used >= (pair ? 360 : 1000)) throw new Problem(429, '请求过于频繁，请稍后重试。', 60);
  if (bursts.size < 4096 || used) bursts.set(bucket, used + 1);
  return identity;
}

// Hard, atomic fixed windows across PoPs. The gate prevents new per-client
// buckets from being allocated after the shared daily budget is exhausted.
async function spend(db, name, period, limit, cost = 1, gate = '', ceiling = 0) {
  const now = Date.now(),
    slot = Math.floor(now / period);
  const expires = (slot + 1) * period;
  const done = await db
    .prepare(
      `
    INSERT INTO limits(bucket, amount, expires)
    SELECT ?1, ?2, ?3 WHERE ?2 <= ?4
      AND NOT EXISTS (SELECT 1 FROM limits WHERE bucket=?5 AND amount+?2>?6)
    ON CONFLICT(bucket) DO UPDATE SET amount=amount+excluded.amount
    WHERE amount+excluded.amount <= ?4 RETURNING amount
  `,
    )
    .bind(name + ':' + slot, cost, expires, limit, gate + ':' + Math.floor(now / day), ceiling)
    .first();
  if (!done)
    throw new Problem(
      429,
      '本时段请求过多或云端免费额度已用完，请稍后重试。',
      Math.ceil((expires - now) / 1000),
    );
}

export async function limitPublic(db, identity, action, loginName) {
  const pair = action === 'pair';
  const scope = pair ? 'pair' : 'auth';
  const ceiling = pair ? 800 : 1200;
  await spend(db, scope + ':' + identity, minute, pair ? 16 : 20, 1, scope, ceiling);
  if (loginName) {
    const account = await digest('attempt/v1:' + loginName);
    await spend(db, 'attempt:' + account, minute, 10, 1, scope, ceiling);
  }
  if (action === 'register') {
    await spend(db, 'signup:' + identity, minute, 5, 1, 'signup', 100);
    await spend(db, 'signup', day, 100);
  }
  await spend(db, scope, day, ceiling);
}

// Work units approximate the insert/index/expiry costs, including later
// collection. D1's own daily limits remain authoritative.
export async function limitSync(db, owner, cost) {
  await spend(db, 'sync:' + owner, day, 48000, cost, 'sync', 64000);
  await spend(db, 'sync', day, 64000, cost);
}

export function housekeeping(db, now) {
  return [
    db
      .prepare(
        'DELETE FROM limits WHERE rowid IN (SELECT rowid FROM limits WHERE expires<=? ORDER BY expires LIMIT 32)',
      )
      .bind(now),
    db
      .prepare(
        'DELETE FROM sessions WHERE rowid IN (SELECT rowid FROM sessions WHERE expires<=? ORDER BY expires LIMIT 32)',
      )
      .bind(now),
    db
      .prepare(
        'DELETE FROM rooms WHERE rowid IN (SELECT rowid FROM rooms WHERE expires<=? ORDER BY expires LIMIT 32)',
      )
      .bind(now),
  ];
}

export function collect(db, now) {
  return db
    .prepare(
      `DELETE FROM chunks WHERE id IN (
    SELECT id FROM chunks WHERE expires<=? ORDER BY expires LIMIT 8
  )`,
    )
    .bind(now);
}
