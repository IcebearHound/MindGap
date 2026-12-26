import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, newLesson, type Turn } from '../studio/src/core/model.ts';
import { arrange, fork } from '../studio/src/core/graph.ts';
import { explainExample, parseExample } from '../studio/src/intelligence/checked.ts';
import { finishReteach, isReteach, reteachPlan, retryMaterial } from '../studio/src/intelligence/reteach.ts';
import { turnVoice } from '../studio/src/intelligence/voice.ts';
import { guide } from '../studio/src/grounding/index.ts';

const sql = "id=[A, A, NULL, 'NULL']，COUNT(*)、COUNT(id) 和 COUNT(DISTINCT id) 分别是多少？";
const slope = '函数 y=x² 在 x=3 处的切线斜率和方程是什么？';
const speed = '平均速率和平均速度怎么区分？';
const a = '平均速度是位移与时间的比值。',
  b = '平均速率是路程与时间的比值。';

function setup(question: string, mode = '条件复算 · 类比 · 标准') {
  const lesson = newLesson(
    '课堂',
    '课堂练习',
    [
      { title: '封面', text: '' },
      { title: '速度', text: a + b },
    ],
    'iris',
    '2026-12-25',
  );
  const parent: Turn = {
    page: 1,
    time: 25.37,
    question,
    mode,
    answer: '先前讲解',
    help: '没看懂',
    id: 'turn',
    parentId: null,
    day: '2026-12-25',
    createdAt: '2026-12-25T05:00:00Z',
    note: 'n',
    refs: [],
  };
  lesson.history.push(parent);
  return { lesson, parent };
}

test('疑问笔记和普通笔记分开处理：重讲原题时问题本身不是资料', () => {
  const { lesson, parent } = setup('怎么计算速率？路程从哪开始量？');
  const note = {
    id: 'n',
    type: 'question' as const,
    text: parent.question,
    created: lesson.date,
    updated: 1,
    time: 25,
    star: false,
  };
  lesson.notes.push(note);
  assert.equal(retryMaterial(lesson, parent), undefined);
  lesson.notes[0] = { ...note, type: 'note' };
  assert.equal(retryMaterial(lesson, parent), parent.question);
});

test('本题讲法只改基础、风格与详略，提示保护仍有效', () => {
  const { lesson } = setup(speed);
  const prefs = Object.freeze({ ...defaults, model: '@qwen' });
  const override = { level: '进阶', style: '案例', depth: '简短', model: 'ignored' } as const;
  const once = turnVoice(prefs, lesson, 1, '帮我详细推导这一步', false, override);
  assert.deepEqual(once.profile, { ...prefs, level: '进阶', style: '案例', depth: '简短' });
  assert.match(once.why, /仅本次/);
  for (const [q, force] of [
    ['只给思路', false],
    ['别告诉我答案，帮我推导', false],
    ['给出结果', true],
  ] as const) {
    const guarded = turnVoice(prefs, lesson, 1, q, force, override);
    assert.equal(guarded.profile.style, '启发');
    assert.equal(guarded.hint, true);
  }
  assert.equal(turnVoice(prefs, lesson, 1, speed).profile.depth, '详细');
});

test('原回答实际用过类比，就换成推导；一次性设定优先于原问题中的讲法，不改用户画像', () => {
  const { lesson, parent } = setup('请用类比讲解。' + sql);
  const prefs = Object.freeze({
    ...defaults,
    style: '案例' as const,
    level: '熟练' as const,
    model: '@qwen',
  });
  assert.equal(turnVoice(prefs, lesson, 1, parent.question).profile.style, '类比');
  const { profile } = reteachPlan(lesson, parent, prefs);
  assert.equal(profile.style, '推导');
  assert.equal(profile.depth, '详细');
  assert.equal(profile.level, '入门');
  assert.equal(profile.model, '@qwen');
  const chosen = reteachPlan(lesson, parent, prefs, { style: '案例', depth: '标准' });
  assert.equal(chosen.profile.style, '案例');
  assert.equal(chosen.profile.depth, '标准');
  assert.equal(prefs.level, '熟练');
  const fixed = reteachPlan(lesson, parent, { ...prefs, adaptive: false });
  assert.equal(fixed.profile.level, '熟练');
  assert.equal(fixed.profile.depth, '标准');
});

