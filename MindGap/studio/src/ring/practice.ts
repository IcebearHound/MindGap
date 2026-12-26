import type { Lesson, Turn } from '../core/model.ts';
import { resolveCitation, sourceKey } from '../ui/citation.ts';
import { occupied, type Ring } from './queue.ts';
import { readExample } from './read.ts';

export function restore(lesson: Lesson, turn: Turn) {
  if (!/^队列推演(?: · |$)/.test(turn.mode) || turn.mode.includes('启发') || !turn.refs.length) return;
  const parent = lesson.history.find((t) => t.id === turn.parentId);
  const x = readExample(lesson, turn.question, parent?.question, turn.page);
  if (!x || x.refs.length !== turn.refs.length) return;
  if (
    !turn.refs.every(
      (r, i) => sourceKey(r) === sourceKey(x.refs[i]) && resolveCitation(lesson, r).state === 'found',
    )
  )
    return;
  return x.state;
}

// 先换成另一种状态。每轮集齐从空到满的所有长度，再挪动起点。
export function challenge(r: Ring, round: number) {
  const { size } = r;
  const current = occupied(r).length;
  const lengths = Array.from({ length: size }, (_, i) => (i + size - 1) % size);
  const order = [...lengths.filter((n) => n !== current), current];
  const count = order[round % size];
  const front = (r.front + Math.floor(round / size)) % size;
  const goal = count === size - 1 ? '队满' : count === 0 ? '队空' : '队里恰好有 ' + count + ' 项';
  return { size, front, count, goal };
}
