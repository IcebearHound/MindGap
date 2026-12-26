import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newLesson, type Lesson } from '../studio/src/core/model.ts';
import { suggestQuestions, type Proposal } from '../studio/src/questions/index.ts';

const chapter = (...pages: string[]) =>
  newLesson(
    '课程',
    '课堂',
    pages.map((text, i) => ({ title: '第 ' + (i + 1) + ' 页', text })),
    'iris',
    '2026-12-01',
  );

function verifySources(lesson: Lesson, rows: Proposal[]) {
  for (const p of rows) {
    assert.ok(p.quote.trim() && p.answer && p.question && p.hint);
    if (p.source === '课件') assert.ok(lesson.slides[p.page].text.includes(p.quote));
    if (p.source === '词条')
      assert.ok(lesson.terms.some((t) => t.term === p.term && t.definition.includes(p.quote)));
    if (p.source === '转写')
      assert.ok(lesson.cues.some((c) => c.start === p.time && c.text.includes(p.quote)));
    if (p.kind !== '迁移练习') {
      assert.equal(p.options, undefined);
      assert.equal(p.key, undefined);
    }
  }
}

test('典型章节：定义、数值、单位、条件与比较；清理格式仅用于识别，逐字保留证据', () => {
  const lesson = chapter(
    '计算机网络\n• **传输层** 是负责端到端通信的层次。  \n- 采样频率不得低于 44.1 kHz。\n温度保持在 20 至 25 ℃。\n波长范围为 400–700 nm。',
    '栈遵循后进先出原则，队列遵循先进先出原则。\n只有当队列非空时，才能执行出队操作。\n二分查找的前提是数组有序。\n- 数组指针是指向数组的指针。',
    '若图连通，且图无环，则它是一棵树。\n一个标准大气压下，水的沸点约为 100 ℃。\n光速为 3.0×10^8 m/s。',
  );
  const original = structuredClone(lesson);
  const rows = suggestQuestions(lesson, undefined, 24);
  verifySources(lesson, rows);
  assert.deepEqual(lesson, original);
  assert.deepEqual(suggestQuestions(lesson, undefined, 24), rows);
  assert.equal(rows.length, 11);
  assert.ok(rows.every((p) => p.kind !== '迁移练习'));
  assert.ok(
    rows.some(
      (p) => p.question === '什么是「传输层」？' && p.quote === '**传输层** 是负责端到端通信的层次。',
    ),
  );
  assert.ok(rows.some((p) => p.question === '什么是「数组指针」？'));
  const needed = rows.find((p) => p.quote.includes('出队操作'))!;
  assert.match(needed.question, /必要条件.*只有＿＿，才能执行出队操作/);
  assert.doesNotMatch(needed.question, /就能/);
  assert.ok(
    rows.some((p) => p.question.includes('栈') && p.question.includes('队列') && p.kind === '条件辨析'),
  );
  assert.ok(rows.some((p) => p.question.includes('若图连通，且图无环') && !p.question.includes('树')));
  assert.ok(rows.some((p) => p.question.includes('一个标准大气压下') && p.answer === '100 ℃'));
  for (const answer of ['44.1 kHz', '20 至 25 ℃', '400–700 nm', '3.0×10^8 m/s']) {
    assert.ok(rows.some((p) => p.answer === answer && !p.question.includes(answer)));
  }
});

test('人工锚点、字幕秒、原词条定义：页内不借邻页，冲突词条或无定位的多页词条不出题', () => {
  const lesson = chapter('术语表：关系代数', '关系代数', '作业目录');
  lesson.slides[1].title = '关系代数';
  lesson.anchors = { '0': 0, '1': 38, '2': 134 };
  lesson.terms = [
    { term: '关系代数', definition: '以关系为运算对象的一组运算。' },
    { term: '无关概念', definition: '这个词条没有出现过。' },
    { term: '术语表', definition: '物理学词汇的清单。' },
    { term: '术语表', definition: '化学词汇的清单。' },
  ];
  lesson.cues = [
    { origin: 'manual', start: 44.25, end: 52, text: '将能够唯一标识一行记录的字段称为主键。' },
    { origin: 'asr', start: 135, end: 140, text: '栈是后进先出的线性表。' },
    { origin: 'asr', start: 144, end: 148, text: '队列是一种遵循先进先出原则的线性结构' },
    { origin: 'asr', start: 150, end: 156, text: '缓冲区大小为 80 KiB。' },
  ];
  const rows = suggestQuestions(lesson);
  verifySources(lesson, rows);
  assert.equal(rows.length, 3);
  assert.ok(rows.some((p) => p.source === '词条' && p.term === '关系代数' && p.page === 1 && p.time === 38));
  assert.ok(
    rows.some((p) => p.source === '转写' && p.question.includes('主键') && p.page === 1 && p.time === 44.25),
  );
  assert.ok(rows.some((p) => p.source === '转写' && p.page === 2 && p.time === 135 && p.kind === '原文回忆'));
  assert.deepEqual(
    suggestQuestions(lesson, 2),
    rows.filter((p) => p.page === 2),
  );
  assert.deepEqual(suggestQuestions(lesson, -1), []);
  assert.deepEqual(suggestQuestions(lesson, 3), []);
  assert.deepEqual(suggestQuestions(lesson, undefined, 0), []);
  assert.deepEqual(suggestQuestions(lesson, undefined, 1), rows.slice(0, 1));
});

