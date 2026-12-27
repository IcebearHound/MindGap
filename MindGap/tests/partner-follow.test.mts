import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uid } from '../studio/src/core/model.ts';
import type { FileState } from '../studio/src/link/files.ts';
import type { Inbox } from '../studio/src/link/session.ts';
import { makeFile } from '../studio/src/partner/message.ts';
import { replies, sameDraft } from '../studio/src/partner/follow.ts';

const pairId = uid();
function reply(pair = pairId): Inbox {
  const file = makeFile({
    v: 1,
    kind: 'answer',
    id: uid(),
    replyTo: uid(),
    answer: '试着画图。',
    model: false,
  });
  const { name, type, size } = file;
  return {
    file,
    pairId: pair,
    mode: 'offline',
    received: Date.now(),
    offer: { id: uid(), kind: 'file', name, type, size },
  };
}

test('重复检测按本地课堂、页、完整问题区分，保留题中数字与条件', () => {
  const r = { source: { id: 'first' }, brief: { page: 2, question: '计时 5 秒吗？' } };
  assert.ok(sameDraft(r, 'first', 2, '  计时 5 秒吗？\n'));
  assert.ok(!sameDraft(r, 'second', 2, r.brief.question));
  assert.ok(!sameDraft(r, 'first', 0, r.brief.question));
  assert.ok(!sameDraft(r, 'first', 2, '计时 50 秒吗？'));
  assert.ok(!sameDraft(r, 'first', 2, '不计时 5 秒吗？'));
});

test('单份、同名、倒序、重发均不靠文件名或最近一次传送推测归属', () => {
  const a = reply(),
    b = reply(),
    old = reply(uid());
  assert.equal(replies({ pairId, inbox: [a] }).exact, undefined);
  assert.deepEqual(replies({ pairId, inbox: [a] }).others, [a]);
  const seen = { ...a, seen: true };
  const wire = { pairId, inbox: [b, seen, old] };
  assert.equal(replies(wire, a.file).exact, seen);
  assert.deepEqual(replies(wire, a.file).others, [b]);
  assert.equal(replies(wire, old.file).exact, undefined);
  assert.equal(replies(wire, reply().file).exact, undefined);
  assert.deepEqual(replies({ ...wire, pairId: undefined }, a.file).others, []);
  assert.equal(replies({ pairId, inbox: [b] }, a.file).exact, undefined);
});

test('仅未完成的答复传送有接收入口，不冒认普通文件、拒收和中止', () => {
  const a = reply();
  const incoming = (state: FileState['state'], file = a.offer) =>
    replies({ pairId, from: { file, state, bytes: 0 }, inbox: [] }).incoming;
  assert.equal(incoming('waiting'), 'waiting');
  assert.equal(incoming('progress'), 'progress');
  assert.equal(incoming('declined'), undefined);
  assert.equal(incoming('cancelled'), undefined);
  assert.equal(incoming('failed'), undefined);
  assert.equal(incoming('delivered'), undefined);
  assert.equal(incoming('waiting', { ...a.offer, size: 100000 }), undefined);
  assert.equal(incoming('waiting', { ...a.offer, type: 'text/plain', name: '资料.txt' }), undefined);
});
