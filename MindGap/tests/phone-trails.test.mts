import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange } from '../studio/src/core/graph.ts';
import type { Turn } from '../studio/src/core/model.ts';
import { indexTrails } from '../studio/src/map/trails.ts';

function turn(id: string, parentId: string | null = null): Turn {
  return {
    id,
    parentId,
    question: '同一个问题',
    answer: '',
    mode: '本机',
    page: 0,
    time: 0,
    refs: [],
    day: '2026-12-27',
    createdAt: '2026-12-27T00:00:00Z',
  };
}

test('跨过旁支只点亮通向所选问题的竖线；筛选后保留原序号，不连接失去上文的结果', () => {
  const graph = arrange([turn('root'), turn('a', 'root'), turn('b', 'root'), turn('aa', 'a'), turn('other')]);
  const [root, a, aa, b, other] = graph.list;
  const trace = indexTrails(graph);
  const toB = trace(b);
  assert.equal(toB(root, false).onPath, true);
  assert.equal(toB(a, false).onPath, false);
  assert.equal(toB(aa, false).branches[0].activeLine, true);
  assert.equal(toB(aa, false).branches[1].activeTurn, false);
  assert.equal(toB(b, false).branches[0].activeTurn, true);
  assert.equal(toB(b, false).branches[0].through, false);
  assert.equal(toB(other, false).parent, null);
  assert.equal(toB(other, false).branches.length, 0);
  assert.deepEqual(toB(b, true), { number: 4, parent: 1, onPath: true, branches: [] });
  const toAA = trace(aa);
  assert.equal(toAA(a, false).branches[0].activeLine, false);
  assert.equal(toAA(a, false).branches[0].activeTurn, true);
  assert.equal(toAA(aa, false).parent, 2);
  assert.equal(toAA(aa, false).branches[1].activeTurn, true);
});

test('一万两千层追问只保留两列分支线，仍指向实际父问题', () => {
  const graph = arrange(Array.from({ length: 12000 }, (_, i) => turn(String(i), i ? String(i - 1) : null)));
  const last = graph.list.at(-1)!;
  const trace = indexTrails(graph)(last);
  const leaf = trace(last, false);
  assert.equal(leaf.parent, 11999);
  assert.equal(leaf.branches.length, 2);
  assert.ok(leaf.branches.every((b) => !b.turn && !b.through));
  assert.equal(trace(graph.list[11050], true).onPath, true);
});
