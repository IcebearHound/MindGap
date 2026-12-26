import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newLesson, type Card, type Attempt } from '../studio/src/core/model.ts';
import { freshVariant, suggestQuestions, type FreshVariant } from '../studio/src/questions/index.ts';

const sources = {
  stack: '栈（Stack）遵循后进先出（LIFO）原则。',
  queue: '队列是一种遵循先进先出原则的线性结构。',
  column: 'COUNT(item_id) 跳过值为 NULL 的行。',
  distinct: 'COUNT(DISTINCT item_id) 对非空物料号去重后计数。',
  noNull: 'COUNT(DISTINCT item_id) 对物料号去重后计数。',
  rate: '平均变化率是函数值的变化量与自变量变化量之比。',
  lower: '在升序数组中，如果中间值小于目标，它左边的值也一定小于目标。',
  upper: '在升序序列中，若中间元素大于目标值，则右侧的元素都大于目标值。',
  mean: '算术平均数等于所有数据之和除以数据个数。',
  weighted: '加权平均数=各数值与对应权重乘积之和÷权重之和。',
  sequence: '等差数列的通项公式为 $a_n = a_1 + (n−1)d$。',
  density: '密度是物体的质量与其体积之比。',
  ohm: '欧姆定律：$I = \\frac{U}{R}$。',
  speed: '平均速率是总路程与总时间之比。',
};
type Family = keyof typeof sources;
function proposal(text: string, term?: string) {
  const lesson = newLesson(
    '自写讲义',
    '例题',
    [{ title: term ?? '练习', text: term ? '' : text }],
    'iris',
    '2026-12-01',
  );
  if (term) lesson.terms = [{ term, definition: text }];
  return suggestQuestions(lesson).find((p) => p.kind === '迁移练习');
}
function imported(text: string, term?: string): Card {
  const p = proposal(text, term);
  assert.ok(p?.options && p.key !== undefined, text);
  assert.equal(p.quote, text);
  const { question, answer, page, time, ...derived } = p;
  return {
    id: 'q1',
    page,
    time,
    question,
    answer,
    derived,
    due: '2026-12-01',
    created: '2026-12-01',
    archived: false,
    step: 0,
  };
}
function attempt(c: Card, i: number, task?: FreshVariant): Attempt {
  return {
    id: 'a' + i,
    card: c.id,
    day: c.created,
    page: c.page,
    correct: i % 2 === 0,
    hint: i % 3 === 0,
    self: false,
    question: task?.question ?? c.question,
    prompt: '学生作答和提示不会成为新规则',
    answer: task?.explanation ?? c.answer,
    error: '',
    answerAt: i,
  };
}
const digits = (s: string) => s.match(/\d+/g)!.map(Number);
const total = (a: number[]) => a.reduce((s, n) => s + n, 0);

/** Test the problem actually printed, independently of the generation slots
 * and without reading a proposed solution, hidden seed or answer label. */
