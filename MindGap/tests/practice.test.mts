import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backLabel, cardSources, draftCard, reviseCard } from '../studio/src/core/cardBack.ts';
import { gapFor } from '../studio/src/core/gaps.ts';
import {
  blank,
  newLesson,
  parsePackage,
  uid,
  type Card,
  type Note,
  type Source,
} from '../studio/src/core/model.ts';
import {
  assess,
  challenge,
  defaultDeck,
  dueCards,
  independent,
  isObjective,
  nextEvent,
  pageCard,
} from '../studio/src/core/practice.ts';
import { shift } from '../studio/src/core/time.ts';
import { resolveCitation } from '../studio/src/ui/citation.ts';

const day = '2026-12-27';
const quote = '看到小林带伞，推断下雨的概率 P(A|B) = 18/(18+12) = 60%。';
const question = '为什么分母是 18 + 12？';
function setup() {
  const l = newLesson(
    '概率论',
    '条件概率',
    [
      { title: '概率', text: quote },
      { title: '反向推断', text: '下雨时带伞的概率 P(B|A) = 18/20 = 90%。\n' + quote },
    ],
    'jade',
    day,
  );
  const n: Note = {
    id: uid(),
    type: 'question',
    text: question,
    time: 60,
    created: day,
    updated: 0,
    star: false,
  };
  l.notes.push(n);
  const ref: Source = { lesson: l.id, page: 1, time: 60, label: '反向推断', kind: '课件', quote };
  const c = draftCard(l, 1, {
    note: n,
    answer: '先数出所有带伞的日子。',
    basis: { kind: 'turn', refs: [ref] },
  });
  c.created = c.due = day;
  l.cards.push(c);
  return { l, n, ref, c };
}

test('新安装可以直接练示例；有了自己的课，即使未制卡也不自动拿示例补位', () => {
  const { l, c } = setup();
  l.sample = 'sql';
  c.sample = true;
  const own = setup().l;
  own.cards = [];
  assert.equal(defaultDeck([]), '我的卡');
  assert.deepEqual(dueCards([l], day), [{ l, c }]);
  const ls = [l, own];
  assert.deepEqual(dueCards(ls, day), []);
  assert.deepEqual(dueCards(ls, day, '示例卡'), [{ l, c }]);
  assert.match(nextEvent(l, c, [], day).title, /示例卡/);
});

test('同一示例课里自己建的卡优先自测；到期、逾期、提前和移出后的两队仍互不串题', () => {
  const { l, c } = setup();
  l.sample = 'sql';
  c.sample = true;
  c.due = shift(day, -1);
  const mine = draftCard(l, c.page);
  mine.due = shift(day, 1);
  l.cards.push(mine);
  assert.equal(defaultDeck([l]), '我的卡');
  assert.equal(pageCard(l, c.page), mine);
  assert.deepEqual(dueCards([l], day), []);
  assert.deepEqual(dueCards([l], mine.due), [{ l, c: mine }]);
  assert.deepEqual(dueCards([l], mine.due, '示例卡'), [{ l, c }]);
  assert.doesNotMatch(nextEvent(l, mine, [], day).title, /示例卡/);
  mine.archived = true;
  assert.deepEqual(dueCards([l], mine.due), []);
  assert.equal(pageCard(l, c.page), c);
  c.archived = true;
  assert.deepEqual(dueCards([l], mine.due, '示例卡'), []);
  assert.equal(pageCard(l, c.page), undefined);
});

test('课件摘录、讲解、个人作答与旧卡区分；日期编辑不改变来源，改背面仅保留独立的定位线索', () => {
  const { l, n, ref, c } = setup();
  assert.equal(backLabel(c), '卡背 · 助教回答');
  assert.equal(backLabel(draftCard(l, 1)), '卡背 · 建卡时的课件');
  assert.equal(draftCard(l, 1, { note: n }).answer, '');
  const reply = draftCard(l, 1, { answer: '30 天', basis: { kind: 'response', refs: [ref] } });
  assert.equal(backLabel(reply), '卡背 · 我上次的回答');
  for (const card of [c, reply]) {
    assert.notEqual(cardSources(l, card)[0], ref);
    assert.equal(reviseCard(l, card, question, card.answer, shift(day, 2)).basis, card.basis);
    const changed = reviseCard(l, card, question, '90%');
    assert.equal(backLabel(changed), '我的卡背');
    assert.deepEqual(cardSources(l, changed), [ref]);
    assert.notEqual(ref.quote, changed.answer);
    assert.equal(resolveCitation(l, ref).state, 'found');
  }
  const old = { ...c, basis: undefined, answer: '90%' };
  for (const card of [old, { ...old, answer: quote }]) {
    assert.equal(backLabel(card), '卡背 · 未记录来源');
    assert.deepEqual(cardSources(l, card), []);
  }
  // Even a perfect match on P1 must not repair a stale P2 citation.
  l.slides[1].text = quote + quote;
  assert.equal(resolveCitation(l, ref).state, 'unavailable');
  l.slides[1].text = '最近校订了数据。';
  assert.equal(resolveCitation(l, ref).state, 'unavailable');
  parsePackage({ ...blank(), lessons: [l] });
});

