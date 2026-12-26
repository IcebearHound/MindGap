import type { Activity, Anchor, Cue, Slide, Turn } from './model.ts';
import '../../../lecture.js';
import '../../../tutor.js';
import '../../../schedule.js';
import '../../../sample.js';
declare global {
  interface Window {
    MGLecture: {
      align: (
        s: Slide[],
        c: Cue[],
        options: { duration: number; anchors: Record<string, number> },
      ) => Anchor[];
      pageAt: (t: Anchor[], time: number) => number;
      readTranscript: (file: File) => Promise<Cue[]>;
    };
    MGSchedule: { parse: (s: string) => Activity[]; exportEvents: (events: Activity[]) => string };
    MGTutor: {
      explain: (c: unknown) => string;
      supplement: (c: unknown) => string;
      daily: (c: unknown) => string;
      atlas: (items: Turn[], course: string) => string;
    };
    MGSample: { duration: number; cues: Cue[]; starts: number[]; peaks: number[] };
  }
}
export const lecture = window.MGLecture,
  schedule = window.MGSchedule,
  tutor = window.MGTutor;
export const sample = window.MGSample;
export { default as sampleAudio } from '../../../assets/lecture.wav';
