import { digest, minute, limitPublic, housekeeping } from './guard.js';
import { json, object, ok, requireThat } from './http.js';

// The rendezvous address is a random capability, not a short pairing code.
// Both directions share the deadline of the first write, even if the answer
// arrives first. Posting the other half must never extend that deadline.
export async function pair(db, request, identity, room, direction) {
  const address = await digest('room/v1:' + room);
  if (request.method === 'GET') {
    const row = await db
      .prepare(
        `
      SELECT CASE WHEN ?='offer' THEN offer ELSE answer END AS data
      FROM rooms WHERE room=? AND expires>?
    `,
      )
      .bind(direction, address, Date.now())
      .first();
    requireThat(row?.data, 404, '配对信息尚未送达或已过期。');
    return json({ data: row.data });
  }
  const { data } = await object(request, 150 * 1024);
  requireThat(typeof data === 'string' && data.length > 0, 400, '配对信息不能为空。');
  requireThat(data.length <= 24576, 413, '配对信息超过 24576 个字符。');
  await limitPublic(db, identity, 'pair');
  const now = Date.now();
  const write = db
    .prepare(
      `
    INSERT INTO rooms(room,offer,answer,expires)
    SELECT ?1,?2,?3,?4
    WHERE EXISTS(SELECT 1 FROM rooms WHERE room=?1) OR (SELECT count(*) FROM rooms)<128
    ON CONFLICT(room) DO UPDATE SET
      offer=CASE WHEN rooms.expires<=?5 THEN excluded.offer ELSE coalesce(rooms.offer,excluded.offer) END,
      answer=CASE WHEN rooms.expires<=?5 THEN excluded.answer ELSE coalesce(rooms.answer,excluded.answer) END,
      expires=CASE WHEN rooms.expires<=?5 THEN excluded.expires ELSE rooms.expires END
    WHERE rooms.expires<=?5 OR (rooms.offer IS NULL AND excluded.offer IS NOT NULL)
      OR (rooms.answer IS NULL AND excluded.answer IS NOT NULL)
    RETURNING expires
  `,
    )
    .bind(
      address,
      direction === 'offer' ? data : null,
      direction === 'answer' ? data : null,
      now + 5 * minute,
      now,
    );
  const batch = await db.batch([...housekeeping(db, now), write]);
  if (!batch.at(-1).results.length) {
    const taken = await db.prepare('SELECT 1 FROM rooms WHERE room=?').bind(address).first();
    requireThat(!taken, 409, '这一端的配对信息已发送，请勿覆盖。');
    requireThat(false, 507, '当前配对较多，请稍后重新发起。');
  }
  return ok();
}
