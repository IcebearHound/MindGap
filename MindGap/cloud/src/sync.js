import { collect, digest, housekeeping, limitSync, minute } from './guard.js';
import { json, key, missingSession, object, ok, read, requireThat } from './http.js';

const limit = 128 * 1024 * 1024;
const blockSize = 512 * 1024;
const maxBlocks = 2048;
const pool = 360 * 1024 * 1024;
const changed = '云端已有更新。请重新读取云端版本，再决定如何合并。';

function head(row) {
  return json(
    { revision: row.revision, blocks: JSON.parse(row.manifest), size: row.size, limit },
    {
      ETag: '"' + row.revision + '"',
    },
  );
}

async function snapshot(db, token) {
  const row = await db
    .prepare(
      `
    SELECT a.id,a.revision,a.size,a.manifest
    FROM sessions s JOIN accounts a ON s.owner=a.id
    WHERE s.digest=? AND s.expires>?
  `,
    )
    .bind(token, Date.now())
    .first();
  requireThat(row, 401, missingSession);
  return row;
}

export async function getHead(db, token, ctx) {
  const row = await snapshot(db, token);
  // Expiry is enforced in SELECTs; cleanup only frees disk, and never needs a timer.
  const now = Date.now();
  ctx.waitUntil(db.batch([...housekeeping(db, now), collect(db, now)]).catch(() => {}));
  return head(row);
}

export async function getBlock(db, token, id) {
  // D1's JS BLOB binding marshals every byte as an individual array element.
  // Keep BLOB storage on disk, but cross the binding as one bounded hex string.
  const row = await db
    .prepare(
      `
    SELECT hex(p.body) AS data FROM sessions s
    LEFT JOIN chunks c ON c.owner=s.owner AND c.block=?1 AND (c.expires IS NULL OR c.expires>?2)
    LEFT JOIN payloads p ON p.id=c.id
    WHERE s.digest=?3 AND s.expires>?2
  `,
    )
    .bind(id, Date.now(), token)
    .first();
  requireThat(row, 401, missingSession);
  requireThat(row.data, 404, '云端分块不存在或已过期，请重新同步。');
  return new Response(Uint8Array.fromHex(row.data), {
    headers: { 'Content-Type': 'application/octet-stream' },
  });
}

export async function putBlock(db, token, id, request) {
  const session = await db
    .prepare('SELECT owner FROM sessions WHERE digest=? AND expires>?')
    .bind(token, Date.now())
    .first();
  requireThat(session, 401, missingSession);
  const owner = session.owner;
  const bytes = await read(request, blockSize);
  const checksum = await digest(bytes);
  await limitSync(db, owner, 16);
  const now = Date.now(),
    expires = now + 60 * minute;
  const result = await db.batch([
    collect(db, now),
    // The quota test and reservation are one SQL statement in the payload's
    // transaction. Concurrent streams cannot both claim the last free slot.
    db
      .prepare(
        `
      INSERT INTO chunks(owner,block,bytes,checksum,expires)
      SELECT ?1,?2,?3,?4,?5 FROM usage u,usage g
      WHERE u.owner=?1 AND u.bytes+?3<=?6 AND u.items<?7
        AND g.owner='*' AND g.bytes+?3<=?8 AND g.items<12288
        AND u.bytes+?3<=(SELECT size+?11 FROM accounts WHERE id=?1)
        AND EXISTS (SELECT 1 FROM sessions WHERE digest=?9 AND owner=?1 AND expires>?10)
      ON CONFLICT(owner,block) DO NOTHING
    `,
      )
      .bind(
        owner,
        id,
        bytes.length,
        checksum,
        expires,
        limit * 2,
        maxBlocks * 2,
        pool,
        token,
        now,
        limit + 4 * 1024 * 1024,
      ),
    db
      .prepare(
        `
      INSERT INTO payloads(id,body)
      SELECT c.id,unhex(?1) FROM chunks c WHERE c.owner=?2 AND c.block=?3 AND c.checksum=?4
        AND NOT EXISTS(SELECT 1 FROM payloads p WHERE p.id=c.id)
        AND EXISTS (SELECT 1 FROM sessions WHERE digest=?5 AND owner=?2 AND expires>?6)
    `,
      )
      .bind(bytes.toHex(), owner, id, checksum, token, now),
    db
      .prepare(
        `
      UPDATE chunks SET expires=?1
      WHERE owner=?2 AND block=?3 AND checksum=?4 AND expires<?5
        AND EXISTS (SELECT 1 FROM sessions WHERE digest=?6 AND owner=?2 AND expires>?7)
    `,
      )
      .bind(expires, owner, id, checksum, now + 10 * minute, token, now),
    db
      .prepare(
        `
      SELECT c.checksum FROM sessions s LEFT JOIN chunks c ON c.owner=s.owner AND c.block=?
      WHERE s.digest=? AND s.owner=? AND s.expires>?
    `,
      )
      .bind(id, token, owner, now),
  ]);
  const row = result.at(-1).results[0];
  requireThat(row, 401, missingSession);
  requireThat(row.checksum, 507, '云端暂存区或共享空间已满，请稍后重试或减少同步范围。');
  requireThat(row.checksum === checksum, 409, '该分块标识已用于其他内容，请重新生成标识。');
  return ok();
}