test('同日再回忆与跨日提前加练不累积间隔；到期、逾期照常进阶，保留实际作答', () => {
  const { l, c } = setup();
  const review = (date: string) => {
    const record = assess(c, challenge(l, c), '带伞共 30 天。', true, false, date);
    l.attempts.push(record.attempt);
    c.due = record.due;
    c.step = record.step;
    assert.equal(record.passed, true);
    assert.equal(independent(record.attempt), false);
    return [c.step, c.due, record.early];
  };
  assert.deepEqual(review(day), [1, shift(day, 1), false]);
  for (let i = 0; i < 4; i++) assert.deepEqual(review(day), [1, shift(day, 1), true]);
  assert.equal(dueCards([l], day).length, 0);
  assert.equal(dueCards([l], shift(day, 1)).length, 1);
  assert.deepEqual(review(shift(day, 1)), [2, shift(day, 4), false]);
  assert.deepEqual(review(shift(day, 3)), [2, shift(day, 4), true]);
  assert.deepEqual(review(shift(day, 5)), [3, shift(day, 12), false]);
  assert.equal(l.attempts.length, 8);
});

test('提前客观题独立答对仍可计入练习；答错留在今天，辅助完成明天复测，手排日期不被提前通过覆盖', () => {
  const { l, c } = setup();
  c.topic = 'count';
  c.due = shift(day, 10);
  const answer = (correct: boolean, hint = false) => assess(c, challenge(l, c), '作答', correct, hint, day);
  const first = answer(true);
  assert.equal(first.early, true);
  assert.equal(first.due, c.due);
  assert.equal(first.step, 0);
  assert.ok(independent(first.attempt));
  c.step = 5;
  assert.equal(answer(true).step, 5);
  assert.equal(answer(false).step, 0);
  assert.equal(answer(false).due, day);
  assert.equal(answer(true, true).step, 0);
  assert.equal(answer(true, true).due, shift(day, 1));
  c.support = 'solution';
  const seen = answer(true);
  assert.equal(seen.passed, false);
  assert.equal(seen.due, shift(day, 1));
  assert.equal(seen.attempt.support, 'solution');
  assert.equal(independent(seen.attempt), false);
  assert.equal(answer(false).due, day);
});

test('疑问操作按当前可做题型选择；自评和旧主题不能冒充客观题，原结果与后续改卡互不覆盖', () => {
  const { l, c, n, ref } = setup();
  assert.equal(gapFor(l, n).action, '闭卷回忆');
  l.attempts.push(assess(c, challenge(l, c), '60%', true, false, day).attempt);
  assert.equal(gapFor(l, n).tested, false);
  assert.equal(gapFor(l, n).action, '再回忆');
  assert.equal(gapFor(l, n).status, '仅有自评');
  const legacy = { ...c, id: uid(), topic: 'unknown' };
  const item: Card = {
    ...c,
    id: uid(),
    basis: undefined,
    derived: {
      kind: '迁移练习',
      source: '课件',
      quote: ref.quote,
      hint: '先确定分母',
      options: ['60%', '90%'],
      key: 0,
    },
  };
  l.cards.push(legacy, item);
  for (const x of [c, legacy, item]) assert.equal(isObjective(x), !!challenge(l, x).options);
  assert.equal(gapFor(l, n).best, item);
  assert.equal(gapFor(l, n).action, '验证一下');
  assert.equal(gapFor(l, n).tested, false);
  l.attempts.push(assess(item, challenge(l, item), '60%', true, false, day).attempt);
  assert.equal(gapFor(l, n).tested, true);
  const changed = reviseCard(l, item, item.question, '我的新答案');
  assert.equal(isObjective(changed), false);
  assert.equal(backLabel(changed), '我的卡背');
  assert.deepEqual(cardSources(l, changed), [ref]);
  l.cards[2] = changed;
  assert.equal(gapFor(l, n).action, '再回忆');
  assert.equal(gapFor(l, n).tested, true);
  const another = { ...item, id: uid() };
  l.cards.push(another);
  assert.equal(gapFor(l, n).best, another);
  another.archived = true;
  assert.equal(gapFor(l, n).objective, undefined);
  l.cards.forEach((x) => (x.archived = true));
  assert.equal(gapFor(l, n).action, '关联验证题');
});
