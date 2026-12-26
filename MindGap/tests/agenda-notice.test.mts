import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractNotice } from '../studio/src/agenda/index.ts';

const saturday = new Date(2026, 11, 26, 16, 50);
const parse = (text: string) => extractNotice(text, saturday);

test('单一时间不推算结束钟点，周一起算，保留通知原文', () => {
  const text = '下周二下午三点在明德楼 A203 做数据库实验';
  const { draft, warnings, evidence } = parse(text);
  assert.deepEqual(draft, {
    date: '2026-12-29',
    time: '15:00',
    kind: '实验',
    location: '明德楼 A203',
    title: '数据库实验',
    course: '数据库',
    detail: text,
  });
  assert.match(warnings.join(''), /结束时间/);
  assert.ok(evidence.some((item) => item.includes('下午三点')));
  assert.ok(!('id' in draft));
});

test('中文日期、刻钟、半点、时段继承及地点', () => {
  const { draft, warnings } = parse('二〇二七年三月九日下午两点半至四点一刻在信息楼 B205 上操作系统课');
  assert.equal(draft.date, '2027-03-09');
  assert.equal(draft.time, '14:30');
  assert.equal(draft.end, '16:15');
  assert.equal(draft.course, '操作系统');
  assert.equal(draft.location, '信息楼 B205');
  assert.deepEqual(warnings, []);
});

test('教师通知的省略句与完整句得到同一结果', () => {
  const { draft } = parse('请同学们于下周二下午三点在明德楼 A203 做数据库实验，请带电脑');
  assert.equal(draft.title, '数据库实验');
  assert.equal(draft.location, '明德楼 A203');
  assert.equal(draft.time, '15:00');
  assert.equal(draft.kind, '实验');
});

test('OCR 全角符号、跨行、时分空格和节次共存', () => {
  const { draft } = parse(
    '课程：计算机组成原理\n日期：２０２７年３月９日\n时间：１４ ： ００－１５：４０（第 5、6 节）\n地点：教一楼 Ａ２０１',
  );
  assert.equal(draft.date, '2027-03-09');
  assert.equal(draft.time, '14:00');
  assert.equal(draft.end, '15:40');
  assert.equal(draft.title, '计算机组成原理');
  assert.equal(draft.kind, '课程');
  assert.equal(draft.location, '教一楼 A201');
});

test('地点中的实验楼不是实验课，考试标签优先', () => {
  const { draft } = parse(
    '【考试通知】《高等数学》期末考试：2027年3月9日（周二）上午8:30—10:00，考场：实验楼 301。',
  );
  assert.equal(draft.date, '2027-03-09');
  assert.equal(draft.kind, '考试');
  assert.equal(draft.course, '高等数学');
  assert.equal(draft.title, '高等数学期末考试');
  assert.equal(draft.location, '实验楼 301');
});

test('中英文公历与星期，PM 和 24 小时制', () => {
  for (const [notice, course, begin, end] of [
    [
      'Database Systems Exam on Tuesday, March 9, 2027 from 2:00 PM to 4:00 PM in Room B203',
      'Database Systems',
      '14:00',
      '16:00',
    ],
    ['Linear Algebra on 9 March 2027, 9:30–11:00 AM, Room 302', 'Linear Algebra', '09:30', '11:00'],
    ['离散数学 2027/3/9 14:20~16:00', '离散数学', '14:20', '16:00'],
    ['Python Lab, 2027-03-09, 3:00–4:00 PM', 'Python', '15:00', '16:00'],
  ]) {
    const { draft } = parse(notice);
    assert.equal(draft.date, '2027-03-09', notice);
    assert.equal(draft.course, course, notice);
    assert.equal(draft.time, begin, notice);
    assert.equal(draft.end, end, notice);
  }
});

