import type { Cue, Lesson } from '../core/model.ts';
import { segmentsOf } from '../core/timeline.ts';

// The photo tells us a page, never a second. Offer the starts that actually
// lie in each visit to it, with that visit's boundary as a separate choice.
export type PhotoPoint = { time: number; visit: number; cue?: Cue };
export function photoPoints(l: Lesson, page: number) {
  const points: PhotoPoint[] = [];
  let i = 0;
  for (const [visit, span] of segmentsOf(l, page).entries()) {
    if (span.end <= span.start) continue;
    while (i < l.cues.length && l.cues[i].start < span.start) i++;
    if (l.cues[i]?.start !== span.start) points.push({ time: span.start, visit });
    // A sentence that starts on the preceding page is not a timestamp on
    // this page. Do not move it or include the next page's first sentence.
    while (i < l.cues.length && l.cues[i].start < span.end) {
      const cue = l.cues[i++];
      points.push({ time: cue.start, visit, cue });
    }
  }
  return points;
}
export function sameTimeline(old: Lesson, l: Lesson) {
  return (
    old.deck === l.deck &&
    old.slides === l.slides &&
    old.audio === l.audio &&
    old.cues === l.cues &&
    old.duration === l.duration &&
    old.anchors === l.anchors &&
    old.projection === l.projection
  );
}
