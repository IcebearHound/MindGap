import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blank, newLesson, parsePackage, type Activity } from '../studio/src/core/model.ts';
import { extractNotice } from '../studio/src/agenda/notice.ts';
import { confirmedTerm, termDates, termHint, termPreview, type Term } from '../studio/src/agenda/term.ts';
import { newActivities, toTimeScheduler } from '../studio/src/agenda/transfer.ts';

const term: Term = {
  monday: '2027-03-01',
  first: 2,
  last: 16,
  weekday: 2,
  cycle: '双周',
  time: '10:00',
  end: '11:40',
};
const draft: Activity = {
  id: 'draft',
  title: '计算机网络',
  kind: '课程',
  course: '计算机网络',
  location: '明德楼 A203',
  detail: '带教材',
  date: '',
  time: '',
  end: '',
};

test('单条通知只提建议周次和星期，不能按节次猜钟点或按周次猜日期', () => {
  const raw = '课程：计算机网络\n第２–１６周（双周） 周二第3、4节\n地点：明德楼 A203';
  const { draft: parsed } = extractNotice(raw);
  assert.equal(parsed.title, draft.title);
  assert.equal(parsed.date, undefined);
  assert.equal(parsed.time, undefined);
  assert.equal(parsed.end, undefined);
  assert.deepEqual(termHint(raw), { first: 2, last: 16, weekday: 2, cycle: '双周' });
  assert.deepEqual(termHint('第 1 周至第 9 周（单） 星期天'), {
    first: 1,
    last: 9,
    weekday: 7,
    cycle: '单周',
  });
  assert.deepEqual(termHint('周四 1~8 周'), { first: 1, last: 8, weekday: 4, cycle: '每周' });
  for (const text of [
    '3-16 周二',
    '第1-16周',
    '第17-2周 周三',
    '第1-53周 周三',
    '第1-8周 周一、周四',
    '第1-8周 周一、四',
    '第1-8周、10-15周 周一',
    '第1-8周、第10周 周一',
    '第1-8周 周一 停课',
    '第1-8周 隔周 周日',
  ])
    assert.equal(termHint(text), undefined, text);
});

test('周次按校历绝对奇偶筛选，包含首尾周并能跨年、跨闰日', () => {
  const even = termDates(term);
  assert.equal(even.length, 8);
  assert.deepEqual(even[0], { week: 2, date: '2027-03-09' });
  assert.deepEqual(even.at(-1), { week: 16, date: '2027-06-15' });
  assert.deepEqual(termDates({ ...term, cycle: '单周', last: 6 }), [
    { week: 3, date: '2027-03-16' },
    { week: 5, date: '2027-03-30' },
  ]);
  const weekly: Term = { ...term, cycle: '每周', monday: '2023-12-25', first: 1, last: 2, weekday: 7 };
  assert.deepEqual(termDates(weekly), [
    { week: 1, date: '2023-12-31' },
    { week: 2, date: '2024-01-07' },
  ]);
  assert.equal(termDates({ ...weekly, monday: '2024-02-19', weekday: 4 })[1].date, '2024-02-29');
});

test('无效校历、周次、没有对应单双周和不合法钟点不能进入预览', () => {
  for (const monday of ['', '2027-03-02', '2027-02-29'])
    assert.throws(() => termDates({ ...term, monday }), /周一/);
  for (const input of [{ first: 0 }, { last: 53 }, { first: 18 }, { last: 5.5 }, { weekday: 8 }])
    assert.throws(() => termDates({ ...term, ...input }), /周次/);
  assert.throws(() => termDates({ ...term, first: 3, last: 3 }), /没有双周/);
  for (const end of ['', '10:00', '00:30', '11:61', '24:00'])
    assert.throws(() => termDates({ ...term, end }), /下课/);
});

test('跨日冲突、相接不冲突，完成后不占时间但仍防重复', () => {
  const row = { ...draft, date: '2027-03-09', time: term.time, end: term.end };
  const check = (change: Partial<Activity>) => termPreview(term, draft, [{ ...row, ...change }])[0].reason;
  assert.equal(check({ title: ' 计算机网络 ', completed: true }), '已安排');
  assert.equal(check({ title: '英语口试', completed: true }), '');
  assert.equal(check({ time: '09:00', end: '10:00' }), '');
  assert.equal(check({ time: '11:40', end: '12:00' }), '');
  assert.equal(
    check({
      title: '实验',
      date: '2027-03-08',
      time: '23:30',
      endDate: row.date,
      end: '10:01',
    }),
    '冲突 · 实验',
  );
});

test('只保存核对过的日期；批次是可随学习包传递、可导出的常规日程', () => {
  const w = blank();
  const lesson = newLesson(draft.course, '第一讲', [], 'iris', '2027-03-09');
  w.lessons.push(lesson);
  const selected = ['2027-04-06', '2027-03-09'];
  const item = { ...draft, lesson: lesson.id };
  const batch = confirmedTerm(term, item, selected, w);
  assert.equal(w.events.length, 0);
  assert.deepEqual(
    batch.map((e) => e.date),
    [...selected].sort(),
  );
  assert.equal(new Set(batch.map((e) => e.id)).size, 2);
  assert.ok(batch[0].series && batch[0].series === batch[1].series);
  for (const e of batch) {
    assert.equal(e.lesson, lesson.id);
    assert.equal(e.time, term.time);
    assert.equal(e.end, term.end);
    assert.equal(e.location, draft.location);
    assert.equal(e.detail, draft.detail);
  }
  w.events.push(...batch);
  const saved = parsePackage(JSON.parse(JSON.stringify(w)));
  assert.equal(saved.events.length, 2);
  assert.equal(newActivities(toTimeScheduler(batch), saved.events, saved.lessons).length, 0);
  assert.throws(() => confirmedTerm(term, item, selected, w), /重新核对/);
  assert.equal(w.events.length, 2);
  const [extra] = confirmedTerm(term, item, ['2027-03-23'], w);
  assert.equal(extra.series, undefined);
});

test('提交时重新查冲突；选择过期、重复、为空或课堂被删时整批不写入', () => {
  const w = blank();
  const selected = termPreview(term, draft, w.events).map((r) => r.date);
  const occupied = { ...draft, title: '英语口试', date: selected[1], time: '10:45', end: '11:45' };
  w.events.push(occupied);
  assert.throws(() => confirmedTerm(term, draft, selected, w), /重新核对/);
  assert.throws(() => confirmedTerm(term, draft, [selected[0], selected[0]], w), /重新核对/);
  assert.throws(() => confirmedTerm(term, draft, ['2027-03-30'], w), /重新核对/);
  assert.throws(() => confirmedTerm(term, draft, [], w), /至少/);
  assert.throws(() => confirmedTerm(term, { ...draft, lesson: 'removed' }, selected, w), /关联课堂/);
  assert.deepEqual(w.events, [occupied]);
});
