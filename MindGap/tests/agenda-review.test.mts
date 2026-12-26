import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blank,
  newLesson,
  parsePackage,
  type Activity,
  type Attempt,
  type Lesson,
} from '../studio/src/core/model.ts';
import { eventEnd, eventStart, overlaps, shift } from '../studio/src/core/time.ts';
import { readIcs } from '../studio/src/agenda/index.ts';
import { reviewCourses, reviewPlan, confirmedReviews, canPrepare } from '../studio/src/agenda/review.ts';
import { slotEnd, validateTime } from '../studio/src/agenda/slots.ts';

const day = '2027-03-08';
const now = new Date(day + 'T09:12:00');
const later = (delta: number) => shift(day, delta);
function event(id: string, indices: Partial<Activity> = {}): Activity {
  return {
    id,
    title: id,
    course: '数据库',
    kind: '课程',
    date: day,
    time: '09:00',
    end: '10:35',
    detail: '',
    location: '机房',
    ...indices,
  };
}
const exam = event('exam', { kind: '考试', date: later(5), time: '09:30', end: '11:00', title: '期中考试' });
const lecture = (id: string): Lesson => ({
  ...newLesson(
    '数据库',
    id,
    Array.from({ length: 8 }, (_, i) => ({ title: '第' + i + '节', text: '证据' + i })),
    'iris',
    day,
  ),
  id,
});
function addCard(l: Lesson, p: number, due = day) {
  const id = l.id + '-c' + p;
  l.cards.push({
    id,
    page: p,
    time: p * 60,
    question: '题目' + p,
    answer: '核对依据',
    created: day,
    due,
    step: 0,
    archived: false,
  });
  return id;
}
function answer(l: Lesson, page: number, flags: Partial<Attempt> = {}) {
  l.attempts.push({
    id: l.id + '-try' + l.attempts.length,
    page,
    card: l.id + '-c' + page,
    answerAt: +now + l.attempts.length,
    question: '题目' + page,
    day,
    correct: false,
    self: false,
    hint: false,
    error: '',
    prompt: '',
    answer: '',
    ...flags,
  });
}
function addQuestion(l: Lesson, page: number, solved = false) {
  l.notes.push({
    id: l.id + '-q' + page,
    type: 'question',
    text: '这里为什么不同？',
    time: 0,
    star: false,
    solved,
    pinnedPage: page,
    created: day,
    updated: +now,
  });
}
function fixture() {
  const first = lecture('first'),
    second = lecture('second');
  const w = { ...blank(), active: first.id, lessons: [first, second], events: [exam] };
  addCard(first, 0);
  answer(first, 0);
  addCard(first, 1);
  answer(first, 1, { correct: true, hint: true });
  addCard(first, 2, later(-3));
  addCard(first, 3);
  answer(first, 3);
  answer(first, 3, { correct: true });
  addQuestion(second, 4);
  addQuestion(second, 5, true);
  addCard(second, 6, later(9));
  addCard(second, 7);
  second.cards.at(-1)!.archived = true;
  return { first, second, w, ids: [first.id, second.id] };
}

test('只按明确关联或同名课程选择范围，不猜相近课程；不默认选示例课堂', () => {
  const { first, second, ids } = fixture();
  const extra = lecture('other');
  extra.course = '数据库原理';
  const demo = lecture('example');
  demo.sample = 'sql';
  const all = [first, second, extra, demo];
  assert.deepEqual(reviewCourses(exam, all).selected, ids);
  assert.deepEqual(reviewCourses({ ...exam, course: '数据库期末' }, all).selected, []);
  assert.deepEqual(reviewCourses({ ...exam, course: '别名', lesson: second.id }, all).selected, ids);
  assert.deepEqual(reviewCourses(exam, [demo]).selected, []);
  assert.deepEqual(reviewCourses({ ...exam, lesson: demo.id }, [demo]).selected, ['example']);
  assert.equal(canPrepare(exam, +now), true);
  assert.equal(canPrepare({ ...exam, kind: '实验' }, +now), true);
  assert.equal(canPrepare({ ...exam, kind: '课程' }, +now), false);
  assert.equal(canPrepare({ ...exam, completed: true }, +now), false);
  assert.equal(canPrepare({ ...exam, date: day, time: '09:00' }, +now), false);
});

