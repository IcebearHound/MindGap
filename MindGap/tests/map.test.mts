import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, fork, pathTo, row } from '../studio/src/core/graph.ts';
import { newLesson, type Source, type Turn } from '../studio/src/core/model.ts';
import { citations, sameCitation, sharedQuestion, studyPair } from '../studio/src/map/compare.ts';
import { anchorAt, scrollAt, rowIndices, windowTree } from '../studio/src/map/window.ts';

const source = (quote: string): Source => ({
  kind: '转写',
  lesson: 'local',
  page: 1,
  time: 67,
  label: '片段',
  quote,
});
function turn(id: string, parentId: string | null = null): Turn {
  return {
    id,
    parentId,
    day: '2026-12-26',
    createdAt: '2026-12-26T00:00:00Z',
    mode: '本机',
    page: 0,
    time: 12,
    question: id + ' 的条件是什么？',
    answer: id + ' 的讲解',
    refs: [source(id)],
  };
}
const course = () => ({
  ...newLesson(
    '课堂',
    '集合',
    [
      { title: '定义', text: '集合' },
      { title: '例子', text: '元素' },
    ],
    'iris',
    '2026-12-26',
  ),
  id: 'local',
  audio: 'lecture',
});
test('仅依据父子关系定位最近共同起点，分清是同支、父子还是独立问题', () => {
  const turns = [turn('a'), turn('b', 'a'), turn('c', 'b'), turn('d', 'b'), turn('e', 'c'), turn('f')];
  const graph = arrange(turns);
  const branch = fork(graph, 'e', 'd')!;
  assert.equal(branch.origin, turns[1]);
  assert.deepEqual(branch.a, { turn: turns[4], steps: 2, via: [turns[2]] });
  assert.equal(branch.b.steps, 1);
  const up = fork(graph, 'b', 'e')!;
  assert.equal(up.a.steps, 0);
  assert.equal(up.origin, up.a.turn);
  assert.deepEqual(up.b.via, [turns[2]]);
  const different = fork(graph, 'f', 'e')!;
  assert.equal(different.origin, undefined);
  assert.equal(different.b.via[0], turns[0]);
  assert.equal(fork(graph, 'a', 'a'), null);
  assert.equal(fork(graph, 'missing', 'b'), null);
  assert.deepEqual(
    pathTo(graph, 'e').map((x) => x.id),
    ['a', 'b', 'c', 'e'],
  );
  const win = windowTree(graph, { x: 0, y: 0, width: 70, height: 70 }, new Set(['b', 'a']), 'e');
  assert.equal(win.nodes.length, 6);
  assert.equal(win.active.match(/M/g)?.length, 1);
  assert.equal(win.base.match(/M/g)?.length, 3);
});
test('同页、同秒、同词不等于同引；两边各 24 个来源时，疑问最多保留 24 项且兼顾两边', () => {
  const original = source('共同原句');
  for (const other of [
    source('另一句'),
    { ...original, note: 'N' },
    { ...original, page: 0 },
    { ...original, lesson: '外课' },
    { ...original, time: 68 },
  ]) {
    assert.ok(!sameCitation(original, other));
  }
  assert.ok(!sameCitation(source(''), source('')));
  const a = turn('a'),
    b = turn('b');
  a.refs = [original, ...Array.from({ length: 23 }, (_, i) => source('甲' + i))];
  b.refs = [{ ...original }, ...Array.from({ length: 23 }, (_, i) => source('乙' + i))];
  const both = citations(a, b);
  assert.equal(both.length, 24);
  assert.deepEqual(
    both.slice(0, 5).map((x) => x.quote),
    ['共同原句', '甲0', '乙0', '甲1', '乙1'],
  );
  assert.equal(a.refs.length, 24);
});
test('对照卡与疑问沿用原题、原回答及原始课堂引用，独立问题以 A 定位，达到编辑框限制时标明省略', () => {
  const root = turn('起点'),
    a = { ...turn('甲', '起点'), page: 1, time: 63 },
    b = { ...turn('乙', '起点'), refs: [] };
  const l = course();
  const proposal = studyPair(l, fork(arrange([root, a, b]), '甲', '乙')!);
  assert.equal(proposal.place.time, root.time);
  assert.ok(proposal.question.includes(a.question) && proposal.question.includes(b.question));
  assert.ok(proposal.answer.includes(a.answer) && proposal.answer.includes(b.answer));
  assert.ok(proposal.answer.includes('转写 · P2 · 01:07：甲'));
  assert.ok(proposal.answer.includes('未附引用'));
  assert.ok(!proposal.doubt.includes(a.answer));
  assert.deepEqual(proposal.refs, a.refs);
  const many = '很长的内容'.repeat(6000);
  const A = { ...a, parentId: null, question: many, answer: many, refs: [source(many)] };
  const B = { ...b, parentId: null, question: many, answer: many, refs: [source(many)] };
  const long = studyPair(l, fork(arrange([A, B]), '甲', '乙')!);
  assert.deepEqual(long.place, { page: 1, time: 63 });
  assert.ok(long.answer.includes('…') && long.question.includes('…'));
  assert.ok(long.question.length <= 450 && long.answer.length <= 12000);
  const follow = turn('再举个例子', '甲');
  const context = studyPair(l, fork(arrange([root, a, b, follow]), follow.id, '乙')!);
  assert.ok(context.question.includes(root.question));
  assert.ok(context.question.includes(a.question));
  assert.ok(context.question.includes(follow.question));
});
test('同题重讲只保留一次题干，正反选择都按父子关系标注，分别保留两版讲解和引文', () => {
  const a = turn('甲');
  const b = { ...turn('乙', '甲'), mode: '原句答疑 · 同题重讲 · 推导 · 标准', question: a.question };
  for (const [id1, id2] of [
    ['甲', '乙'],
    ['乙', '甲'],
  ]) {
    const pair = fork(arrange([a, b]), id1, id2)!;
    assert.equal(sharedQuestion(pair), a);
    const card = studyPair(course(), pair);
    for (const text of [card.question, card.doubt]) {
      assert.equal(text.split(a.question).length, 2);
      assert.ok(!text.includes(a.answer) && !text.includes(b.answer));
    }
    assert.match(card.answer, /原讲解\n讲解：甲 的讲解/);
    assert.match(card.answer, /新讲解\n讲解：乙 的讲解/);
    assert.equal(card.refs.length, 2);
  }
  for (const diff of [
    { question: '另一问' },
    { note: '另一条笔记' },
    { page: 1 },
    { time: 13 },
    { parentId: null },
    { mode: '原文精讲' },
    { mode: '条件提示 · 同题重讲 · 启发 · 详细' },
  ]) {
    const pair = fork(arrange([a, { ...b, ...diff }]), a.id, b.id)!;
    assert.equal(sharedQuestion(pair), undefined);
  }
});
test('12,000 层长链：定位、可见节点与连线不依赖递归或整张画布', () => {
  const count = 12000;
  const graph = arrange(Array.from({ length: count }, (_, i) => turn(String(i), i ? String(i - 1) : null)));
  assert.equal(pathTo(graph, '11999').length, count);
  assert.equal(fork(graph, '11020', '11999')?.origin?.id, '11020');
  const current = graph.byId.get('6000')!;
  const view = { x: current.x, y: 0, width: 660, height: 420 };
  const selection = new Set(pathTo(graph, '11999').map((t) => t.id));
  const win = windowTree(graph, view, selection, '11999');
  assert.ok(win.nodes.length < 12);
  assert.ok(win.nodes.includes(current));
  assert.ok(win.nodes.includes(graph.byId.get('11999')!));
  assert.ok(win.active.length < 1200 && win.base.length < 1200);
  assert.ok(win.width < 1250);
  const ids = rowIndices(count, 103, { ...view, y: 9154 * 103 }, 0);
  assert.ok(ids.includes(9154) && ids.includes(0) && ids.length < 19);
});
test('宽分支保留跨窗竖线与选中路径，极端缩放只需当前窗口附近节点', () => {
  const n = 6000;
  const graph = arrange([turn('root'), ...Array.from({ length: n }, (_, i) => turn('x' + i, 'root'))]);
  for (const v of [0, 995 * row, 3000 * row, (n - 10) * row]) {
    const view = { x: 0, y: v, width: 1700, height: 1050 };
    const win = windowTree(graph, view, new Set(['root', 'x0']), 'x0');
    const ids = new Set(win.nodes.map((p) => p.node.id));
    for (const p of graph.list) if (p.y + 92 >= v && p.y <= v + view.height) assert.ok(ids.has(p.node.id));
    assert.ok(ids.size < 20);
    assert.match(win.base, /V/);
    if (v === 995 * row) assert.match(win.active, /V/);
    assert.ok(win.base.length < 850);
  }
});
test('缩放围绕光标或双指中点，较小画布居中，边界不越界', () => {
  const world = anchorAt(675, 145, 400, 3800, 0.9);
  assert.equal(scrollAt(world, 145, 400, 3800, 0.9), 675);
  const zoom = scrollAt(world, 120, 400, 3800, 1.48);
  assert.equal(anchorAt(zoom, 120, 400, 3800, 1.48), world);
  assert.equal(anchorAt(0, 200, 400, 300, 1), 150);
  assert.equal(scrollAt(150, 200, 400, 300, 1), 0);
  assert.equal(scrollAt(2000, 0, 400, 300, 2), 200);
});
