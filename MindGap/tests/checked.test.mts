import assert from 'node:assert/strict';
import test from 'node:test';
import katex from 'katex';
import { defaults } from '../studio/src/core/model.ts';
import {
  calc,
  countExample,
  examplePrompt,
  explainExample,
  parseExample,
  readColumn,
  readCount,
  readRows,
  readSlope,
  relatedExample,
} from '../studio/src/intelligence/checked.ts';
import { voice } from '../studio/src/intelligence/voice.ts';

const detail = { ...defaults, style: '推导' as const, depth: '详细' as const };
const slope = '函数 y=x² 在 x=3 处的切线斜率是多少？请列式给出过程。';
const sql = "id=['01', '1', 'NULL', NULL, A, 'A']，COUNT(*)、COUNT(id) 和 COUNT(DISTINCT id) 分别是多少？";

test('快捷问法只给相关页，且示例本身能复算', () => {
  for (const [sample, title, text, kind] of [
    ['sql', '', '', 'count'],
    ['calc', '', '', 'slope'],
    [undefined, '聚合函数', '', 'count'],
    [undefined, '', 'COUNT(student_id)', 'count'],
    [undefined, '函数的导数', '', 'slope'],
    [undefined, '', '切线的几何含义', 'slope'],
  ] as const) {
    const prompt = examplePrompt(sample, title, text);
    assert.ok(prompt);
    assert.equal(parseExample(prompt.question)?.kind, kind);
    assert.equal(prompt.label, kind === 'count' ? '验算三种计数' : '验算切线');
  }
  for (const word of ['discount', 'account', 'counter', 'COUNT_IF', 'myCount', '二分查找']) {
    assert.equal(relatedExample('count', word), false);
    assert.equal(examplePrompt(undefined, word, ''), undefined);
  }
});

test('COUNT：区分 SQL 空值、字面文本及不同编号，重复打开和追问不丢单引号', () => {
  const task = readCount(sql);
  assert.ok(task);
  const original = ["'01'", "'1'", "'NULL'", 'NULL', 'A', "'A'"];
  assert.deepEqual(task.tokens, original);
  assert.deepEqual(task.rows, ['01', '1', 'NULL', null, 'A', 'A']);
  assert.deepEqual(countExample(task), {
    total: 6,
    nonempty: ['01', '1', 'NULL', 'A', 'A'],
    unique: ['01', '1', 'NULL', 'A'],
  });
  assert.deepEqual(readColumn(original.join(', ')), { tokens: original, rows: task.rows });
  assert.deepEqual(readCount('id=[' + original.join(', ') + ']，三种 COUNT 分别是多少？'), task);
  const changed = readCount('id=[' + [...original, original[0], 'NULL'].join(', ') + ']，COUNT(id)');
  assert.ok(changed);
  const result = countExample(changed);
  assert.deepEqual([result.total, result.nonempty.length, result.unique.length], [8, 6, 4]);
  assert.match(explainExample(task, detail, false), /'01'、'1'、'NULL'、A/);
  assert.match(explainExample(task, { ...defaults, depth: '简短' }, false), /'NULL' 是文本/);
});

test('单列普通数、全空值及全角标点，列名中含 count 不影响有效调用', () => {
  for (const [q, counts] of [
    [
      'course_id=[DB01, DB01, NULL, OS02]，COUNT(*)、COUNT(course_id) 和 COUNT(DISTINCT course_id) 分别是多少？',
      [4, 3, 2],
    ],
    ['account 列的值依次为【0，1，1，null】，求 count（distinct account）', [4, 3, 2]],
    ['[NULL, null]，COUNT(*)', [2, 0, 0]],
    ["v=['a.b', '01', '01', '空值']，COUNT(v) 等于多少？", [4, 4, 3]],
    ['求 COUNT(v)，v 列为 [1,2,3]。', [3, 3, 3]],
  ] as const) {
    const task = readCount(q);
    assert.ok(task, q);
    const { total, nonempty, unique } = countExample(task);
    assert.deepEqual([total, nonempty.length, unique.length], counts);
  }
});

