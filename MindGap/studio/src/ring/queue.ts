/** 留一格的循环队列：front 是待读位置，rear 是待写位置。 */
export type Ring = { size: number; front: number; rear: number };
export type Item = { slot: number; name: string };
export type Board = Ring & { items: Item[] };

export const next = (n: number, size: number) => (n + 1) % size;

export function occupied({ front, rear, size }: Ring) {
  const length = (rear - front + size) % size;
  return Array.from({ length }, (_, i) => (front + i) % size);
}

export function status({ front, rear, size }: Ring) {
  if (front === rear) return '队空';
  return next(rear, size) === front ? '队满' : '非空且未满';
}

export type Action = { op: '入队' | '出队'; name: string };
export type Step = Action & { slot: number; after: Board };

// 转写描述的是成功的动作。空队出队、满队入队或叫错队头说明题设有冲突，不能直接跳过。
export function advance(board: Board, action: Action): Step | undefined {
  const { size, front, rear, items } = board;
  const { op, name } = action;
  if (op === '入队') {
    if (!name || status(board) === '队满') return;
    const after = { size, front, rear: next(rear, size), items: [...items, { name, slot: rear }] };
    return { op, name, slot: rear, after };
  }
  if (!items.length || (name && items[0].name !== name)) return;
  const after = { size, front: next(front, size), rear, items: items.slice(1) };
  return { op, name: items[0].name, slot: front, after };
}
