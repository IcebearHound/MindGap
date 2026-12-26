import type { Graph, TreePoint } from '../core/graph.ts';
import { col, row } from '../core/graph.ts';

export type View = { x: number; y: number; width: number; height: number };
export const smallSet = 64;

/** Preserve uncluttered curves in a small conversation. In large forests a
 * shared bus replaces long fan-outs: a 5000-way fork thousands of pixels
 * above/below the viewport can cross it in a single clipped line. */
export function windowTree(g: Graph, view: View, trail: ReadonlySet<string>, focus: string) {
  const all = g.list.length <= smallSet;
  const x = all ? 0 : Math.max(0, view.x - col);
  const y = all ? 0 : Math.max(0, view.y - 2 * row);
  const right = all ? g.width : Math.min(g.width, view.x + view.width + col);
  const bottom = all ? g.height : Math.min(g.height, view.y + view.height + 2 * row);
  const nodes: TreePoint[] = [];
  const base: string[] = [],
    active: string[] = [];
  for (const p of g.list) {
    const here = p.x + 210 >= x && p.x <= right && p.y + 92 >= y && p.y <= bottom;
    if (here || p.node.id === focus) nodes.push(p);
    const parentId = p.node.parentId;
    if (!p.level || !parentId || p.x < x || p.x - col + 210 > right) continue;
    const end = p.y + 46;
    const parent = g.byId.get(parentId)!;
    const left = parent.x + 210,
      start = parent.y + 46;
    const onPath = trail.has(p.node.id);
    const paint = onPath ? active : base;
    if (all) {
      paint.push(`M${left} ${start}C${left + 40} ${start} ${p.x - 40} ${end} ${p.x} ${end}`);
      continue;
    }
    const mid = (left + p.x) / 2;
    if (end >= y && end <= bottom) paint.push(`M${mid} ${end}H${p.x}`);
    const siblings = g.children.get(parentId)!;
    function spine(lines: string[], low: number, high: number) {
      if (high >= y && low <= bottom) lines.push(`M${mid} ${Math.max(low, y)}V${Math.min(high, bottom)}`);
      if (start >= y && start <= bottom) lines.push(`M${left} ${start}H${mid}`);
    }
    if (siblings[0] === p)
      spine(base, Math.min(start, siblings[0].y + 46), Math.max(start, siblings.at(-1)!.y + 46));
    if (onPath) spine(active, Math.min(start, end), Math.max(start, end));
  }
  return {
    nodes,
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, bottom - y),
    base: base.join(''),
    active: active.join(''),
  };
}

// One row of tab focus is retained even after scrolling away.
export function rowIndices(length: number, height: number, view: View, focus: number) {
  if (length <= smallSet) return Array.from({ length }, (_, i) => i);
  const start = Math.max(0, Math.floor(view.y / height) - 5);
  const end = Math.min(length, Math.ceil((view.y + view.height) / height) + 5);
  const rows: number[] = [];
  if (focus >= 0 && focus < start && focus < length) rows.push(focus);
  for (let i = start; i < end; i++) rows.push(i);
  if (focus >= end && focus < length) rows.push(focus);
  return rows;
}

// CSS centers a board smaller than its scroller with auto margins.
function margin(size: number, canvas: number, scale: number) {
  return Math.max(0, (size - canvas * scale) / 2);
}
export function anchorAt(scroll: number, pos: number, size: number, canvas: number, scale: number) {
  return (scroll + pos - margin(size, canvas, scale)) / scale;
}
export function scrollAt(anchor: number, pos: number, size: number, canvas: number, scale: number) {
  return Math.max(0, Math.min(canvas * scale - size, anchor * scale + margin(size, canvas, scale) - pos));
}
