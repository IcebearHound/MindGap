import type { Turn } from './model.ts';
export const col = 262,
  row = 120;
export type TreePoint = { node: Turn; x: number; y: number; level: number; children: number };
// A forest is stored in chronological parent-before-child order. Work from
// leaves up for branch height, then lay out pre-order without using the call stack.
export function arrange(turns: Turn[]) {
  const byId = new Map<string, TreePoint>();
  const nodes = new Map<string, TreePoint[]>();
  const root: TreePoint[] = [];
  const depth = new Map<string, number>();
  for (const node of turns) {
    const parent = node.parentId && byId.get(node.parentId);
    const level = parent ? parent.level + 1 : 0;
    const point = { node, x: 32 + level * col, y: 0, level, children: 0 };
    if (parent) {
      nodes.get(parent.node.id)!.push(point);
      parent.children++;
    } else root.push(point);
    byId.set(node.id, point);
    nodes.set(node.id, []);
  }
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    const sum = nodes.get(t.id)!.reduce((n, p) => n + depth.get(p.node.id)!, 0);
    depth.set(t.id, sum || 1);
  }
  const list: TreePoint[] = [];
  let height = 0,
    width = 0;
  for (const entry of root) {
    const stack = [{ point: entry, offset: height }];
    while (stack.length) {
      const { point, offset } = stack.pop()!;
      point.y = 18 + offset + ((depth.get(point.node.id)! - 1) * row) / 2;
      width = Math.max(width, point.x + 210);
      list.push(point);
      let cursor = offset + depth.get(point.node.id)! * row;
      const children = nodes.get(point.node.id)!;
      for (let j = children.length - 1; j >= 0; j--) {
        cursor -= depth.get(children[j].node.id)! * row;
        stack.push({ point: children[j], offset: cursor });
      }
    }
    height += depth.get(entry.node.id)! * row + 14;
  }
  return { list, byId, children: nodes, width: width + 32, height: height + 3, trees: root.length };
}

export type Graph = ReturnType<typeof arrange>;

/** Iterative even on a very long chain. Only links to an earlier level
 * admitted by arrange() belong to the tree. */
export function pathTo(graph: Graph, id: string) {
  const path: Turn[] = [];
  let p = graph.byId.get(id);
  while (p) {
    path.push(p.node);
    p = p.level ? graph.byId.get(p.node.parentId!) : undefined;
  }
  return path.reverse();
}

export function fork(graph: Graph, first: string, second: string) {
  if (first === second) return null;
  const a = pathTo(graph, first),
    b = pathTo(graph, second);
  if (!a.length || !b.length) return null;
  let n = 0;
  while (n < a.length && n < b.length && a[n].id === b[n].id) n++;
  // The fork is the last shared question, not a semantic similarity.
  const side = (path: Turn[]) => ({ turn: path.at(-1)!, steps: path.length - n, via: path.slice(n, -1) });
  return { origin: n ? a[n - 1] : undefined, a: side(a), b: side(b) };
}
export type Pair = NonNullable<ReturnType<typeof fork>>;
