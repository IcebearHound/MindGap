import type { Cue, Lesson, Note } from '../core/model.ts';
import { chronology, originLabel, type Interval } from '../core/timeline.ts';
import { clamp } from '../core/time.ts';

type Scene = { at: number; key: string } & (
  { kind: 'page'; row: Interval } | { kind: 'cue'; cue: Cue } | { kind: 'note'; note: Note }
);

// Use the complete visit track, not the table of first visits. A teacher
// may return to an earlier slide while the same sentence is still audible.
export function around(l: Lesson, marker: Note) {
  const start = Math.max(0, marker.time - 10);
  const end = Math.min(l.duration, marker.time + 20);
  const events: Scene[] = [];
  for (const row of chronology(l)) {
    if (row.start >= end) break;
    if (row.index && row.start >= start)
      events.push({ kind: 'page', key: 'p' + row.index, at: row.start, row });
  }
  for (const [i, cue] of l.cues.entries()) {
    if (cue.start >= end) break;
    if (cue.end > start || cue.start >= start)
      events.push({ kind: 'cue', key: 'c' + i, at: Math.max(cue.start, start), cue });
  }
  for (const n of l.notes) {
    if (
      n.id !== marker.id &&
      n.time >= start &&
      (n.time < end || (n.time === l.duration && end === l.duration))
    )
      events.push({ kind: 'note', key: 'n' + n.id, at: n.time, note: n });
  }
  events.sort((a, b) => a.at - b.at);
  return { start, end, events };
}

export type SceneWindow = ReturnType<typeof around>;
export type { Scene };

// A paused clip at its right boundary shows its final page, not the
// first frame of the next clip. The actual timestamp remains untouched.
export function frameAt({ start, end }: SceneWindow, time: number) {
  return time >= end ? end - Math.min(0.000001, (end - start) / 2) : clamp(time, start, end);
}

export function placement(l: Lesson, row: Interval) {
  if (l.projection) return '翻页轨迹';
  return row.method === 'text' && row.confidence >= 0.55 ? '按文字推测' : originLabel(row);
}
