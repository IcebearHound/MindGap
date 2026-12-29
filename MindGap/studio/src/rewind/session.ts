import type { Cue, Lesson, Note, Source } from '../core/model.ts';
import { uid } from '../core/model.ts';
import { pageOf, segmentAt } from '../core/timeline.ts';
import { clamp, excerpt, today } from '../core/time.ts';

// A session keeps identities, never a copy of a lesson. Editing a note or
// resolving it halfway through must not move the other stops under the learner.
export type Stop = { lesson: string; note: string };
export type StopView = { l: Lesson; n: Note };
export const keyOf = ({ lesson, note }: Stop) => JSON.stringify([lesson, note]);

export function stops(lessons: Lesson[], sample: boolean, start?: Stop, scope?: Stop[]) {
  const allowed = scope && new Set(scope.map(keyOf));
  const groups = [];
  for (const l of lessons) {
    const rows = l.notes.filter(
      (n) =>
        n.type === 'question' &&
        !!n.sample === sample &&
        (!allowed || allowed.has(keyOf({ lesson: l.id, note: n.id }))) &&
        (!n.solved || (l.id === start?.lesson && n.id === start.note)),
    );
    if (!rows.length) continue;
    const recent = rows.reduce((max, n) => Math.max(max, n.updated), 0);
    rows.sort((a, b) => a.time - b.time || a.updated - b.updated);
    groups.push({ l, rows, recent });
  }
  groups.sort((a, b) => b.recent - a.recent);
  const result = groups.flatMap(({ l, rows }) => rows.map((n) => ({ lesson: l.id, note: n.id })));
  const at = start ? result.findIndex((s) => keyOf(s) === keyOf(start)) : -1;
  return at > 0 ? [...result.slice(at), ...result.slice(0, at)] : result;
}

// Only offer the example in a demo-only library. A personal question on a
// bundled lecture is still the learner's own question.
export function nextSession(lessons: Lesson[]) {
  let own = 0;
  let demo = 0;
  for (const l of lessons) {
    for (const n of l.notes) {
      if (n.type !== 'question' || n.solved) continue;
      if (n.sample) demo++;
      else own++;
    }
  }
  return own || !demo || lessons.some((l) => !l.sample)
    ? { count: own, sample: false }
    : { count: demo, sample: true };
}

export function sessionViews(lessons: Lesson[], order: Stop[], sample: boolean) {
  const wanted = new Set(order.map(keyOf));
  const found = new Map<string, StopView>();
  for (const l of lessons) {
    for (const n of l.notes) {
      if (n.type !== 'question' || !!n.sample !== sample) continue;
      const key = keyOf({ lesson: l.id, note: n.id });
      if (wanted.has(key)) found.set(key, { l, n });
    }
  }
  return order.flatMap((s) => found.get(keyOf(s)) ?? []);
}

export function promptFor(l: Lesson, n: Note) {
  const page = l.slides[pageOf(l, n)];
  const title = page.title.trim() || '这一页讲了什么？';
  const marker = '没跟上：' + page.title;
  if (n.text === marker) return title;
  if (n.text.startsWith(marker + '\n')) return n.text.slice(marker.length).trim() || title;
  return n.text.trim() || title;
}

export type Snippet = { start: number; end: number; cue: Cue };
export type Passage = { start: number; end: number; lines: Snippet[]; page: number; mark: number };

// Use tenths of a second for the two range inputs. Round inwards at both
// edges so a selection never plays a syllable from a neighbouring visit.
export type Cut = { from: number; to: number };
export function boundsOf({ start, end }: Pick<Passage, 'start' | 'end'>) {
  return { from: Math.ceil(start * 10), to: Math.floor(end * 10) };
}
export function selectCut(bounds: Cut, at: number): Cut | undefined {
  if (bounds.to - bounds.from < 4) return;
  const from = clamp(Math.round(at * 10), bounds.from, Math.max(bounds.from, bounds.to - 10));
  return { from, to: Math.min(bounds.to, from + 40) };
}
export function moveEdge(bounds: Cut, cut: Cut, side: keyof Cut, tick: number): Cut {
  return side === 'from'
    ? { from: clamp(tick, bounds.from, cut.to - 4), to: cut.to }
    : { from: cut.from, to: clamp(tick, cut.from + 4, bounds.to) };
}

// Include the start of the sentence, not just the instant the flag was
// pressed. Respect a return visit to a slide. Never label a conflicting
// recording with the pinned page's title, even if a caption spans both.
export function passage(l: Lesson, n: Note): Passage | undefined {
  if ((!l.audio && !l.cues.length) || !l.duration || n.time > l.duration) return;
  const mark = n.time;
  const row = segmentAt(l, mark);
  const lead = Math.max(0, mark - 8, row.start);
  const tail = Math.min(l.duration, mark + 18, row.end);
  let start = Math.max(lead, mark - 5);
  let end = Math.min(tail, mark + 12);
  if (tail <= lead) return;
  const cues: Cue[] = [];
  for (const cue of l.cues) {
    if (cue.start >= tail) break;
    if (cue.end <= lead || cue.end <= cue.start || !cue.text.trim()) continue;
    cues.push(cue);
  }
  // Snap nearby boundaries so the learner hears whole sentences where possible.
  for (const cue of cues) {
    if (cue.start <= start && cue.end > start) start = Math.max(lead, cue.start);
    if (cue.start < end && cue.end > end) end = Math.min(tail, cue.end);
  }
  const lines = cues.flatMap((cue) =>
    cue.start < end && cue.end > start
      ? [{ cue, start: Math.max(start, cue.start), end: Math.min(end, cue.end) }]
      : [],
  );
  return { start, end, mark, page: row.page, lines };
}

export function activeLine(lines: Snippet[], at: number) {
  // In a silence, or with simultaneous captions, there's no one line to loop.
  let index = -1;
  for (const [i, line] of lines.entries()) {
    if (line.start > at) break;
    if (at >= line.end) continue;
    if (index !== -1) return -1;
    index = i;
  }
  return index;
}

export function linkedRecall(l: Lesson, n: Note) {
  return l.notes
    .filter(
      (r) =>
        r.type === 'recall' && r.refs?.some((s) => s.kind === '笔记' && s.lesson === l.id && s.note === n.id),
    )
    .sort((a, b) => b.updated - a.updated)[0];
}

// One atomic mutation. A fresh session adds a new reflection, preserving
// previous attempts. A second save in the same session edits just that one.
export function saveReflection(l: Lesson, n: Note, text: string, saved?: Note) {
  const body = text.trim();
  if (!body || body.length > 6000) throw Error('请用 1 到 6000 字写下自己的理解。');
  const page = pageOf(l, n);
  if (saved) {
    const original = l.notes.find((r) => r.id === saved.id);
    if (
      !original ||
      original.type !== 'recall' ||
      original.text !== saved.text ||
      original.updated !== saved.updated ||
      !original.refs?.some((s) => s.kind === '笔记' && s.note === n.id && s.lesson === l.id)
    )
      throw Error('笔记已变化，请先核对后再保存。');
    original.text = body;
    original.updated = Date.now();
    return original.id;
  }
  const source: Source = {
    kind: '笔记',
    label: '复盘时的疑问',
    lesson: l.id,
    note: n.id,
    quote: excerpt(n.text, 1200),
    page,
    time: n.time,
  };
  const entry: Note = {
    id: uid(),
    type: 'recall',
    text: body,
    star: false,
    created: today(),
    updated: Date.now(),
    pinnedPage: page,
    time: n.time,
    refs: [source],
  };
  l.notes.push(entry);
  return entry.id;
}
