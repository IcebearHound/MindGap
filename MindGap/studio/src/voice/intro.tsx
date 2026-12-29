import { ArrowRight, AudioLines } from 'lucide-react';
import { isDemoAudio, type Lesson, type Note } from '../core/model.ts';
import { pause } from '../core/media.ts';
import { sheet } from '../core/navigation.ts';
import { onDemand } from '../ui/onDemand.tsx';

const FirstCard = onDemand(() => import('./Trial.tsx'));

// Never insert another demo into a personal notebook, or ask someone
// to resume a fictional class as if they had already studied it.
export function exampleQuestion(l: Lesson) {
  if (l.id !== 'demo-sql' || !isDemoAudio(l)) return;
  return l.notes.find((n) => n.type === 'question' && n.sample && n.time === 48 && !n.solved);
}
export function untouched(lessons: Lesson[]) {
  return lessons.every(
    (l) =>
      l.sample &&
      !l.attempts.length &&
      !l.files.length &&
      l.notes.every((n) => n.sample) &&
      l.cards.every((c) => c.sample) &&
      l.history.every((h) => h.sample && !h.help),
  );
}
export function tryCard(l: Lesson, n: Note) {
  pause();
  sheet('试一张原声卡', <FirstCard id={l.id} note={n.id} />, 'm');
}
export function Invitation({ l, n }: { l: Lesson; n: Note }) {
  return (
    <button type="button" className="voice-trial-open" aria-haspopup="dialog" onClick={() => tryCard(l, n)}>
      <span>
        <AudioLines size={19} />
        <b>第 48 秒</b>
      </span>
      <span>没选课，也会被数进去吗？</span>
      <strong>
        试原声卡
        <ArrowRight size={16} />
      </strong>
    </button>
  );
}
