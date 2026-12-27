import { pathTo, type Graph, type TreePoint } from '../core/graph.ts';

// Keep the same question numbers while filtering. Two rails leave room for
// the text; the exact parent number also works beyond that or off screen.
export function indexTrails(graph: Graph) {
  const rows = new Map<string, { number: number; rails: TreePoint[] }>();
  const parents: TreePoint[] = [];
  for (const p of graph.list) {
    rows.set(p.node.id, { number: rows.size + 1, rails: parents.slice(0, p.level) });
    if (p.level < 2) parents[p.level] = p;
  }
  const number = (id: string) => rows.get(id)!.number;

  function trace(current: TreePoint) {
    const path = pathTo(graph, current.node.id).map((t) => t.id);
    return (p: TreePoint, filtered: boolean) => {
      const { number: n, rails } = rows.get(p.node.id)!;
      return {
        number: n,
        parent: p.level ? number(p.node.parentId!) : null,
        onPath: path[p.level] === p.node.id,
        // A search can remove intervening nodes. Never connect unrelated hits.
        branches: filtered
          ? []
          : rails.map((parent, depth) => {
              const id = parent.node.id;
              const last = number(graph.children.get(id)!.at(-1)!.node.id);
              const next = path[depth] === id && path[depth + 1];
              const turn = depth + 1 === p.level;
              const through = last > n;
              return {
                turn,
                through,
                activeTurn: turn && path[p.level] === p.node.id,
                activeLine: through && !!next && n < number(next),
              };
            }),
      };
    };
  }
  return trace;
}

export type Trace = ReturnType<ReturnType<typeof indexTrails>>;