test('手选示例课备考时只标明预置示例卡，个人卡不混标', () => {
  const l = lecture('demo');
  l.sample = 'sql';
  addCard(l, 0);
  addCard(l, 1);
  l.cards[0].sample = true;
  const { drafts } = reviewPlan({ lessons: [l], events: [exam] }, exam, [l.id], now);
  assert.match(drafts[0].reason, /示例卡/);
  assert.doesNotMatch(drafts[1].reason, /示例卡/);
});

test('按最后一次表现排序；错题、提示、疑问、到期、近期独立通过可解释，已归档和已解决的不混入', () => {
  const { first, w, ids } = fixture();
  // Physical order is not the chronology after receiving another device's data.
  first.attempts.reverse();
  const before = structuredClone(w);
  const result = reviewPlan(w, exam, ids, now);
  assert.deepEqual(w, before);
  assert.deepEqual(
    result.candidates.map((c) => c.page),
    [0, 1, 4, 2, 3],
  );
  assert.deepEqual(
    result.drafts.map((s) => s.page),
    [0, 1, 4, 2],
  );
  assert.match(result.candidates[0].reason, /未答对/);
  assert.match(result.candidates[1].reason, /提示/);
  assert.match(result.candidates[2].reason, /未解疑问/);
  assert.equal(result.candidates[2].card, undefined);
  assert.match(result.candidates[3].reason, /逾期 3 天/);
  assert.match(result.candidates[4].reason, /独立答对/);
  assert.doesNotMatch(result.candidates[4].reason, /未答对/);
  assert.equal(new Set(result.drafts.map((s) => s.date)).size, 4);
  assert.ok(reviewPlan(w, exam, [first.id], now).drafts.every((s) => s.lesson === first.id));
});

test('自评不是独立答对；一页只选一次，优先保留未过的卡；没有证据不凭页数编排', () => {
  const l = lecture('solo'),
    w = { lessons: [l], events: [exam] };
  assert.equal(reviewPlan(w, exam, [l.id], now).drafts.length, 0);
  const id = addCard(l, 0);
  answer(l, 0, { correct: true, self: true });
  assert.match(reviewPlan(w, exam, [l.id], now).drafts[0].reason, /自评/);
  addQuestion(l, 0);
  assert.equal(reviewPlan(w, exam, [l.id], now).drafts[0].card, undefined);
  l.cards.push({ ...l.cards[0], id: 'other', question: '同一页错题' });
  answer(l, 0, { card: 'other' });
  const plan = reviewPlan(w, exam, [l.id], now);
  assert.equal(plan.drafts.length, 1);
  assert.notEqual(plan.drafts[0].card, id);
  assert.match(plan.drafts[0].reason, /未答对.*疑问/);
});

test('跨日连堂、已展开重复课和夜间都被避开，只剩一个 10 分钟空档时不会强排其他页', () => {
  const { w, ids } = fixture();
  const target = { ...exam, date: later(2), time: '10:00' };
  const school = readIcs(
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:lab',
      'SUMMARY:上机课',
      'DTSTART:20270308T080000',
      'DTEND:20270308T094500',
      'RRULE:FREQ=DAILY;COUNT=3',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n'),
    now,
  );
  assert.equal(school.events.length, 3);
  w.events = [
    target,
    ...school.events,
    event('通宵实验', { time: '09:30', endDate: later(1), end: '21:20' }),
    event('嵌套', { time: '12:00', end: '13:00' }),
  ];
  const { drafts } = reviewPlan(w, target, ids, now);
  assert.deepEqual(
    drafts.map((s) => [s.date, s.time, slotEnd(s), s.minutes]),
    [[later(1), '21:20', '21:30', 10]],
  );
  w.events.push(event('最后十分钟', { date: later(1), time: '21:20', end: '21:30' }));
  assert.equal(reviewPlan(w, target, ids, now).drafts.length, 0);
});