test('本周、下周、下下周和相对日期跨年', () => {
  for (const [token, date] of [
    ['本周日', '2026-12-27'],
    ['下下周二', '2027-01-05'],
    ['下周五', '2027-01-01'],
    ['Next Tuesday', '2026-12-29'],
    ['明天', '2026-12-27'],
    ['后天', '2026-12-28'],
    ['1月2日', '2027-01-02'],
  ]) {
    assert.equal(parse(token + ' 10:00-11:20 数据结构').draft.date, date, token);
  }
  assert.match(parse('1月2日 上午八点 算法课').warnings.join(''), /未写年份/);
});

test('绝不由节次、周次、楼号、学号或课时数推算钟点', () => {
  for (const fragment of [
    '第1-2节',
    '第三、四节',
    '第十至十二节',
    '第 3 节至第 4 节',
    '5~6节',
    '第 1-16 周',
    '第九周 3-4',
    '明德楼 A203',
    '2课时',
    '学号：202703091430',
    '下午第3节',
  ]) {
    const preview = parse('下周二 ' + fragment + ' 上操作系统课');
    assert.equal(preview.draft.time, undefined, fragment);
    assert.equal(preview.draft.end, undefined, fragment);
    assert.ok(preview.warnings.length > 0);
  }
});

test('错误日期、冲突的星期与调课通知不能误填', () => {
  for (const date of [
    '2027年2月29日',
    '2027-13-01',
    '3月32号',
    '明天或后天',
    '每周三',
    '2027-03-09（周三）',
    '03/09/2027',
  ]) {
    const { draft, warnings } = parse(date + ' 13:00-14:00 数据库');
    assert.equal(draft.date, undefined, date);
    assert.ok(warnings.length > 0);
  }
  for (const text of [
    '原定周二 14:00 改到 16:00',
    '下周二下午三点实验取消',
    '考试延期，时间另行通知',
    '下周一 13:00-15:00 或 16:00-17:30',
    '明天 25:00 上课',
    '明天 8:78 数据库',
    '三点 数据库',
  ]) {
    const { draft, warnings } = parse(text);
    assert.equal(draft.time, undefined, text);
    assert.equal(draft.end, undefined, text);
    assert.ok(warnings.length > 0);
  }
});

test('仅在明确说明次日时接受跨天结束时间', () => {
  const night = parse('2026年12月31日 23:30-次日 01:00 机房值班');
  assert.equal(night.draft.endDate, '2027-01-01');
  assert.equal(night.draft.end, '01:00');
  const bad = parse('2026年12月31日 23:30-01:00 机房值班');
  assert.equal(bad.draft.end, undefined);
  assert.equal(bad.draft.endDate, undefined);
  assert.ok(bad.warnings.length > 0);
});

test('空输入或超出容量不生成草稿', () => {
  for (const text of ['  ', '时'.repeat(20001)]) assert.deepEqual(parse(text).draft, {});
});

test('OCR 漏字、疑似字母与学期周次：字段不可靠时不补造', () => {
  for (const text of ['2027年3月12日 15:OO—16:30 软件工程', '15:00—17:0 软件工程']) {
    const p = parse(text);
    assert.equal(p.draft.time, undefined);
    assert.equal(p.draft.end, undefined);
    assert.equal(p.draft.course, '软件工程');
    assert.match(p.warnings.join(''), /OCR/);
  }
  const table = parse('第1-8周 周二3-4节 计算机网络 A203');
  assert.equal(table.draft.date, undefined);
  assert.equal(table.draft.time, undefined);
  assert.equal(table.draft.course, '计算机网络');
  assert.match(table.warnings.join(''), /校历/);
});

test('有明确时段的省略写法能推导起止', () => {
  for (const notice of [
    '5月1日下午 3 到 5 点 数据库实验',
    'May 4th, 2027 from 3 to 5 PM. Course: Computer Science. Room: B101',
  ]) {
    assert.equal(parse(notice).draft.time, '15:00');
    assert.equal(parse(notice).draft.end, '17:00');
  }
});
