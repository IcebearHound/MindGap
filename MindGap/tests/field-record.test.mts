import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allocate,
  answer,
  blank,
  bookSchema,
  recordSchema,
  result,
  searchLimit,
  summarize,
  transferLimit,
  type RecordItem,
} from '../tools/field/protocol.ts';

const first: RecordItem = {
  number: 1,
  tool: 'mindgap',
  device: 'Android',
  level: '未学过',
  before: '',
  observed: '',
  feedback: '',
  search: { page: 10000, audio: 35000, ms: 35000 },
  quiz: { ms: 14000, values: [6, 5, 3] },
  searchHelp: false,
  quizHelp: false,
  issue: '无',
};

test('按同一入口与经验成对交替，撤回后不重派已有记录', () => {
  const rows: RecordItem[] = [];
  for (let i = 1; i <= 8; i++) rows.push({ ...first, number: i, tool: allocate(rows, first) });
  const block = ['mindgap', 'reader', 'reader', 'mindgap'];
  assert.deepEqual(
    rows.map((r) => r.tool),
    [...block, ...block],
  );
  const left = rows.slice(1);
  assert.equal(allocate(left, first), 'mindgap');
  assert.equal(allocate([first], { ...first, level: '学过' }), 'mindgap');
  assert.equal(allocate([first], { ...first, device: 'Windows' }), 'mindgap');
  assert.equal(left[0].number, 2);
});

test('去重、跳过空值、计入总行数分别核对，不能用同一组数字换序', () => {
  assert.deepEqual(answer, [6, 5, 3]);
  assert.equal(result(first).both, true);
  for (const values of [
    [6, 3, 5],
    [6, null, 3],
    [6, 5, 4],
    [null, null, null],
  ] as RecordItem['quiz']['values'][]) {
    assert.equal(result({ ...first, quiz: { values, ms: transferLimit } }).transferred, false);
  }
});
test('即使第二题答对，查看提示后也不计为独立应用；查找与换题分别判定', () => {
  assert.deepEqual(result({ ...first, quizHelp: true }), {
    found: true,
    time: 35000,
    answered: true,
    transferred: false,
    both: false,
  });
  assert.deepEqual(result({ ...first, searchHelp: true }), {
    found: false,
    time: null,
    answered: true,
    transferred: true,
    both: false,
  });
  assert.equal(result({ ...first, issue: '两段' }).transferred, false);
  assert.equal(result({ ...first, issue: '换题' }).found, true);
  assert.equal(result({ ...first, issue: '查找' }).transferred, true);
});
test('成功时长取最后一处；提前结束、错误和超时保留在分母，不混入成功中位数', () => {
  const reverse = { ...first, search: { page: 102000, audio: 1000, ms: 102000 } };
  const missed = { ...first, search: { page: 0, audio: null, ms: searchLimit } };
  const stats = summarize([
    first,
    reverse,
    missed,
    { ...first, issue: '两段' },
    { ...first, quizHelp: true, searchHelp: true },
  ]);
  assert.deepEqual(stats, {
    n: 5,
    found: 2,
    transferred: 3,
    both: 2,
    median: 68500,
    searchHelp: 1,
    quizHelp: 1,
    incomplete: 0,
    issues: 1,
  });
  assert.equal(summarize([missed]).median, null);
  assert.equal(summarize([]).median, null);
  assert.equal(
    summarize([first, reverse, { ...first, search: { page: 200, audio: 0, ms: 200 } }]).median,
    35000,
  );
});
test('导入不接受重复编号、超时后的有效命中、伪造结果或多余身份字段', () => {
  const book = { ...blank('0.9.4'), next: 2, records: [first] };
  assert.deepEqual(bookSchema.parse(book), book);
  assert.equal(bookSchema.safeParse({ ...book, records: [first, first] }).success, false);
  assert.equal(bookSchema.safeParse({ ...book, next: 1 }).success, false);
  for (const x of [
    { ...first, search: { page: 100, audio: 101, ms: 100 } },
    { ...first, search: { page: searchLimit, audio: 200, ms: searchLimit } },
    { ...first, quiz: { ms: 61000, values: answer } },
    { ...first, quiz: { ms: 2400, values: [6, '5', 3] } },
    { ...first, correct: true },
    { ...first, name: '未请求的字段' },
    { ...first, before: '字'.repeat(241) },
  ])
    assert.equal(recordSchema.safeParse(x).success, false);
});
