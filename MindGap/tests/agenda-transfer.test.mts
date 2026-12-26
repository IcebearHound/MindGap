import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { newLesson, type Activity } from '../studio/src/core/model.ts';
import { newActivities, toTimeScheduler } from '../studio/src/agenda/transfer.ts';

const window: {
  MGSchedule?: { parse: (text: string) => Activity[]; exportEvents: (events: Activity[]) => string };
} = {};
runInNewContext(readFileSync(new URL('../schedule.js', import.meta.url), 'utf8'), { window });
const adapter = window.MGSchedule!;
const first: Activity = {
  id: 'hw',
  title: '复习题作业',
  course: '概率论',
  kind: '作业',
  time: '23:40',
  date: '2030-09-11',
  end: '00:20',
  endDate: '2030-09-12',
  detail: '交纸质版',
  completed: true,
  location: '教务处',
};
const other: Activity = { ...first, id: 'other', title: '复习室预约', kind: '其他', completed: false };

test('实际 .events 编解码器往返：作业不会变为其他，其他不会因标题含“复习”而被改类', () => {
  const items = [first, other];
  const source = adapter.exportEvents(toTimeScheduler(items));
  const records = JSON.parse(source);
  assert.equal(records.events[0].typeId, 'type-homework');
  assert.equal(records.events[0].properties.taskKind, '作业');
  assert.equal(records.events[1].properties.mindGapKind, '其他');
  const parsed = adapter.parse(source);
  const converted = newActivities(parsed, [], []);
  assert.deepEqual(
    converted.map((e) => e.kind),
    ['作业', '其他'],
  );
  assert.deepEqual(
    converted.map((e) => e.externalId),
    ['hw', 'other'],
  );
  assert.equal(converted[0].completed, true);
  assert.equal(converted[0].endDate, first.endDate);
  assert.equal(converted[0].location, first.location);
  assert.equal(converted[0].detail, first.detail);
  assert.equal(newActivities(parsed, items, []).length, 0);
  assert.equal(newActivities(parsed, converted, []).length, 0);
  const second = JSON.parse(adapter.exportEvents(toTimeScheduler(converted)));
  assert.deepEqual(
    second.events.map((e: { id: string }) => e.id),
    ['hw', 'other'],
  );
});

test('备份中改名的作业类别、可跳过条目与同课程多讲关联', () => {
  const base = {
    startTime: '2030-09-12T10:00:00',
    endTime: '2030-09-12T11:00:00',
    chainId: 'b',
    name: '第 2 周',
    typeId: 'essay',
  };
  const backup = {
    version: 1,
    eventTypes: [{ id: 'essay', category: 'homework' }],
    groups: [],
    eventChains: [{ id: 'b', name: first.course }],
    events: [
      { ...base, id: '作业/非本地ID' },
      { ...base, id: 'skip', properties: { taskSkipOverride: 'skip' } },
    ],
  };
  const raw = adapter.parse(JSON.stringify(backup));
  const l = newLesson(first.course, '第一讲', [], 'iris', first.date);
  const one = newActivities(raw, [], [l]);
  assert.equal(one.length, 1);
  assert.equal(one[0].kind, '作业');
  assert.equal(one[0].lesson, l.id);
  assert.equal(newActivities(raw, [], [l, { ...l, id: 'more' }])[0].lesson, undefined);
  assert.equal(toTimeScheduler(one)[0].id, '作业/非本地ID');
});

test('副本和 iCalendar 使用可互换的本地 ID，不把来源元数据传给 TimeScheduler；非法分钟区间不能写入', () => {
  const items = [
    { ...first, id: 'a', externalId: '旧备份' },
    { ...first, id: 'b', externalId: '旧备份' },
    { ...first, id: 'c', externalId: 'ics:' + 'x'.repeat(210) },
    { ...other, id: 'd', externalId: 'prep:exam:l:3' },
  ];
  assert.deepEqual(
    toTimeScheduler(items).map((x) => x.id),
    ['旧备份', 'b', 'c', 'd'],
  );
  assert.doesNotThrow(() => adapter.exportEvents(toTimeScheduler(items)));
  assert.throws(() => newActivities([{ ...first, endDate: first.date, end: first.time }], [], []), /按分钟/);
});
