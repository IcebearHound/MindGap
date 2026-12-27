import { bearer, day, digest, random, limitPublic, housekeeping } from './guard.js';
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

const errors = {
  upgrade: '旧版凭据不正确或账号已升级，请核对后重试。',
  change: '当前密码不正确。',
  unlock: '当前密码不正确。',
  login: '账号名或密码不正确。',
};
function checkName(name) {
  requireThat(
    typeof name === 'string' && /^[a-z0-9_]{4,32}$/.test(name),
    400,
    '账号名称需为 4 至 32 位小写字母、数字或下划线。',
  );
}
function checkEnvelope({ passwordSalt, wrapped }) {
  requireThat(
    key(passwordSalt) && typeof wrapped === 'string' && /^[A-Za-z0-9_-]{80}$/.test(wrapped),
    400,
    '账号加密信息不完整，请重新设置密码。',
  );
}

// Only disclose the encrypted workspace secret after authentication. The
// public salt is independent of the server's verifier salt.
export async function passwordSalt(db, request, identity) {
  const { name } = await object(request);
  checkName(name);
  await limitPublic(db, identity, 'salt');
  const row = await db
    .prepare(
      `
    SELECT padding, (SELECT password_salt FROM accounts WHERE name=?) AS salt
    FROM password_settings WHERE id=1
  `,
    )
    .bind(name)
    .first();
  const padding = await digest('unknown/v1:' + row.padding + ':' + name);
  return json({ passwordSalt: row.salt ?? padding });
}

export async function credentials(db, request, identity, action, password = false) {
  const body = await object(request);
  const { name, proof, previousProof } = body;
  const register = action === 'register';
  const rotate = action === 'change' || action === 'upgrade';
  const legacy = !password || action === 'upgrade';
  checkName(name);
  checkProof(proof);
  if (password && (register || rotate)) checkEnvelope(body);
  if (rotate) checkProof(previousProof);
  await limitPublic(db, identity, action, password && !register ? name : undefined);
  const now = Date.now();
  let id,
    epoch = 0,
    verifierSalt = random(),
    wrapped = body.wrapped;
  const statements = housekeeping(db, now);
  if (register) {
    id = random();
    statements.push(
      db
        .prepare(
          `
      INSERT INTO accounts(id,name,salt,verifier,password_salt,wrapped)
      SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM accounts)<256
      ON CONFLICT(name) DO NOTHING
    `,
        )
        .bind(
          id,
          name,
          verifierSalt,
          await verify(verifierSalt, proof),
          password ? body.passwordSalt : null,
          password ? wrapped : null,
        ),
    );
  } else {
    const user = await db
      .prepare('SELECT id,salt,verifier,epoch,wrapped FROM accounts WHERE name=?')
      .bind(name)
      .first();
    const approved = await valid(user, rotate ? previousProof : proof);
    requireThat(
      approved && (user.wrapped === null) === legacy,
      401,
      password ? errors[action] : '账号名称或登录凭证不正确。',
    );
    id = user.id;
    epoch = user.epoch;
    if (action === 'unlock') {
      const active = await db
        .prepare('SELECT 1 FROM sessions WHERE digest=? AND owner=? AND expires>?')
        .bind(await bearer(request), id, Date.now())
        .first();
      requireThat(active, 401, missingSession);
      return json({ wrapped: user.wrapped });
    }
    if (rotate) {
      // Upgrade proves possession of the original secret. Password changes
      // additionally require an active session for this exact owner.
      const upgrade = action === 'upgrade';
      const current = upgrade ? null : await bearer(request);
      statements.push(
        db
          .prepare(
            `
        UPDATE accounts SET salt=?, verifier=?, password_salt=?, wrapped=?, epoch=epoch+1
        WHERE id=? AND epoch=? AND (?=1 OR EXISTS (
          SELECT 1 FROM sessions WHERE digest=? AND owner=accounts.id AND expires>?
        ))
      `,
          )
          .bind(
            verifierSalt,
            await verify(verifierSalt, proof),
            body.passwordSalt,
            wrapped,
            id,
            epoch,
            Number(upgrade),
            current,
            Date.now(),
          ),
      );
      epoch++;
    } else {
      verifierSalt = user.salt;
      wrapped = user.wrapped;
    }
  }

  return issueSession(db, statements, {
    id,
    epoch,
    verifierSalt,
    name,
    register,
    wrapped: password ? wrapped : undefined,
  });
}

async function issueSession(db, statements, { id, epoch, verifierSalt, name, register, wrapped }) {
  // The epoch blocks concurrent revocation. Matching the verifier salt also
  // ties issuance to the winning rotation when two changes race on that epoch.
  const token = random(),
    expires = Date.now() + 30 * day;
  statements.push(
    db
      .prepare(
        `
    INSERT INTO sessions(digest,owner,expires)
    SELECT ?, id, ? FROM accounts WHERE id=? AND epoch=? AND salt=? RETURNING expires
  `,
      )
      .bind(await digest('bearer/v1:' + token), expires, id, epoch, verifierSalt),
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
  return json({ token, name, expires, wrapped });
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
      SELECT a.id,a.salt,a.verifier,a.password_salt FROM sessions s JOIN accounts a ON a.id=s.owner
      WHERE s.digest=? AND s.expires>?
    `,
      )
      .bind(token, now)
      .first();
    requireThat(user, 401, missingSession);
    requireThat(
      await valid(user, proof),
      403,
      user.password_salt ? '密码不正确，未删除任何学习资料。' : '二次验证未通过，未删除任何学习资料。',
    );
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
