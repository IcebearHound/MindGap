import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readIcs } from '../studio/src/agenda/index.ts';
import { parsePackage, blank, type Activity } from '../studio/src/core/model.ts';
import { eventStart, eventEnd } from '../studio/src/core/time.ts';

const base = new Date(2027, 2, 1, 12);
const event = (...fields: string[]) => ['BEGIN:VEVENT', ...fields, 'END:VEVENT'].join('\r\n');
const calendar = (...items: string[]) =>
  ['\ufeffBEGIN:VCALENDAR', 'VERSION:2.0', ...items, 'END:VCALENDAR'].join('\r\n');
const parse = (...items: string[]) => readIcs(calendar(...items), base);
const cls = (...fields: string[]) =>
  event(
    'SUMMARY:数据库实验',
    'UID:db@campus.example',
    'DTSTART:20270301T140000',
    'DTEND:20270301T153000',
    ...fields,
  );
const keys = (entries: Activity[]) => entries.map((e) => e.externalId);
const iso = (e: Activity) => new Date(eventStart(e)).toISOString().slice(0, 16);

test('周课：折行、反斜杠转义、跨行描述及嵌套提醒', () => {
  const text = calendar(
    event(
      'UID:CS101',
      'SUMMARY;LANGUAGE=zh-CN:计算机组',
      ' 成原理',
      'DTSTART:20270301T090000',
      'DTEND:20270301T104000',
      'LOCATION:明德楼\\, A203',
      'DESCRIPTION:带教材\\n附录\\;第一部分\\\\资料',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6',
      'BEGIN:VALARM',
      'DESCRIPTION:不要把闹钟内容当正文',
      'END:VALARM',
    ),
  );
  const first = readIcs(text, base);
  const second = readIcs(text, base);
  assert.deepEqual(
    first.events.map((e) => e.date),
    ['2027-03-01', '2027-03-03', '2027-03-08', '2027-03-10', '2027-03-15', '2027-03-17'],
  );
  const [e] = first.events;
  assert.equal(e.title, '计算机组成原理');
  assert.equal(e.location, '明德楼, A203');
  assert.equal(e.detail, '带教材\n附录;第一部分\\资料');
  assert.equal(e.time, '09:00');
  assert.equal(e.end, '10:40');
  assert.equal(e.kind, '课程');
  assert.ok(e.series && first.events.every((item) => item.series === e.series));
  assert.equal(new Set(keys(first.events)).size, 6);
  assert.deepEqual(keys(first.events), keys(second.events));
  assert.notEqual(first.events[0].id, second.events[0].id);
  assert.equal(parsePackage({ ...blank(), events: first.events }).events.length, 6);
  assert.match(first.warnings.join(''), /闹钟/);
});

test('隔周、多日、WKST；先计 COUNT，再增补、去重和排除', () => {
  const { events } = parse(
    cls(
      'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU;WKST=SU;COUNT=5',
      'EXDATE:20270314T140000,20270329T140000',
      'RDATE:20270307T140000,20270314T140000,20270301T140000',
    ),
  );
  assert.deepEqual(
    events.map((e) => e.date),
    ['2027-03-01', '2027-03-07', '2027-03-15', '2027-03-28'],
  );
  assert.equal(events[0].kind, '实验');
  assert.equal(events[0].course, '数据库');
});

test('本地时间换算：上海、UTC 与 Windows 别名，按原时区展开每周课', () => {
  for (const zone of ['Asia/Shanghai', '"China Standard Time"']) {
    const { events } = parse(
      event(
        'UID:sh',
        'SUMMARY:数据库期末考试',
        'DTSTART;TZID=' + zone + ':20270301T080000',
        'DTEND;TZID=' + zone + ':20270301T094000',
        'RRULE:FREQ=WEEKLY;UNTIL=20270315T000000Z',
      ),
    );
    assert.deepEqual(events.map(iso), ['2027-03-01T00:00', '2027-03-08T00:00', '2027-03-15T00:00']);
    assert.equal(events[0].kind, '考试');
    assert.equal(events[0].course, '数据库');
    assert.equal(eventEnd(events[0]) - eventStart(events[0]), 100 * 60000);
  }
  const utc = parse(event('UID:utc', 'SUMMARY:Lecture', 'DTSTART:20270301T160000Z', 'DURATION:PT90M'));
  assert.equal(iso(utc.events[0]), '2027-03-01T16:00');
});