test('未实现 SQL 表达式、附加条件、非独立 COUNT、模糊输入不复算', () => {
  for (const expr of [
    'discount(v)',
    'account(v)',
    'my_count(v)',
    'COUNTIF(v)',
    'COUNTER',
    'COUNT(*)+1',
    'COUNT(v)-COUNT(DISTINCT v)',
    'COUNT(*) / COUNT(v)',
    'COUNT(1)',
    "COUNT('NULL')",
    'COUNT(NULL)',
    'COUNT(DISTINCT *)',
    'COUNT(DISTINCT)',
    'COUNT(CASE WHEN v THEN 1 END)',
    'COUNT(v+1)',
    'COUNT(v, x)',
    'COUNT(v) FILTER (WHERE v IS NULL)',
    'COUNT(v) OVER ()',
    'COUNT(v) WHERE v>0',
    'COUNT(*) GROUP BY v',
    'COUNT(v) HAVING COUNT(v)',
    'COUNT(x)',
    'COUNT(*)、COUNT(v)、COUNT(other)',
    'COUNT(v)，仅统计非空行',
    'COUNT(v) 乘以二',
    '求 COUNT(v) 与 COUNT(*) 之差',
    'COUNT(*)，去掉重复行',
    'COUNT(*)，先分组',
    'COUNT(v)，只考虑满足条件的数据',
    'COUNT(v)，取前两行',
    'COUNT(v) [3,4]',
    'COUNT(v))',
    'SUM(v)、COUNT(*)',
    'COUNT(*)＋COUNT(v)',
  ])
    assert.equal(parseExample('v=[1,2,NULL]，' + expr), undefined, expr);
  for (const q of ["v=['COUNT', 'A']", 'discount=[1,2]', 'v=[[1,2]] COUNT(*)', 'v=[1,2 COUNT(*)'])
    assert.equal(parseExample(q), undefined, q);
  for (const rows of [
    '',
    'A,,B',
    'a,A',
    '1,A',
    "1,'1'",
    "'2",
    '01,02',
    '空值,1',
    ',NULL',
    '1,'.repeat(40) + '1',
  ])
    assert.equal(readRows(rows), undefined, rows);
});

test('在 x=3 作差、约分、取极限，对照切线方程和对称差分', () => {
  const task = readSlope(slope);
  assert.deepEqual(task, { kind: 'slope', a: 1, b: 0, c: 0, x: 3 });
  assert.ok(task);
  assert.deepEqual(readSlope('请在 x=3 处用 h→0 的差商极限求 $f(x)=x^{2}$ 的导数。'), task);
  const value = calc(task);
  assert.deepEqual(value, {
    fx: 9,
    m: 6,
    symmetric: 6,
    intercept: -9,
    up: 16,
    down: 4,
    fn: 'x^2',
    line: '6x-9',
    delta: '6h+h^2',
    quotient: '6+h',
  });
  const text = explainExample(task, detail, false);
  assert.ok(text.includes("$$f'(3)=\\lim_{h\\to 0}(6+h)=6$$"));
  assert.match(text, /作差[\s\S]+除以非零[\s\S]+取极限[\s\S]+y-9=6\(x-3\)[\s\S]+y=6x-9/);
});

test('负切点、负系数、水平切线与原点的公式正确并能由 KaTeX 渲染', () => {
  for (const [question, expected] of [
    ['y=x²，在 x=−3 处的切线', [-6, 9, '-6x-9', '-6+h']],
    ['当 x=-1 时，求 f(x)=−2x²−3x−4 的导数。', [1, -3, 'x-2', '1-2h']],
    ['求 y=-2×x²+8x-1 在 x=2 处的切线方程。', [0, 7, '7', '-2h']],
    ['ｙ＝－ｘ² 在 ｘ＝０ 处的导数', [0, 0, '0', '-h']],
    ['x=0，求 y=1-x+x^2 的切线。', [-1, 1, '-x+1', '-1+h']],
  ] as const) {
    const task = readSlope(question);
    assert.ok(task, question);
    const r = calc(task);
    assert.deepEqual([r.m, r.fx, r.line, r.quotient], expected);
    const text = explainExample(task, detail, false);
    assert.doesNotMatch(text, /\+-|--|-0h|=0x|NaN|Infinity/);
    for (const [, tex] of text.matchAll(/\${1,2}([^$]+)\${1,2}/g))
      assert.doesNotThrow(() => katex.renderToString(tex, { throwOnError: true, trust: false }));
  }
});

