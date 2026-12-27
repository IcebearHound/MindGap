import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blank, newLesson, type Activity } from '../studio/src/core/model.ts';
import { dataset, priority, requestFor, rangeFor } from '../studio/src/brief/plan.ts';
import { assess, challenge, fromSource } from '../studio/src/core/practice.ts';

const date = '2027-01-03';
const now = +new Date(date + 'T12:00');
const task: Activity = {
  id: 'h',
  kind: '作业',
  course: '函数',
  title: '实验报告',
  location: '',
  date,
  time: '15:00',
  end: '16:30',
  detail: '',
};
function setup() {
  const w = blank();
  const l = newLesson('高等数学', '导数', [{ title: '割线', text: '割线和切线' }], 'iris', date);
  w.lessons = [l];
  w.active = l.id;
  return { l, w };
}

test('一条请求可以组合模块；跨年、跨周和追问保留课程，不重复创建日程', () => {
  const { w, l } = setup();
  const r = requestFor('明天的高等数学日程和作业', w.lessons);
  assert.deepEqual(r.panels, ['agenda', 'homework']);
  const next = requestFor('那后天呢？', w.lessons, r);
  assert.deepEqual(next.panels, r.panels);
  assert.equal(next.period, '后天');
  assert.equal(next.course, l.course);
  assert.equal(next.create, false);
  const planned = requestFor('明天有几节课', w.lessons);
  assert.deepEqual(planned.panels, ['agenda']);
  assert.equal(requestFor('那作业呢', w.lessons, planned).period, '明天');
  const tasks = requestFor('明天待交作业', w.lessons);
  assert.ok(requestFor('后天呢', w.lessons, tasks).pendingOnly);
  assert.deepEqual(rangeFor(date, '本周'), ['2026-12-28', '2027-01-03']);
  assert.deepEqual(rangeFor(date, '下周'), ['2027-01-04', '2027-01-10']);
  assert.deepEqual(requestFor('给我出一道高数题', w.lessons).panels, ['quiz']);
  assert.deepEqual(requestFor('这道作业题怎么解', w.lessons).panels, []);
  assert.deepEqual(requestFor('复习和掌握情况', w.lessons).panels, ['review', 'mastery']);
});
test('跨日任务按截止时间筛选，优先将到期的个人任务，不把过去时段当完成', () => {
  const { w } = setup();
  const overnight = { ...task, id: 'overnight', end: '01:00', endDate: '2027-01-04' };
  w.events = [
    { ...task, id: 'old', date: '2027-01-01' },
    overnight,
    { ...task, id: 'sample', sample: true, end: '15:30' },
    task,
    { ...task, id: 'done', completed: true },
  ];
  const d = dataset(w, now);
  assert.equal(priority(d, now).event?.id, task.id);
  assert.equal(d.pending.length, 4);
  assert.deepEqual(
    dataset(w, now, requestFor('明天作业', w.lessons)).homework.map((x) => x.id),
    ['overnight'],
  );
  assert.equal(dataset(w, now, requestFor('今天待交作业', w.lessons)).homework.length, 2);
  assert.equal(w.events[0].completed, undefined);
});
test('掌握情况只取近七天独立客观练习，使用提示、自评和原题重复均可核对', () => {
  const { l, w } = setup();
  const c = { ...fromSource(0, 0, '求导', '切线'), topic: 'slope', due: date };
  l.cards.push(c);
  const t = challenge(l, c);
  assert.ok(t.options);
  for (const [day, hint] of [
    ['2026-12-27', false],
    ['2027-01-01', false],
    [date, true],
  ] as const) {
    const a = assess(c, t, '', true, hint, day).attempt;
    a.answerAt = +new Date(day + 'T09:00');
    l.attempts.push(a);
  }
  l.attempts.push(assess(c, { ...t, options: undefined }, '', true, false, date).attempt);
  const d = dataset(w, now);
  assert.equal(d.answers.length, 3);
  assert.equal(d.assisted, 1);
  assert.equal(d.objective.length, 2);
  assert.equal(d.independent.length, 1);
  assert.equal(d.independent[0].form, 'repeat');
  assert.equal(priority(d, now).card?.id, c.id);
});
test('没有个人课堂或记录时，不构造掌握度、练习、任务或虚假课件', () => {
  const d = dataset(blank(), now);
  assert.equal(d.selected, undefined);
  assert.equal(d.answers.length + d.weak.length + d.pending.length + d.due.length, 0);
  assert.ok(!priority(d, now).lesson);
});
