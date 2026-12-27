import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaults, newLesson, type Attempt, type Turn } from '../studio/src/core/model.ts';
import { fromSource } from '../studio/src/core/practice.ts';
import { recentPoints } from '../studio/src/intelligence/boundary.ts';
import { turnVoice } from '../studio/src/intelligence/voice.ts';

const day = '2026-12-27';
function lesson() {
  const l = newLesson(
    '物理',
    '运动',
    [
      { title: '两个概念', text: '平均速度是位移与时间的比值。平均速率是路程与时间的比值。' },
      { title: '练习', text: '平均速度和平均速率相等吗？' },
    ],
    'iris',
    day,
  );
  l.cards = ['平均速度', '平均速率'].map((s, i) => ({
    ...fromSource(0, 0, '什么是' + s + '？', '定义'),
    id: String(i),
  }));
  return l;
}
function attempt(card: string, answerAt: number, rest: Partial<Attempt> = {}): Attempt {
  return {
    id: card + '-' + answerAt,
    card,
    day,
    page: 0,
    answerAt,
    question: '变式' + answerAt,
    prompt: '',
    answer: '',
    error: '',
    correct: true,
    self: false,
    hint: false,
    ...rest,
  };
}
function feedback(overrides: Partial<Turn> = {}): Turn {
  return {
    id: 'q',
    parentId: null,
    page: 0,
    time: 0,
    question: '平均速度是什么？',
    answer: '回答',
    mode: '原文精讲 · 同题重讲 · 推导 · 详细',
    help: '有帮助',
    day,
    createdAt: day,
    feedbackAt: 10,
    refs: [],
    ...overrides,
  };
}

test('同页不同概念分别学，跨页只跟随同课能识别的术语，整页先照顾难点', () => {
  const l = lesson();
  l.attempts.push(attempt('0', 4), attempt('1', 2, { correct: false }), attempt('0', 1));
  const ask = (q: string, page = 0) => turnVoice(defaults, l, page, q);
  assert.equal(ask('平均速度怎么理解？').profile.depth, '简短');
  assert.equal(ask('平均速度怎么理解？', 1).profile.level, '熟练');
  assert.equal(ask('我还是没懂平均速度').profile.depth, '详细');
  assert.equal(ask('我还是没懂平均速度，用一句话讲').profile.depth, '简短');
  assert.equal(ask('什么是平均速度？').profile.depth, '简短');
  assert.equal(ask('平均速率怎么理解？').profile.depth, '详细');
  assert.equal(ask('平均速度和平均速率有什么区别？').profile.depth, '详细');
  assert.equal(ask('这页讲了什么？').profile.depth, '详细');
  assert.equal(ask('加速度怎么理解？').profile.depth, '标准');
  l.history.push(feedback({ help: undefined }));
  assert.equal(
    turnVoice(defaults, l, 0, '再讲一遍', false, undefined, { parentId: 'q' }).profile.depth,
    '简短',
  );
  assert.equal(turnVoice(defaults, lesson(), 0, '平均速度怎么理解？').profile.depth, '标准');
  l.attempts.push(attempt('0', 5, { correct: false }));
  assert.equal(ask('平均速度是什么？').profile.depth, '详细');
});

test('自评、提示、对照答案、重复作答和独立变式有不同的边界，不跨卡累计', () => {
  const l = lesson();
  const ask = () => turnVoice(defaults, l, 0, '平均速度是什么？');
  l.attempts.push(attempt('0', 1, { self: true }));
  assert.deepEqual(ask().profile, defaults);
  l.attempts.push(attempt('0', 2, { hint: true }));
  assert.match(ask().why, /提示/);
  l.attempts.push(attempt('0', 3, { support: 'solution' }));
  assert.match(ask().why, /对照/);
  l.attempts.push(attempt('0', 4), attempt('1', 5));
  assert.equal(ask().profile.level, '进阶');
  assert.equal(turnVoice(defaults, l, 0, '').profile.depth, '标准');
  l.attempts.push(attempt('0', 6, { question: '变式4' }));
  assert.equal(ask().profile.level, '进阶');
  l.attempts.push(attempt('0', 7));
  assert.equal(ask().profile.level, '熟练');
});

test('只学习实际点过有帮助的风格，不据此判定掌握；追问沿用，撤回即时生效', () => {
  const l = lesson();
  const follow = () => turnVoice(defaults, l, 0, '再讲一遍', false, undefined, { parentId: 'q' });
  l.history.push(feedback());
  assert.equal(follow().profile.style, '推导');
  assert.equal(follow().profile.level, '入门');
  assert.equal(turnVoice(defaults, l, 0, '平均速率是什么？').profile.style, '类比');
  l.history.push(
    feedback({ id: 'next', parentId: 'q', question: '再讲一遍', help: '没看懂', feedbackAt: 12 }),
  );
  assert.equal(follow().profile.style, '案例');
  assert.equal(follow().profile.depth, '详细');
  l.history[1].help = undefined;
  assert.equal(follow().profile.style, '推导');
  l.history[0].help = undefined;
  assert.deepEqual(follow().profile, defaults);
  assert.deepEqual(recentPoints([l]), []);
});

test('未解决的个人疑问只影响对应知识点，关联练习能在别页提供新证据', () => {
  const l = lesson();
  l.notes.push({
    id: 'n',
    type: 'question',
    text: '什么是平均速度？',
    time: 0,
    pinnedPage: 0,
    updated: 1,
    created: day,
    star: false,
  });
  const ask = (note: string) => turnVoice(defaults, l, 0, '', false, undefined, { note });
  assert.equal(ask('n').profile.depth, '详细');
  assert.equal(ask('other').profile.depth, '标准');
  l.notes[0].solved = true;
  assert.equal(ask('n').profile.depth, '标准');
  l.cards[0].note = 'n';
  l.attempts.push(attempt('0', 2, { page: 1 }));
  assert.equal(ask('n').profile.level, '进阶');
  assert.equal(ask('other').profile.level, '入门');
  assert.equal(recentPoints([l])[0].why, ask('n').why);
});

test('样例不参与，提示和单次要求优先，不回写固定设置', () => {
  const l = lesson();
  l.cards[0].sample = true;
  l.attempts.push(attempt('0', 1, { correct: false }));
  l.history.push(feedback({ sample: true }));
  assert.deepEqual(recentPoints([l]), []);
  l.history.push(feedback({ id: 'real', help: '没看懂' }));
  const q = '什么是平均速度？';
  const p = Object.freeze({ ...defaults, depth: '简短' as const, level: '熟练' as const });
  assert.equal(turnVoice(p, l, 0, q).profile.depth, '详细');
  assert.equal(turnVoice(p, l, 0, q, true).profile.style, '启发');
  assert.equal(turnVoice(p, l, 0, q + '用一句话讲').profile.depth, '简短');
  assert.equal(turnVoice(p, l, 0, q, false, p).profile.depth, '简短');
  assert.equal(turnVoice({ ...p, adaptive: false }, l, 0, q).profile.depth, '简短');
  assert.equal(p.depth, '简短');
});