test('夏令时切换后上课钟点仍以授课地为准', () => {
  const { events } = parse(
    event(
      'UID:ny',
      'SUMMARY:Machine Learning',
      'DTSTART;TZID=America/New_York:20270308T090000',
      'DURATION:PT1H30M',
      'RRULE:FREQ=WEEKLY;COUNT=3',
    ),
  );
  assert.deepEqual(events.map(iso), ['2027-03-08T14:00', '2027-03-15T13:00', '2027-03-22T13:00']);
  assert.equal(eventEnd(events[2]) - eventStart(events[2]), 5400000);
});

test('夏令时跳变形成的不存在钟点不入表', () => {
  const preview = parse(
    event('UID:gap', 'SUMMARY:Invalid', 'DTSTART;TZID=America/New_York:20270314T023000', 'DURATION:PT1H'),
  );
  assert.equal(preview.events.length, 0);
  assert.match(preview.warnings.join(''), /不存在/);
});

test('单次调课、取消、稳定的原定时段外部标识', () => {
  const master = cls('RRULE:FREQ=WEEKLY;COUNT=3', 'LOCATION:原教室');
  const before = parse(master).events;
  const { events, warnings } = parse(
    event(
      'UID:db@campus.example',
      'RECURRENCE-ID:20270308T140000',
      'DTSTART:20270309T151000',
      'LOCATION:新教室',
    ),
    event('UID:db@campus.example', 'RECURRENCE-ID:20270315T140000', 'STATUS:CANCELLED'),
    master,
  );
  assert.deepEqual(
    events.map((e) => e.date),
    ['2027-03-01', '2027-03-09'],
  );
  assert.equal(events[1].externalId, before[1].externalId);
  assert.equal(events[1].title, '数据库实验');
  assert.equal(events[1].location, '新教室');
  assert.equal(events[1].end, '16:40');
  assert.match(warnings.join(''), /取消/);
  assert.match(warnings.join(''), /调课/);
});

test('相同 UID：完全重复只留一份，有修订号时取最新版，冲突时不猜', () => {
  const same = parse(cls(), cls());
  assert.equal(same.events.length, 1);
  assert.match(same.warnings.join(''), /重复/);
  const updated = parse(cls('SEQUENCE:1', 'LOCATION:旧楼'), cls('SEQUENCE:2', 'LOCATION:新楼'));
  assert.equal(updated.events[0].location, '新楼');
  assert.equal(updated.events[0].externalId, same.events[0].externalId);
  const conflict = parse(cls('LOCATION:旧楼'), cls('LOCATION:新楼'));
  assert.equal(conflict.events.length, 0);
  assert.match(conflict.warnings.join(''), /互相矛盾/);
  assert.equal(parse(cls('STATUS:CANCELLED')).events.length, 0);
});

test('UTC 截止、按日复习、无期限课程和日期型截止日', () => {
  assert.equal(parse(cls('RRULE:FREQ=WEEKLY;UNTIL=20270315')).events.length, 3);
  assert.equal(parse(cls('RRULE:FREQ=WEEKLY;UNTIL=20270315T235959')).events.length, 3);
  assert.equal(parse(cls('RRULE:FREQ=DAILY;BYDAY=MO,WE;COUNT=4')).events.at(-1)?.date, '2027-03-10');
  const open = parse(cls('RRULE:FREQ=WEEKLY;BYDAY=MO'));
  assert.equal(open.events.length, 26);
  assert.match(open.warnings.join(''), /26 周/);
  const existing = parse(
    event('UID:older', 'SUMMARY:系列', 'DTSTART:20170102T120000', 'DURATION:PT1H', 'RRULE:FREQ=WEEKLY'),
  );
  assert.equal(existing.events[0].date, '2027-03-01');
  assert.equal(existing.events.length, 26);
});