const algorithms = [
  '栈（Stack）遵循后进先出（LIFO）原则。',
  '队列是一种遵循先进先出原则的线性结构。',
  'COUNT(*) 统计所有行，COUNT(course_id) 跳过课程号为 NULL 的行。',
  'COUNT(DISTINCT course_id) 对非空课程号去重后计数。',
  'COUNT(DISTINCT course_id) 对课程号去重后计数。',
  '平均变化率是函数值的变化量与自变量变化量之比。',
  '在升序数组中，如果中间值小于目标，它左边的值也一定小于目标。',
];

function independentlySolve(p: Proposal) {
  const q = p.question;
  if (q.includes('zone_id')) {
    const values = q
      .match(/依次为 (.+?)。/)![1]
      .split('、')
      .filter((v) => v !== 'NULL');
    return String(q.includes('DISTINCT') ? new Set(values).size : values.length);
  }
  if (q.includes('二分查找')) {
    const codes = q
      .match(/升序排列为 (.+?)，/)![1]
      .split('、')
      .map(Number);
    const target = Number(q.match(/查找 (\d+)/)![1]);
    const mid = (codes.length - 1) / 2;
    assert.ok(codes[mid] < target && codes.includes(target));
    return `[${mid + 1}, ${codes.length - 1}]`;
  }
  const [a, b, c, d] = q.match(/\d+/g)!.map(Number);
  if (q.includes('水箱')) return `${(d - b) / (c - a)} L/min`;
  if (q.includes('撤销栈')) return `${d}、${b}`;
  assert.match(q, /打印队列/);
  return `${b}、${c}`;
}

test('换参变式：从题面独立核算 84 组，答案、唯一命中与逐步解析一致', () => {
  for (const source of algorithms) {
    const lesson = chapter(...Array(12).fill(source));
    const keys = new Set(),
      results = new Set();
    for (let page = 0; page < 12; page++) {
      const rows = suggestQuestions(lesson, page);
      verifySources(lesson, rows);
      assert.equal(rows.length, 1, source);
      const p = rows[0];
      assert.equal(p.kind, '迁移练习', source);
      assert.equal(p.page, page);
      assert.equal(p.quote, source);
      const expected = independentlySolve(p);
      assert.equal(new Set(p.options).size, 3);
      assert.equal(p.options?.length, 3);
      assert.equal(p.options![p.key!], expected, p.question);
      assert.ok(p.answer.startsWith(expected + '。'));
      assert.ok(p.answer.length > expected.length + 12);
      if (source === algorithms[4]) assert.doesNotMatch(p.question, /NULL/);
      keys.add(p.key);
      results.add(expected);
    }
    assert.equal(keys.size, 3);
    assert.ok(results.size > 1);
  }
});

test('误区、反向定义、条件残句、目录、乱码、孤立数字、缺单位或冲突、跨行断句都不凑题', () => {
  const cases = [
    '注意：下面是错误的说法。栈是后进先出的数据结构。',
    '栈是先进先出的数据结构。（错误）',
    '判断题\nA. 队列是一种先进先出的数据结构。',
    '栈不是先进先出的线性表。',
    '栈是指图中红色箭头所示的部分。',
    '存储容量是 1 GB 的五分之一。',
    '函数是指一个变量……',
    '栈是一个后进先出\n的数据结构。',
    '数据库是一个',
    '数据结构是一种常见的',
    '记录是指一个具体的事实，用于',
    '堆栈（LIFO 的含义：先入后出。',
    '请回答：什么是二分查找？',
    '明天是一个重要的日子。',
    '目录\n任务二：创建数据库连接。\n小结\n参考文献。',
    '考试时间为 90 分钟。',
    '采样频率为 44100。',
    '缓冲区大小为 8 KiB。缓冲区大小为 32 KiB。',
    '44238 - 4832\n□□\n�乱码\n3.2\n反馈\n演讲者备注：\n下面我们看看差别。',
    '只有保持数据库的完整性，才能',
    '请看 https://example.org/course',
  ];
  for (const text of cases) assert.deepEqual(suggestQuestions(chapter(text)), [], text);
  for (const text of [
    '升序数组中，如果中间值小于目标，则令 left=mid+10。',
    'COUNT(col) 跳过非空值。',
    'COUNT(DISTINCT user_id) 并不去重。',
    'COUNT(distinctid) 去重。',
    'COUNT(*) 统计每一行。',
    'COUNT(user_id) 只去重，不跳过空值。',
    '平均变化率是函数值的变化量与自变量变化量。',
    '栈不具有后进先出特性。',
    '优先队列遵循先进先出原则。',
  ])
    assert.ok(
      suggestQuestions(chapter(text)).every((p) => p.kind !== '迁移练习'),
      text,
    );
});

test('重复出处与已归档的题不重建；传入现有时间轴时使用其秒值', () => {
  const lesson = chapter('计数\n' + algorithms[2] + '\n' + algorithms[2]);
  const rows = suggestQuestions(lesson, 0, 6, [{ start: 3.7, end: 59, method: 'manual', confidence: 1 }]);
  assert.equal(rows.length, 1);
  const p = rows[0];
  assert.equal(p.time, 3.7);
  lesson.cards.push({
    id: 'c',
    page: p.page,
    time: p.time,
    question: p.question,
    answer: p.answer,
    due: lesson.date,
    step: 0,
    archived: true,
    created: lesson.date,
  });
  assert.deepEqual(suggestQuestions(lesson), []);
});
