import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Activity } from '../studio/src/core/model.ts';
import { eventEnd, eventStart, shift } from '../studio/src/core/time.ts';
import {
  timetable,
  dayTimes,
  minuteLabel,
  openingDraft,
  nearestOpening,
} from '../studio/src/agenda/timetable.ts';

const first = '2026-12-28';
const day = (n: number) => shift(first, n);
function item(id: string, time: string, end: string, fields: Partial<Activity> = {}): Activity {
  return {
    id,
    title: id,
    time,
    end,
    date: first,
    kind: '课程',
    location: '一教 A203',
    course: id,
    detail: '',
    ...fields,
  };
}

test('周一到周日按当地日期跨年；跨日、跨周、恰在零点结束不会多占一天', () => {
  const source = [
    item('跨到本周', '20:10', '09:00', { date: day(-1), endDate: first }),
    item('跨两晚', '21:00', '10:30', { date: day(1), endDate: day(3) }),
    item('全天', '00:00', '00:00', { date: day(4), endDate: day(5) }),
    item('跨到下周', '22:00', '08:00', { date: day(6), endDate: day(7) }),
  ];
  const before = structuredClone(source);
  const days = timetable('2027-01-03', source);
  assert.deepEqual(source, before);
  assert.equal(days[0].date, first);
  assert.equal(days.at(-1)!.date, '2027-01-03');
  assert.deepEqual(dayTimes(source[1], day(1)), ['21:00', '24:00']);
  assert.deepEqual(dayTimes(source[1], day(2)), ['全天', '']);
  assert.deepEqual(dayTimes(source[1], day(3)), ['00:00', '10:30']);
  assert.deepEqual(
    days.map((d) => d.blocks.map((b) => [b.start, b.end])),
    [[[0, 540]], [[1260, 1440]], [], [[0, 630]], [], [], [[1320, 1440]]],
  );
  assert.deepEqual(
    days.map((d) => d.allDay.length),
    [0, 0, 1, 0, 1, 0, 0],
  );
  assert.equal(days[2].free.length, 0);
  assert.equal(days[4].free.length, 0);
  assert.equal(days[5].free.length, 48);
  assert.equal(days[6].blocks[0].event.id, '跨到下周');
  assert.equal(timetable(day(7), source)[0].blocks[0].event.id, '跨到下周');
});

test('嵌套与连锁冲突都可从各自独立栏进入；同一时刻结束与开始不冲突', () => {
  const source = [
    item('大课', '08:00', '11:00'),
    item('晨读', '08:10', '08:45'),
    item('复习', '08:25', '09:00', { kind: '复习' }),
    item('答辩', '10:00', '11:40', { kind: '实验' }),
    item('英语', '11:40', '12:20'),
    item('已完成', '11:40', '12:00', { completed: true }),
    item('独立一课', '14:00', '14:55'),
  ];
  const d = timetable(first, source.reverse())[0];
  assert.equal(d.lanes, 3);
  assert.equal(d.conflicts, 4);
  assert.deepEqual(
    d.blocks.filter((b) => b.conflict).map((b) => b.event.id),
    ['大课', '晨读', '复习', '答辩'],
  );
  assert.equal(d.blocks.at(-1)!.lanes, 1);
  for (const b of d.blocks) {
    assert.ok(b.lane >= 0 && b.lane < b.lanes);
    for (const n of d.blocks) {
      if (n !== b && n.top < b.bottom && n.bottom > b.top) assert.notEqual(n.lane, b.lane);
    }
  }
});

test('短复习保持可点，放大点击范围不会制造冲突，临近午夜不溢出', () => {
  const { blocks, conflicts } = timetable(first, [
    item('第一项', '09:00', '09:10'),
    item('第二项', '09:10', '09:20'),
    item('第三项', '09:20', '09:30'),
    item('临近午夜', '23:58', '00:00', { endDate: day(1) }),
  ])[0];
  assert.equal(conflicts, 0);
  assert.deepEqual(
    blocks.map((b) => b.lane),
    [0, 1, 2, 0],
  );
  assert.ok(blocks.every((b) => b.bottom - b.top >= 30 && b.top >= 0 && b.bottom <= 1440));
  assert.deepEqual(
    blocks.map((b) => minuteLabel(b.start)),
    ['09:00', '09:10', '09:20', '23:58'],
  );
});

test('空档按半小时预填，碰到课程缩短，午夜正确跨日，既有课不会被覆盖', () => {
  const source = [
    item('第一节', '08:00', '09:40'),
    item('第二节', '10:00', '11:40'),
    item('小组课', '10:15', '11:20'),
  ];
  const { free } = timetable(first, source)[0];
  assert.deepEqual(openingDraft(first, nearestOpening(free, 580)!), {
    date: first,
    time: '09:40',
    end: '10:00',
  });
  assert.deepEqual(openingDraft(first, nearestOpening(free, 691)!), {
    date: first,
    time: '11:40',
    end: '12:40',
  });
  assert.deepEqual(openingDraft(first, free.at(-1)!), {
    date: first,
    time: '23:30',
    end: '00:00',
    endDate: day(1),
  });
  assert.equal(nearestOpening([], 480), undefined);
  for (const slot of free) {
    const draft = item('草稿', '00:00', '00:00', openingDraft(first, slot));
    assert.ok(eventStart(draft) < eventEnd(draft));
    assert.ok(source.every((e) => eventStart(draft) >= eventEnd(e) || eventEnd(draft) <= eventStart(e)));
  }
});

test('全天安排独立展示；标记完成后可添加日程，冲突数只计算未完成的事项', () => {
  const full = item('休息日', '00:00', '00:00', { endDate: day(1) });
  const exam = item('期末考试', '10:00', '11:00', { kind: '考试' });
  const [d] = timetable(first, [exam, full]);
  assert.equal(d.allDay.length, 1);
  assert.equal(d.blocks.length, 1);
  assert.equal(d.conflicts, 2);
  assert.equal(d.free.length, 0);
  const [after] = timetable(first, [exam, { ...full, completed: true }]);
  assert.equal(after.conflicts, 0);
  assert.ok(after.free.length > 0);
});