test('题意中的保留答案、原讲解提示开关以及本次只给提示，均不会被模型、讲法和直接索要答案绕开', () => {
  const prefs = { ...defaults, model: '@qwen' };
  for (const [instruction, mode] of [
    ['只给提示，直接给答案。', '讲解示例'],
    ['不要答案，详细推导。', '条件复算 · 类比 · 标准'],
    ['我不想看答案。', '历史讲解'],
    ['别把答案告诉我。', '历史讲解'],
    ['直接给答案。', '条件提示 · 启发 · 标准'],
    ['直接给答案。', '语义导学 · 同题重讲 · 启发 · 详细'],
  ] as const) {
    const { lesson, parent } = setup(instruction + slope, mode);
    const { profile, hint } = reteachPlan(lesson, parent, prefs, { style: '推导', depth: '详细' });
    assert.equal(hint, true, instruction);
    assert.equal(profile.model, '');
    const task = parseExample(parent.question)!;
    const child = finishReteach(
      lesson,
      parent,
      { ...parent, id: 'new', answer: explainExample(task, profile, hint), mode: '条件提示 · 启发 · 详细' },
      profile,
    );
    assert.doesNotMatch(child.answer, /斜率为|切线方程|6|9/);
    assert.match(child.mode, /^条件提示 · 同题重讲 · 启发/);
  }
  const { lesson, parent } = setup(sql);
  const { profile, hint } = reteachPlan(lesson, parent, prefs, { style: '启发', depth: '详细' });
  assert.equal(hint, true);
  assert.equal(profile.model, '');
  assert.equal(prefs.model, '@qwen');
  const answer = explainExample(parseExample(sql)!, profile, hint);
  const child = finishReteach(
    lesson,
    parent,
    { ...parent, id: 'hint', answer, mode: '条件提示 · 启发 · 详细' },
    profile,
  );
  assert.doesNotMatch(child.answer, /\d|COUNT\(/);
  assert.match(child.answer, /动手试试/);
});

test('新分支回到原页、原时刻、原笔记，讲解和复算入口保留；重复结果不写入', () => {
  const { lesson, parent } = setup(sql, '条件复算 · 推导 · 详细');
  const { profile, hint } = reteachPlan(lesson, parent, defaults);
  assert.equal(profile.style, '类比');
  const answer = explainExample(parseExample(parent.question)!, profile, hint);
  const fresh = {
    ...parent,
    id: 'new',
    help: undefined,
    page: 0,
    time: 0,
    note: undefined,
    question: '另一题',
    answer,
    mode: '条件复算 · 类比 · 详细',
  };
  const child = finishReteach(lesson, parent, fresh, profile);
  assert.match(child.answer, /签到/);
  assert.match(child.mode, /^条件复算 · 同题重讲 · 类比 · 详细/);
  assert.ok(isReteach(child));
  assert.equal(child.page, 1);
  assert.equal(child.time, 25.37);
  assert.equal(child.note, 'n');
  assert.equal(child.question, sql);
  assert.equal(child.parentId, parent.id);
  assert.equal(child.help, undefined);
  assert.equal(lesson.history.length, 1);
  lesson.history.push(child);
  assert.equal(fork(arrange(lesson.history), 'turn', 'new')?.origin?.id, 'turn');
  assert.throws(() => finishReteach(lesson, parent, fresh, profile), /未新增分支/);
  assert.throws(
    () => finishReteach(lesson, parent, { ...fresh, answer: '先前 \n 讲解' }, profile),
    /未新增分支/,
  );
  assert.equal(lesson.history.length, 2);
});

test('同页两条原文按题目顺序引出推导；保留原引文、不把无关笔记替换为选中文本', () => {
  const { lesson, parent } = setup(speed, '原文精讲 · 类比 · 标准');
  const { profile, hint } = reteachPlan(lesson, parent, defaults);
  const original = guide({ lesson, page: 1, question: speed, profile: defaults, refs: [], hint })!;
  parent.answer = original.answer;
  const generated = guide({ lesson, page: 1, question: speed, profile, refs: [], hint })!;
  const child = finishReteach(
    lesson,
    parent,
    { ...parent, ...generated, id: 'new', mode: '原文精讲 · 推导 · 详细' },
    profile,
  );
  assert.match(child.answer, /先对照原句/);
  assert.ok(child.answer.includes('\\text{平均速率}&=\\frac{\\text{路程}}{\\text{时间}}'));
  assert.ok(child.answer.includes('\\text{平均速度}&=\\frac{\\text{位移}}{\\text{时间}}'));
  assert.ok(child.answer.includes('自测'));
  assert.ok(!child.answer.includes(parent.answer));
  assert.deepEqual(child.refs, original.refs);
  assert.equal(retryMaterial(lesson, { ...parent, question: '这里的“位移”怎么理解？' }), '位移');
  lesson.notes.push({
    id: 'n',
    time: 25.37,
    text: '速度',
    type: 'question',
    created: '2026-12-25',
    updated: 0,
    star: false,
  });
  assert.equal(retryMaterial(lesson, parent), undefined);
  assert.equal(retryMaterial(lesson, { ...parent, question: '解释这条课堂笔记：速度' }), '速度');
});