test('跨午夜和全天事项保留独立的结束日期', () => {
  const { events } = parse(
    event('UID:all', 'SUMMARY:假期', 'DTSTART;VALUE=DATE:20270303', 'DTEND;VALUE=DATE:20270306'),
    event('UID:full', 'SUMMARY:开放日', 'DTSTART;VALUE=DATE:20270312'),
    event('UID:overnight', 'SUMMARY:答辩', 'DTSTART:20270301T233000', 'DURATION:PT90M'),
  );
  assert.deepEqual(
    events.map((e) => [e.date, e.time, e.endDate, e.end]),
    [
      ['2027-03-01', '23:30', '2027-03-02', '01:00'],
      ['2027-03-03', '00:00', '2027-03-06', '00:00'],
      ['2027-03-12', '00:00', '2027-03-13', '00:00'],
    ],
  );
  parsePackage({ ...blank(), events });
});

test('同一文件时间重叠提醒，不将首尾相接判断为冲突', () => {
  const another = (time: string) =>
    event('UID:exam', 'SUMMARY:编译原理', 'DTSTART:20270301T' + time, 'DURATION:PT1H');
  assert.doesNotMatch(parse(cls(), another('153000')).warnings.join(''), /冲突/);
  assert.match(parse(cls(), another('152900')).warnings.join(''), /冲突/);
});

test('拒绝损坏的规则、未知时区、非法日期和隐式凑时长，不影响同文件健康日程', () => {
  for (const [bad, word] of [
    [cls('RRULE:FREQ=MONTHLY;COUNT=6'), '按周'],
    [cls('RRULE:FREQ=WEEKLY;COUNT=999999999'), 'COUNT'],
    [cls('RRULE:FREQ=WEEKLY;BYDAY=TU'), 'BYDAY'],
    [cls('RRULE:FREQ=WEEKLY;BYSETPOS=1'), 'BYSETPOS'],
    [cls('RRULE:FREQ=WEEKLY', 'RRULE:FREQ=DAILY'), 'RRULE'],
    [cls('EXRULE:FREQ=DAILY'), 'EXRULE'],
    [event('UID:q', 'SUMMARY:Bad', 'DTSTART;TZID=Campus/Unknown:20270308T090000', 'DURATION:PT1H'), '时区'],
    [event('UID:bad', 'SUMMARY:坏日期', 'DTSTART:20270229T080000', 'DURATION:PT90M'), '日期'],
    [event('UID:short', 'SUMMARY:缺少时长', 'DTSTART:20270309T080000'), '结束时间'],
    [event('UID:reverse', 'SUMMARY:反向', 'DTSTART:20270309T080000', 'DTEND:20270309T060000'), '时长'],
    [event('UID:seconds', 'SUMMARY:非整分', 'DTSTART:20270309T080030', 'DURATION:PT90M'), '整分钟'],
  ]) {
    const preview = parse(event('UID:ok', 'SUMMARY:好课', 'DTSTART:20270502T120000', 'DURATION:PT30M'), bad);
    assert.deepEqual(
      preview.events.map((e) => e.title),
      ['好课'],
    );
    assert.ok(preview.warnings.join('').includes(word), word);
  }
});

test('没有 UID 时仍稳定去重，提示局限', () => {
  const item = event('SUMMARY:人工智能', 'DTSTART:20270301T100000', 'DURATION:PT2H');
  assert.deepEqual(keys(parse(item).events), keys(parse(item).events));
  assert.match(parse(item).warnings.join(''), /没有 UID/);
});

test('损坏、取消通知与容量超限日历不产生候选日程', () => {
  for (const file of [
    'not an ics',
    calendar('METHOD:CANCEL', cls()),
    calendar(cls()).slice(0, -14),
    '中'.repeat(1800000),
  ]) {
    const p = readIcs(file, base);
    assert.equal(p.events.length, 0);
    assert.ok(p.warnings.length > 0);
  }
});
