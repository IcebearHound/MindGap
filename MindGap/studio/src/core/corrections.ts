import type { Lesson, Note, Turn } from './model.ts';

// A correction is a personal response to a check, not a replacement for
// the notebook. The original wording on that turn is a point-in-time copy.
export function checkedSource(turn?: Turn) {
  const first = turn?.refs[0];
  if (
    turn &&
    /^笔记核对(?: · |$)/.test(turn.mode) &&
    first?.kind === '笔记' &&
    first.note &&
    (!turn.note || turn.note === first.note) &&
    first.quote.trim()
  )
    return first;
}

type Revisions = {
  // Corrections keep their link to the question after an edit to the note.
  responses: Map<string, Turn>;
  // Only the exact old text is marked superseded. An edit can be checked anew.
  current: Map<string, Note[]>;
};
const cache = new WeakMap<Lesson['notes'], Revisions & { history: Turn[]; count: number }>();
export function revisions(l: Lesson): Revisions {
  const existing = cache.get(l.notes);
  if (existing && existing.history === l.history && existing.count === l.notes.length + l.history.length)
    return existing;
  const current = new Map<string, Note[]>(),
    responses = new Map<string, Turn>();
  const checks = new Map<string, Turn>();
  for (const h of l.history) if (checkedSource(h)) checks.set(h.id, h);
  if (checks.size) {
    const notes = new Map(l.notes.map((n) => [n.id, n]));
    for (const n of l.notes) {
      if (n.type !== 'recall' || !n.response) continue;
      const h = checks.get(n.response.turn);
      if (!h || n.response.question !== h.question) continue;
      const source = checkedSource(h)!;
      if (source.lesson !== l.id || !source.note || source.note === n.id) continue;
      responses.set(n.id, h);
      const original = notes.get(source.note);
      if (
        original?.type !== 'note' ||
        source.quote !== original.text.trim() ||
        !n.text.trim() ||
        n.text.trim() === source.quote
      )
        continue;
      const list = current.get(source.note) ?? [];
      list.push(n);
      current.set(source.note, list);
    }
  }
  const result = { history: l.history, current, responses, count: l.notes.length + l.history.length };
  // Published lesson snapshots are immutable; edits replace the list.
  cache.set(l.notes, result);
  return result;
}