test('同日分段、手动换时、最晚进场和临界首尾：无过去、无重叠、日期在本地正确', () => {
  const { w, ids } = fixture();
  const target = { ...exam, date: day, time: '15:00', end: '16:00' };
  const busy = event('中间课程', { time: '11:00', end: '13:45' });
  w.events = [target, busy];
  const plan = reviewPlan(w, target, ids, now);
  const events = confirmedReviews(w, target, ids, plan.drafts, now);
  assert.ok(events.length > 1);
  for (const e of events) {
    assert.equal(e.date, day);
    assert.ok(eventStart(e) >= +now);
    assert.ok(eventEnd(e) <= eventStart(target) - 15 * 60000);
    assert.ok(![...events, busy].some((other) => overlaps(e, other)));
  }
  const check = (time: string, minutes = 15) =>
    validateTime({ date: day, time, minutes }, target, w.events, [], now);
  assert.equal(check('10:45'), undefined);
  assert.match(check('10:46')!, /中间课程/);
  assert.equal(check('13:45'), undefined);
  assert.equal(check('14:30'), undefined);
  assert.match(check('14:31')!, /15 分钟/);
  assert.match(check('08:00')!, /过去/);
  assert.match(check('10:00', 30)!, /时长/);
  assert.match(check('')!, /日期和时间/);
});

test('确认时再次检查：只写勾选项，保留原页与卡片；重复确认和已有复习不会重复占位', () => {
  const { w, ids } = fixture();
  const { drafts } = reviewPlan(w, exam, ids, now);
  const picked = [{ ...drafts[0], date: later(2), time: '12:00', minutes: 25 }, drafts[2]];
  const items = confirmedReviews(w, exam, ids, picked, now);
  assert.equal(items.length, 2);
  assert.equal(w.events.length, 1);
  const review = items.find((e) => e.card)!;
  assert.equal(review.page, 0);
  assert.equal(review.card, drafts[0].card);
  assert.equal(review.lesson, drafts[0].lesson);
  assert.equal(review.end, '12:25');
  assert.match(review.detail, /期中考试.*\n.*P1\n.*未答对/);
  w.events.push(...items);
  parsePackage(w);
  assert.throws(() => confirmedReviews(w, exam, ids, picked, now), /重新核对/);
  review.completed = true;
  w.events.push(
    event('原有约课', { kind: '复习', lesson: drafts[1].lesson, card: drafts[1].card, date: later(3) }),
  );
  const next = reviewPlan(w, exam, ids, now);
  assert.equal(next.existing.length, 3);
  assert.deepEqual(
    next.candidates.map((c) => c.page),
    [2, 3],
  );
});

test('预览期间的日程变动、练习变化、取消和时间冲突不会造成半份安排', () => {
  const { w, ids, first } = fixture();
  const { drafts } = reviewPlan(w, exam, ids, now);
  assert.throws(() => confirmedReviews(w, exam, ids, [], now), /选择/);
  const clash = { ...drafts[1], date: drafts[0].date, time: drafts[0].time };
  assert.throws(() => confirmedReviews(w, exam, ids, [drafts[0], clash], now), /另一段/);
  w.events.push(event('临时会议', { date: drafts[1].date, time: drafts[1].time, end: slotEnd(drafts[1]) }));
  assert.throws(() => confirmedReviews(w, exam, ids, drafts, now), /临时会议/);
  answer(first, 0, { correct: true });
  assert.throws(() => confirmedReviews(w, exam, ids, drafts, now), /重新核对/);
  w.events = [{ ...exam, time: '10:00' }];
  assert.throws(() => confirmedReviews(w, exam, ids, drafts, now), /时间有变化/);
  assert.equal(w.events.length, 1);
});
