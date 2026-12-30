import type { Lesson } from '../core/model.ts';
import { segmentAt } from '../core/timeline.ts';
import { recordingSource } from '../core/recordingSource.ts';
import { encode } from '../handout/media.ts';
import { pcmSamples } from './clip.ts';
import { levels, passages, quietLead, nearest, extent, fillPauses, type Passage } from './segments.ts';

export async function tape(l: Lesson, from: number, to: number, signal: AbortSignal) {
  const file = await recordingSource(l, signal);
  const duration = (to - from) / 10;
  const wav = await encode(
    { kind: 'audio', file, duration, clips: [{ from: from / 10, to: to / 10, at: 0 }] },
    signal,
    () => {},
  );
  const pcm = pcmSamples(await wav.arrayBuffer());
  signal.throwIfAborted();
  return pcm;
}

export interface SelectionWindow {
  start: number;
  end: number;
  pcm: Int16Array;
  list: Passage[];
  at: number;
}
export async function near(
  l: Lesson,
  point: number,
  signal: AbortSignal,
  exact?: Passage,
  direction?: -1 | 1,
): Promise<SelectionWindow> {
  const max = Math.floor(l.duration * 10);
  const { start, end } = extent(point, max, direction, exact);
  const pcm = await tape(l, start, end, signal);
  const db = levels(Float32Array.from(pcm, (x) => x / 32768));
  const list = fillPauses(passages(db, start), start, end);
  for (const p of list) {
    const edge = Math.ceil(segmentAt(l, p.from / 10).end * 10);
    p.from = quietLead(p, edge, db, start);
  }
  const at = direction === 1 ? 0 : direction === -1 ? list.length - 1 : nearest(list, point);
  return { start, end, pcm, list, at };
}