function solve(family: Family, q: string): string {
  const numbers = digits(q),
    [a, b, c, d] = numbers;
  switch (family) {
    case 'stack':
    case 'queue': {
      const state: number[] = [];
      const steps = q.match(/依次执行：(.+?)。随后连续/)![1].split('、');
      const stack = family === 'stack';
      assert.match(q, stack ? /栈最初为空/ : /队列最初为空/);
      for (const step of steps) {
        if (step.endsWith('一次')) {
          assert.ok(state.length);
          assert.equal(step, stack ? '弹出一次' : '出队一次');
          state.splice(0, 1);
        } else {
          assert.ok(step.startsWith(stack ? '压入 ' : '入队 '));
          if (stack) state.unshift(digits(step)[0]);
          else state.push(digits(step)[0]);
        }
      }
      assert.equal(state.length, 3);
      return state.slice(0, 2).join('、');
    }
    case 'column':
    case 'distinct':
    case 'noNull': {
      const lists = [...q.matchAll(/依次为 ([\d、NULL]+)。/g)];
      const col = q.match(/整列 (\w+) /)![1];
      assert.ok(q.includes('COUNT(' + (family === 'column' ? '' : 'DISTINCT ') + col + ')'));
      const rows = lists.flatMap((m) => m[1].split('、'));
      if (q.includes('追加')) assert.equal(lists.length, 2);
      if (q.includes('删去')) {
        const i = Number(q.match(/第 (\d+) 个值/)![1]) - 1;
        assert.ok(i >= 0 && i < rows.length);
        rows.splice(i, 1);
      }
      assert.equal(rows.includes('NULL'), family !== 'noNull');
      const ids = rows.filter((r) => r !== 'NULL');
      const unique = ids.filter((v, i, xs) => i === xs.indexOf(v));
      assert.ok(ids.length > unique.length);
      return String(family === 'column' ? ids.length : unique.length);
    }
    case 'lower':
    case 'upper': {
      assert.equal((a + b) % 2, 0);
      assert.equal(c > d, family === 'upper');
      const mid = (a + b) / 2;
      const keep = Array.from({ length: b - a + 1 }, (_, i) => a + i).filter((i) =>
        c > d ? i < mid : i > mid,
      );
      return '[' + keep[0] + ', ' + keep.at(-1) + ']';
    }
    case 'rate': {
      const unit = q.match(/分钟为 \d+ (.*?)，/)![1];
      assert.ok(c > a && d !== b);
      return (d - b) / (c - a) + ' ' + unit + '/min';
    }
    case 'mean': {
      if (q.includes('最后一场')) {
        const [times, avg, known, ...rest] = numbers;
        assert.equal(known, rest.length);
        assert.equal(known + 1, times);
        return times * avg - total(rest) + ' 人';
      }
      if (q.includes('更正')) {
        numbers[1] = numbers.pop()!;
        return total(numbers) / numbers.length + ' 件';
      }
      return total(numbers) / numbers.length + ' 份';
    }
    case 'weighted': {
      const values = numbers.slice(0, 3),
        weights = numbers.slice(3);
      const expanded = values.flatMap((v, i) => Array(weights[i]).fill(v));
      assert.equal(weights.length, 3);
      return String(total(expanded) / expanded.length);
    }
    case 'sequence': {
      let v = a;
      for (let i = 1; i < c; i++) v += q.includes('比上一层多') ? b : -b;
      assert.ok(v > 0);
      return v + ' ' + q.match(/第一层有 \d+ (.)/)![1];
    }
    case 'density':
    case 'speed':
    case 'ohm': {
      const units =
        family === 'density' ? ['g', 'g/cm³', 'cm³'] : family === 'ohm' ? ['V', 'A', 'Ω'] : ['m', 'm/s', 's'];
      const slots = Array.from(q.matchAll(/为 (\d+) ([a-zA-ZΩ³/]+)/gu), (m) => [m[2], Number(m[1])] as const);
      assert.equal(slots.length, 2);
      const values = new Map(slots);
      const [x, y, z] = units.map((unit) => values.get(unit));
      const answer = !x ? y! * z! : !y ? x / z! : x / y;
      return answer + ' ' + units.find((unit) => !values.has(unit));
    }
  }
}

test('14 种来源各连续 96 轮，按印出的条件复算，题面、数值槽、答案位置和解释可核对', () => {
  for (const family of Object.keys(sources) as Family[]) {
    const card = imported(sources[family]);
    const original = structuredClone(card);
    const history: Attempt[] = [attempt(card, 0)];
    const questions = new Set([card.question]),
      values = new Set([digits(card.question).join('/')]);
    const slots = new Set<number>();
    let prev = card.derived!.key!;
    for (let i = 1; i <= 96; i++) {
      const next = freshVariant(card, history);
      assert.ok(next, family + ' round ' + i);
      if (i === 1) assert.deepEqual(freshVariant(card, history), next);
      assert.equal(next.label, '迁移练习');
      const { question, options, key, explanation, hint } = next;
      assert.ok(question && hint && explanation);
      assert.ok(!questions.has(question));
      const args = digits(question).join('/');
      assert.ok(!values.has(args));
      questions.add(question);
      values.add(args);
      assert.equal(options.length, 3);
      assert.equal(new Set(options).size, 3);
      assert.notEqual(key, prev);
      const correct = solve(family, question);
      assert.equal(options[key], correct, question);
      assert.ok(explanation.startsWith(correct + '。') && explanation.length > correct.length + 10);
      assert.notEqual(correct, history.at(-1)!.answer.split('。')[0]);
      assert.notEqual(correct, card.derived!.options![card.derived!.key!]);
      prev = key;
      slots.add(key);
      const before = history.length;
      history.push(attempt(card, i, next));
      assert.equal(history.length, before + 1);
    }
    assert.equal(slots.size, 3);
    assert.deepEqual(card, original);
  }
});

