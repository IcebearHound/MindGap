import type { Anchor, Cue, Lesson, Note } from '../core/model.ts';
import { clamp, parseTime } from '../core/time.ts';
import { anchorAt, pageOf, timeline } from '../core/timeline.ts';

export const needsCheck = (row: Anchor) =>
  row.method !== 'manual' && (row.method === 'estimate' || row.confidence < 0.55);

export function nextCheck(rows: Anchor[], page: number) {
  for (let step = 1; step < rows.length; step++) {
    const i = (page + step) % rows.length;
    if (needsCheck(rows[i])) return i;
  }
}

// Centre on the closest sentence start, not just sentences already assigned
// to this slide. Keep one line of context when paging in either direction.
export function cueWindow(cues: Cue[], time: number, offset?: number) {
  const size = 5;
  let lo = 0,
    hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].start < time) lo = mid + 1;
    else hi = mid;
  }
  if (lo && (lo === cues.length || time - cues[lo - 1].start < cues[lo].start - time)) lo--;
  const last = Math.max(0, cues.length - size);
  const first = clamp(offset ?? lo - Math.floor(size / 2), 0, last);
  const end = Math.min(first + size, cues.length);
  return {
    first,
    end,
    previous: Math.max(first - size + 1, 0),
    next: Math.min(first + size - 1, last),
    away: cues.length > 0 && (lo < first || lo >= end),
  };
}

// A picked cue can have sub-millisecond precision. Only parse a time if
// the learner actually typed it. Undefined means remove this one pin.
export type Draft = number | string | undefined;
export type Move = { note: Note; from: number; to: number };

export function previewAnchor(l: Lesson, page: number, draft: Draft) {
  const start = typeof draft === 'string' ? parseTime(draft) : draft;
  // timeline caches by slide-array identity. Keep the proposed index separate
  // so comparing every note doesn't repeatedly evict the live alignment.
  const proposed = { ...l, slides: l.slides.slice() };
  proposed.anchors = anchorAt(proposed, page, start);
  const rows = timeline(proposed);
  const prior = timeline(l);
  const others = rows.filter((r, i) => i !== page && r.start !== prior[i].start).length;
  const moves: Move[] = [];
  let locked = 0;
  for (const note of l.notes) {
    if (note.pinnedPage != null) {
      locked++;
      continue;
    }
    const from = pageOf(l, note);
    const to = pageOf(proposed, note);
    if (from !== to) moves.push({ note, from, to });
  }
  moves.sort((a, b) => a.note.time - b.note.time);
  return { proposed, start: rows[page].start, others, locked, moves, next: nextCheck(rows, page) };
}

export type Preview = ReturnType<typeof previewAnchor>;

export function checkSource(source: Lesson, latest: Lesson) {
  if (
    source.anchors !== latest.anchors ||
    source.slides !== latest.slides ||
    source.cues !== latest.cues ||
    source.duration !== latest.duration ||
    source.audio !== latest.audio ||
    source.notes !== latest.notes ||
    source.projection !== latest.projection
  )
    throw Error('课堂资料已更新，请重新打开校正窗口核对变动。');
}
