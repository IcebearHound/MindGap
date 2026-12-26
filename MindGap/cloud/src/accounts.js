import { day, digest, random, limitPublic, housekeeping } from './guard.js';
import { object, key, requireThat, missingSession, ok, json } from './http.js';

const utf8 = new TextEncoder();
const verify = (salt, proof) => digest('proof/v1:' + salt + ':' + proof);
function checkProof(proof) {
  requireThat(key(proof), 400, '请提供完整的登录凭证。');
}
async function valid(user, proof) {
  const value = await verify(user?.salt ?? random(), proof);
  const expected = user?.verifier ?? random();
  return crypto.subtle.timingSafeEqual(utf8.encode(value), utf8.encode(expected)) && !!user;
}

export async function credentials(db, request, identity, register) {
  const { name, proof } = await object(request);
  requireThat(
    typeof name === 'string' && /^[a-z0-9_]{4,32}$/.test(name),
    400,
    '账号名称需为 4 至 32 位小写字母、数字或下划线。',
  );
  checkProof(proof);
  await limitPublic(db, identity, register ? 'register' : 'login');
  const now = Date.now();
  let id,
    epoch = 0;
  const statements = housekeeping(db, now);
  if (register) {
    id = random();
    const salt = random();
    statements.push(
      db
        .prepare(
          `
      INSERT INTO accounts(id,name,salt,verifier)
      SELECT ?,?,?,? WHERE (SELECT count(*) FROM accounts)<256
      ON CONFLICT(name) DO NOTHING
    `,
        )
        .bind(id, name, salt, await verify(salt, proof)),
    );
  } else {
    const user = await db
      .prepare('SELECT id,salt,verifier,epoch FROM accounts WHERE name=?')
      .bind(name)
      .first();
    requireThat(await valid(user, proof), 401, '账号名称或登录凭证不正确。');
    id = user.id;
    epoch = user.epoch;
  }

  // A deleted name may have been re-registered. Bind to the immutable account
  // ID and revocation epoch read during verification, never just to the name.
  const token = random(),
    expires = now + 30 * day;
  statements.push(
    db
      .prepare(
        `
    INSERT INTO sessions(digest,owner,expires)
    SELECT ?, id, ? FROM accounts WHERE id=? AND epoch=? RETURNING expires
  `,
      )
      .bind(await digest('bearer/v1:' + token), expires, id, epoch),
  );
  statements.push(
    db
      .prepare(
        `
    DELETE FROM sessions WHERE rowid IN (
      SELECT rowid FROM sessions WHERE owner=? ORDER BY rowid DESC LIMIT -1 OFFSET 12
    )
  `,
      )
      .bind(id),
  );
  const batch = await db.batch(statements);
  if (!batch.at(-2).results.length) {
    if (register) {
      const taken = await db.prepare('SELECT 1 FROM accounts WHERE name=?').bind(name).first();
      requireThat(!taken, 409, '这个账号名称已被使用。');
      requireThat(false, 507, '当前免费服务的账号名额已满。');
    }
    requireThat(false, 401, missingSession);
  }
  return json({ token, name, expires });
}

export async function sessionAction(db, request, identity, token, path) {
  const now = Date.now();
  let result;
  if (path === '/v1/logout') {
    result = await db
      .prepare('DELETE FROM sessions WHERE digest=? AND expires>? RETURNING owner')
      .bind(token, now)
      .first();
  } else if (path === '/v1/revoke') {
    result = await db
      .prepare(
        `
      UPDATE accounts SET epoch=epoch+1
      WHERE id=(SELECT owner FROM sessions WHERE digest=? AND expires>?) RETURNING id
    `,
      )
      .bind(token, now)
      .first();
  } else {
    const { proof } = await object(request);
    checkProof(proof);
    await limitPublic(db, identity, 'delete');
    const user = await db
      .prepare(
        `
      SELECT a.id,a.salt,a.verifier FROM sessions s JOIN accounts a ON a.id=s.owner
      WHERE s.digest=? AND s.expires>?
    `,
      )
      .bind(token, now)
      .first();
    requireThat(user, 401, missingSession);
    requireThat(await valid(user, proof), 403, '二次验证未通过，未删除任何学习资料。');
    result = await db
      .prepare(
        `
      DELETE FROM accounts WHERE id=? AND id=(
        SELECT owner FROM sessions WHERE digest=? AND expires>?
      ) RETURNING id
    `,
      )
      .bind(user.id, token, Date.now())
      .first();
  }
  requireThat(result, 401, missingSession);
  return ok();
}