test('新增规则首题与公式、词条、全角格式等价，首题也由题面独立复算', () => {
  const examples: [Family, string, string?][] = [
    ['mean', '算术平均数是各个数的和与这些数的个数之比。'],
    ['mean', '平均数=总和÷个数。'],
    ['weighted', '加权平均值是各数据分别乘以相应权重后求和，再除以所有权重之和。'],
    ['sequence', '等差数列通项公式：aₙ=a₁+(n−1)d。'],
    ['density', '密度公式：ρ = m/V。'],
    ['density', '质量除以体积。', '密度'],
    ['ohm', '欧姆定律：U = I × R。'],
    ['ohm', 'I = U/R。', '欧姆定律'],
    ['ohm', 'U=IR', '欧姆定律'],
    ['speed', '平均速率=总路程/总时间。'],
    ['upper', '在升序数组中，若中间元素大于目标，则令 right = mid - 1。'],
  ];
  for (const [kind, text, term] of examples) {
    const c = imported(text, term);
    assert.equal(c.derived!.options![c.derived!.key!], solve(kind, c.question));
    assert.ok(freshVariant(c, [attempt(c, 1)]));
  }
});

test('旧首题不重写；来源、题干、答案、选项、键或历史不符则拒绝生成', () => {
  const c = imported(sources.queue),
    d = c.derived!;
  assert.equal(
    c.question,
    '打印队列最初为空。任务 30、37、52 依次入队，取走一项，再让 63 入队。接下来连续取走两项，编号依次是什么？',
  );
  const log = attempt(c, 1);
  assert.equal(freshVariant(c, []), null);
  assert.equal(freshVariant(c, [{ ...log, card: 'other' }]), null);
  assert.equal(freshVariant(c, [{ ...log, self: true }]), null);
  for (const broken of [
    { ...c, derived: undefined },
    { ...c, question: '已编辑的题干' },
    { ...c, answer: '不一致的解析' },
    ...[
      { ...d, kind: '原文回忆' as const },
      { ...d, kind: '条件辨析' as const },
      { ...d, source: '转写' as const },
      { ...d, source: '词条' as const },
      { ...d, quote: '队列也许是先进先出。' },
      { ...d, quote: sources.stack },
      { ...d, key: 3 },
      { ...d, key: (d.key! + 1) % 3 },
      { ...d, options: ['1', '1', '2'] },
    ].map((derived) => ({ ...c, derived })),
  ])
    assert.equal(freshVariant(broken, [log]), null);
  const first = freshVariant(c, [log])!;
  const history = [attempt(c, 2, first)];
  const replacement = freshVariant(c, history)!;
  assert.notEqual(replacement.question, first.question);
  assert.notDeepEqual(digits(replacement.question), digits(first.question));
});

test('不足以推导、不同的分母、条件方向不明或公式损坏时不出计算题', () => {
  for (const text of [
    '算术平均数与加权平均数有关。',
    '加权平均数是各数据与对应权重乘积之和除以数据个数。',
    '等差数列通项公式：a_n = a_1 + (n+1)d。',
    '等比数列通项公式：a_n = a_1 + (n-1)d。',
    '平均速率等于总位移除以总时间。',
    '平均速度是总路程与总时间之比。',
    '密度是物体的体积除以其质量。',
    '欧姆定律：U = I / R。',
    '欧姆定律：I = U/R，或许不成立。',
    'COUNT(DISTINCT x) 去重失败。',
    'COUNT(DISTINCT:id) 对数据去重后计数。',
    '二分查找：中间元素大于目标，则 right = mid − 1。',
  ])
    assert.equal(proposal(text), undefined, text);
});