test('二次函数整数边界：用独立整式恒等式复核导数、截距和切点', () => {
  const vals = [-9999, -1, 0, 1, 9999];
  for (const a of vals.filter(Boolean))
    for (const b of vals)
      for (const c of vals)
        for (const x of vals) {
          const got = calc({ kind: 'slope', a, b, c, x });
          const f = (n: number) => BigInt(a) * BigInt(n) ** 2n + BigInt(b) * BigInt(n) + BigInt(c);
          assert.equal(BigInt(got.m) * 4n, f(x + 2) - f(x - 2));
          assert.equal(BigInt(got.intercept), BigInt(c) - BigInt(a) * BigInt(x) ** 2n);
          assert.equal(BigInt(got.fx), f(x));
        }
  for (const a of [0, 0.1, NaN, Infinity, 10000])
    assert.throws(() => calc({ kind: 'slope', a, b: 1, c: 2, x: 3 }));
});

test('不吞掉第二个条件、区间、其他运算或误把函数极限当作导数', () => {
  for (const q of [
    'y=x²，x=3 和 4',
    'y=x²，在 x=3 处与 4 处',
    'y=x²，x=3，4',
    'y=x²，x=3 或 x=2',
    'y=x²，x=3，x<5',
    'y=x²，x=3，x∈[0,4]',
    'y=x²，x=3，定义区间是正半轴',
    'y=x²，x=3（从 1 到 3）',
    'y=x²，x=3，但 y=x 时',
    'y=x²，x=3/2',
    'y=x²，x=3.14',
    'y=x²，x=1 2',
    'y=x²，x=−10000',
    'y=x²，x=3 时的法线',
    'y=x²，x=3 时的二阶导数',
    'y=x²，x=3，h→1',
    'y=x²+2x³，x=3',
    'y=x²+3/4，x=3',
    'y=x²+x+x，x=3',
    'y=0x²+4，x=3',
    'y=1²x²，x=3',
    'y=10000x²，x=3',
    'y=sin(x)，x=3',
    'y=x²',
  ])
    assert.equal(parseExample('求切线斜率：' + q), undefined, q);
  assert.equal(parseExample('求 y=x² 在 x=3 处的极限'), undefined);
});

test('提示开关、否定表达和启发明确优先，提示正文不展示答案', () => {
  const adapted = { profile: detail, why: '默认' };
  for (const [q, toggle] of [
    ['直接给我答案', true],
    ['启发我，直接给我答案', false],
    ['只给我一个提示', false],
    ['引导我，请直接给答案', false],
    ['只给提示，直接给我答案', false],
    ['先不要直接给我答案', false],
    ['暂时别告诉我最终答案', false],
    ['只要思路', false],
  ] as const) {
    const { profile, hint } = voice(adapted, q, toggle);
    assert.equal(hint, true, q);
    assert.equal(profile.style, '启发');
    assert.equal(profile.depth, '详细');
    assert.doesNotMatch(explainExample(readSlope(slope)!, profile, hint), /6|9|切线方程|斜率为/);
    assert.doesNotMatch(explainExample(readCount(sql)!, profile, hint), /\d|COUNT\(/);
  }
  const p = { ...detail, style: '启发' as const };
  assert.doesNotMatch(explainExample(readSlope(slope)!, p, false), /6|9|切线方程/);
  assert.doesNotMatch(explainExample(readCount(sql)!, p, false), /\d|COUNT\(/);
});

test('提问风格只影响本轮；默认启发可主动要结果，明确提示仍然优先', () => {
  const original = Object.freeze({ ...defaults, depth: '标准' as const, style: '启发' as const });
  const active = { profile: original, why: '默认画像' };
  for (const [q, style, depth] of [
    ['请详细推导', '推导', '详细'],
    ['打比方讲一遍', '类比', '标准'],
    ['简短举个例子', '案例', '简短'],
    ['直接给我答案', '推导', '简短'],
    ['不要只给提示，直接给答案', '推导', '简短'],
  ] as const) {
    const turn = voice(active, q);
    assert.equal(turn.profile.style, style, q);
    assert.equal(turn.profile.depth, depth, q);
    assert.equal(turn.hint, false, q);
    assert.notEqual(turn.profile, original);
  }
  assert.equal(voice(active, '直接给我答案', true).hint, true);
  assert.equal(original.style, '启发');
  assert.equal(original.depth, '标准');
  assert.deepEqual(voice(active, '换一组数'), { ...active, hint: true });
});
