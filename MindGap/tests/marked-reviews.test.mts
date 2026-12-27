import assert from 'node:assert/strict';
import test from 'node:test';
import { arrange, fork } from '../studio/src/core/graph.ts';
import { newLesson, type Source, type Turn } from '../studio/src/core/model.ts';
import { studyPair } from '../studio/src/map/compare.ts';
import { plainAnswer, plainTurn, readAnswer } from '../studio/src/study/marks.ts';

const lesson = newLesson(
  '测量',
  '距离',
  [
    { title: '定义', text: '起点和终点' },
    { title: '图示', text: '示例' },
  ],
  'iris',
  '2026-12-27',
);
const slide: Source = {
  lesson: lesson.id,
  kind: '课件',
  page: 1,
  time: 60,
  label: '示例',
  quote: '先找起点。',
};
const sources: Source[] = [
  slide,
  { ...slide, quote: '再标终点。' },
  { ...slide, kind: '转写', time: 62.125, quote: '画出方向。' },
  { ...slide, kind: '笔记', time: 79, note: 'mine', label: '个人记录', quote: '我的猜测。' },
];
function turn(id: string, raw: string): Turn {
  const { answer, refs } = readAnswer(raw, sources);
  return {
    id,
    question: '第' + id + '问',
    day: lesson.date,
    createdAt: '2026-12-27T00:00:00Z',
    page: 0,
    time: 0,
    parentId: null,
    answer,
    refs,
    mode: '模型生成 · 研读 · 选段 · 本机',
  };
}

test('纯文本按回答里重排后的序号定位，保留同页区别、重复引用与小数秒，不附送原文或记录标识', () => {
  const a = turn('A', '先看图[E2]，对照[E1,E2]。\n还可回听[E3]、读笔记[E4]。');
  const before = structuredClone(a);
  const copy = plainTurn(a);
  assert.equal(
    copy.answer,
    '先看图〔课件 P2 · 引文 1〕，对照〔课件 P2 · 引文 2〕〔课件 P2 · 引文 1〕。\n还可回听〔转写 P2 · 01:02.125〕、读笔记〔笔记 P2 · 01:19〕。',
  );
  assert.deepEqual({ ...copy, answer: a.answer }, before);
  assert.deepEqual(a, before);
});

test('普通原话、旧研读、提示和没有对应原句的文字不能借用别的引文', () => {
  const source = turn('A', '保留原字[E1]。');
  for (const mode of ['原文研读 · 本机', '模型生成 · 旧模型', '同伴答复', '语义导学 · 启发 · 标准']) {
    const ordinary = { ...source, mode };
    assert.equal(plainTurn(ordinary), ordinary);
  }
  const bad = { ...source, answer: '原样〔据2〕〔据1〕', refs: [{ ...slide, quote: '' }] };
  assert.equal(plainAnswer(bad), bad.answer);
});

test('同伴和模型各自的第一个标记分别定位；对照卡保留两问引文，疑问不显示答案', () => {
  const a = turn('A', '参照箭头[E3]。');
  const b = { ...turn('B', '回看示例[E1,E4]。'), parentId: a.id, mode: '同伴答复 · 对端手写' };
  const pair = fork(arrange([a, b]), a.id, b.id)!;
  const result = studyPair(lesson, pair);
  assert.ok(result.answer.includes('参照箭头〔转写 P2 · 01:02.125〕。'));
  assert.ok(result.answer.includes('回看示例〔课件 P2〕〔笔记 P2 · 01:19〕。'));
  assert.ok(result.answer.includes(sources[2].quote) && result.answer.includes(slide.quote));
  assert.doesNotMatch(result.answer, /〔据|我的猜测/);
  assert.doesNotMatch(result.doubt, /箭头|示例|标终点/);
  assert.deepEqual(result.refs, [sources[2], slide, sources[3]]);
  assert.deepEqual(
    [a, b].map(plainTurn).map((t) => t.parentId),
    [null, a.id],
  );
});