export async function commit(db, token, request) {
  const current = await snapshot(db, token);
  const { revision, blocks } = await object(request, 128 * 1024);
  requireThat(
    Number.isSafeInteger(revision) && revision >= 0 && Array.isArray(blocks),
    400,
    '请提供版本号与有序分块清单。',
  );
  const match = request.headers.get('if-match');
  requireThat(match === null || match === String(revision) || match === '"' + revision + '"', 409, changed);
  requireThat(revision === current.revision, 409, changed);
  requireThat(blocks.length <= maxBlocks, 413, '一个快照最多容纳 2048 个分块。');
  requireThat(blocks.every(key) && new Set(blocks).size === blocks.length, 400, '分块标识不合法或有重复。');

  const previous = new Set(JSON.parse(current.manifest));
  let added = 0;
  for (const id of blocks) if (!previous.delete(id)) added++;
  await limitSync(db, current.id, 5 + 3 * (added + previous.size));
  const manifest = JSON.stringify(blocks);
  const now = Date.now();
  // json_each binds the entire ordered manifest as data (one parameter).
  // Revision, session validity, ownership, existence and size are tested in
  // the write itself. The earlier snapshot only assists validation/metering.
  const result = await db
    .prepare(
      `
    WITH needed AS (
      SELECT COUNT(*) AS n,coalesce(sum(c.bytes),0) AS total
      FROM json_each(?1) j JOIN chunks c ON c.owner=?2 AND c.block=j.value
      WHERE c.expires IS NULL OR c.expires>?3
    )
    UPDATE accounts SET revision=revision+1,manifest=?1,size=(SELECT total FROM needed)
    WHERE id=?2 AND revision=?4
      AND EXISTS(SELECT 1 FROM sessions WHERE digest=?5 AND owner=?2 AND expires>?3)
      AND (SELECT n=?6 AND total<=?7 FROM needed)
    RETURNING revision,size
  `,
    )
    .bind(manifest, current.id, now, revision, token, blocks.length, limit)
    .first();
  if (!result) {
    const latest = await snapshot(db, token);
    requireThat(latest.revision === revision, 409, changed);
    const sum = await db
      .prepare(
        `
      SELECT COUNT(*) AS n,coalesce(sum(c.bytes),0) AS total
      FROM json_each(?1) j JOIN chunks c ON c.owner=?2 AND c.block=j.value
      WHERE c.expires IS NULL OR c.expires>?3
    `,
      )
      .bind(manifest, current.id, now)
      .first();
    requireThat(sum.n === blocks.length, 409, '部分分块尚未上传或已过期，请核对云端版本并重新上传。');
    requireThat(sum.total <= limit, 413, '快照超过 128 MiB，请减少同步的附件。');
    requireThat(false, 409, changed);
  }
  return head({ ...result, manifest });
}
