import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adoptCorrection,
  backCorrection,
  backLabel,
  draftCard,
  reviewEvidence,
  reviseCard,
} from '../studio/src/core/cardBack.ts';
import {
  blank,
  newLesson,
  parsePackage,
  uid,
  type Card,
  type Note,
  type Turn,
} from '../studio/src/core/model.ts';
import { assess, challenge, independent } from '../studio/src/core/practice.ts';
import { today } from '../studio/src/core/time.ts';

function fixture() {
  const day = today();
  const quote = '录下十秒环境声，留给剪辑时填空。';
  const l = newLesson('摄影', '采访收音', [{ title: '采访收尾', text: quote }], 'jade', day);
  const first: Note = {
    id: uid(),
    created: day,
    updated: 1,
    time: 0,
    type: 'note',
    star: false,
    text: '采访结束时马上停止录音。',
  };
  const c = draftCard(l, 0, { note: first });
  c.step = 4;
  c.due = today(14);
  l.cards.push(c);
  l.attempts.push(assess(c, challenge(l, c), '马上停。', true, false).attempt);
  const h: Turn = {
    id: uid(),
    question: '这条笔记对吗？',
    answer: quote,
    note: first.id,
    page: 0,
    time: 0,
    day,
    createdAt: new Date().toISOString(),
    parentId: null,
    mode: '笔记核对 · 推导',
    refs: [
      { lesson: l.id, page: 0, time: 0, kind: '笔记', note: first.id, label: '笔记', quote: first.text },
    ],
  };
  const fix: Note = {
    ...first,
    id: uid(),
    type: 'recall',
    text: '再录十秒环境声。',
    updated: 2,
    response: { turn: h.id, question: h.question },
    refs: [{ lesson: l.id, page: 0, time: 0, kind: '课件', label: '采访收尾', quote }],
  };
  l.history.push(h);
  l.notes.push(first, fix);
  return { l, c, first, h, fix };
}

test('先制卡再订正：只拦下原文卡；另写卡背只作对照，客观题与同页卡不跟着改', () => {
  const { l, c, fix } = fixture();
  assert.deepEqual(backCorrection(l, c), { stale: true, choices: [fix] });
  assert.equal(reviewEvidence(l, c), '旧卡背待核对');
  assert.equal(backCorrection(l, { ...c, basis: undefined })?.stale, true);
  const custom = { ...c, answer: '备份录音。' };
  assert.deepEqual(backCorrection(l, custom), { stale: false, choices: [fix] });
  assert.equal(custom.answer, '备份录音。');
  const unrelated: Card[] = [
    { ...c, note: undefined },
    { ...c, note: uid() },
    { ...c, topic: 'count' },
    { ...c, derived: { kind: '原文回忆', source: '课件', hint: '', quote: c.answer } },
    { ...c, figure: { x: 0, y: 0, w: 0.2, h: 0.2 } },
    { ...c, basis: { kind: 'turn', refs: l.history[0].refs } },
    { ...c, basis: { kind: 'page', refs: [] } },
  ];
  for (const card of unrelated) {
    const current = { ...l, cards: [card] };
    assert.equal(backCorrection(current, card), undefined);
    assert.throws(() => adoptCorrection(current, card, fix), /重新核对/);
  }
});

test('采用选定订正只改一张卡：保留历史，重置间隔，首次看过答案不计独立完成', () => {
  const { l, first, c, fix } = fixture();
  const other = { ...fix, id: uid(), text: '继续录十秒，给剪辑留素材。' };
  l.notes.push(other);
  // This card used to be graded before it was rewritten as a personal back.
  const quiz = { ...c, topic: 'count' };
  l.attempts.push(assess(quiz, challenge(l, quiz), '正确选项', true, false).attempt);
  const before = structuredClone(l);
  assert.deepEqual(backCorrection(l, c)?.choices, [fix, other]);
  const updated = adoptCorrection(l, c, other);
  assert.deepEqual(l, before);
  assert.deepEqual(updated, {
    ...c,
    note: other.id,
    answer: other.text,
    basis: { kind: 'response', refs: other.refs },
    step: 0,
    due: today(),
    support: 'solution',
  });
  assert.notEqual(updated.basis!.refs[0], other.refs![0]);
  l.cards = [updated];
  assert.equal(backCorrection(l, updated), undefined);
  assert.equal(reviewEvidence(l, updated), '卡背已更新 · 待重练');
  assert.equal(backLabel(updated, l), '卡背 · 我的订正');
  assert.throws(() => adoptCorrection(l, c, other), /重新核对/);
  const record = assess(updated, challenge(l, updated), other.text, true, false);
  assert.equal(record.passed, false);
  assert.equal(record.step, 0);
  assert.equal(record.attempt.self, true);
  assert.equal(record.attempt.support, 'solution');
  assert.equal(independent(record.attempt), false);
  const copy = parsePackage({ ...blank(), lessons: [l] }).lessons[0];
  assert.equal(copy.attempts[0].answer, first.text);
  assert.equal(copy.cards[0].answer, other.text);
  assert.equal(copy.attempts.length, before.attempts.length);
});

test('过期编辑器、删除和跨课同名引用均不得覆盖；历史订正只认原卡的确切旧文', () => {
  const { l, first, c, h, fix } = fixture();
  const changed = { ...fix, text: '等十秒，再停止。' };
  const latest = { ...l, notes: [first, changed] };
  assert.throws(() => adoptCorrection(latest, c, fix), /重新核对/);
  const updated = adoptCorrection(l, c, fix);
  assert.deepEqual(backCorrection(latest, updated), { stale: true, choices: [changed] });
  for (const altered of [
    { ...l, cards: [] },
    { ...l, cards: [{ ...c, answer: '我刚写的卡背' }] },
    { ...l, notes: [first] },
    { ...l, history: [] },
    { ...l, history: [{ ...h, question: '另一个问题' }] },
    { ...l, history: [{ ...h, refs: [{ ...h.refs[0], lesson: uid() }] }] },
  ])
    assert.throws(() => adoptCorrection(altered, c, fix), /重新核对/);
  for (const notes of [[fix], [{ ...first, text: '换个话题。' }, fix]]) {
    assert.equal(backCorrection({ ...l, notes }, c)?.stale, true);
    assert.equal(backCorrection({ ...l, notes }, { ...c, answer: '换个话题。' }), undefined);
  }
  assert.equal(backCorrection({ ...l, notes: [first] }, updated), undefined);
});

test('手动修改待核对卡也重置旧进度；仅调日期和其他卡继续遵循原约定', () => {
  const { l, c } = fixture();
  const manual = reviseCard(l, c, c.question, '我自己的新卡背。');
  assert.equal(manual.step, 0);
  assert.equal(manual.due, today());
  assert.equal(manual.support, 'solution');
  assert.equal(manual.basis?.kind, 'note');
  assert.equal(backCorrection(l, manual)?.stale, false);
  assert.deepEqual(reviseCard(l, c, c.question, c.answer, today(2)), { ...c, due: today(2) });
  assert.equal(reviseCard(l, c, c.question, '手动改写。', today(2)).due, today(2));
  const other = reviseCard(l, { ...c, note: undefined }, c.question, '另一个答案');
  assert.equal(other.step, c.step);
  assert.equal(other.due, c.due);
  assert.equal(other.support, undefined);
});
