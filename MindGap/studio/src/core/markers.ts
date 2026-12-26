import { type Lesson, type Note, uid } from './model.ts';
import { intervalFor } from './timeline.ts';
import { today } from './time.ts';

export type MarkerKind = 'question' | 'keypoint';

// Sample immediately, before a paired-device confirmation can move the clock.
export function makeMarker(
  lesson: Lesson,
  place: { page: number; time: number },
  recording: boolean,
  kind: MarkerKind,
): Note {
  const { page, time } = place;
  const question = kind === 'question';
  const start = recording
    ? (lesson.projection?.at(-1)?.start ?? lesson.anchors[page] ?? 0)
    : (intervalFor(lesson, page, time)?.start ?? time);
  return {
    id: uid(),
    type: question ? 'question' : 'note',
    text: (question ? '没跟上：' : '重点：') + lesson.slides[page].title,
    time: question && (lesson.audio || recording) ? Math.min(time, Math.max(start, time - 4)) : time,
    star: !question,
    created: today(),
    updated: Date.now(),
    pinnedPage: page,
  };
}
