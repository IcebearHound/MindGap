import type { Lesson, Source } from '../core/model.ts';
import { originLabel, timeline } from '../core/timeline.ts';
import { precise } from '../core/time.ts';
import { citationTime, resolveCitation, sourceKey } from '../ui/citation.ts';

export function location(l: Lesson, s: Source) {
  const page = s.kind + ' · P' + (s.page + 1);
  if (s.kind !== '课件') return page + ' · ' + precise(s.time);
  if (!citationTime(l, s)) return page;
  return page + ' · 页首 ' + precise(s.time) + '（' + originLabel(timeline(l)[s.page]) + '）';
}

// Only unique, literal hits in their own field are eligible. The selected
// object is immutable in the vault; keep that owner, not the whole library.
function resolve(lessons: Lesson[], s: Source) {
  const lesson = lessons.find((l) => l.id === s.lesson);
  const result = resolveCitation(lesson, s);
  if (result.state !== 'found') return result.message;
  if (!lesson || (s.kind === '课件' && timeline(lesson)[s.page].start !== s.time))
    return '课件的时间位置已变化。';
  const owner =
    s.kind === '转写'
      ? lesson.cues.find((c) => c.start === s.time && c.text.includes(result.match.quote))
      : s.note
        ? lesson.notes.find((n) => n.id === s.note)
        : lesson.slides[s.page];
  if (!owner) return '这处原文已移除。';
  return { lesson, result, owner };
}

export function selectExcerpt(lessons: Lesson[], source: Source) {
  const found = resolve(lessons, source);
  if (typeof found === 'string') throw Error(found);
  const { lesson, owner, result } = found;
  return {
    source,
    owner,
    title: lesson.title,
    course: lesson.course,
    date: lesson.date,
    deck: lesson.deck,
    audio: lesson.audio,
    where: location(lesson, source),
    warning: result.message,
  };
}
export type Excerpt = ReturnType<typeof selectExcerpt>;
export type Selection = [Excerpt?, Excerpt?];
export type Pair = [Excerpt, Excerpt];

export function verify(lessons: Lesson[], chosen: Excerpt) {
  const found = resolve(lessons, chosen.source);
  if (typeof found === 'string') return found;
  const { lesson, owner } = found;
  if (
    owner !== chosen.owner ||
    lesson.deck !== chosen.deck ||
    lesson.audio !== chosen.audio ||
    lesson.course !== chosen.course ||
    lesson.title !== chosen.title ||
    lesson.date !== chosen.date ||
    location(lesson, chosen.source) !== chosen.where
  )
    return '原文或出处已变化，请重新选择。';
  return found;
}

export function include(selected: Selection, next: Excerpt): Selection {
  if (selected.some((e) => e && sourceKey(e.source) === sourceKey(next.source))) return selected;
  if (!selected[0]) return [next, selected[1]];
  if (!selected[1]) return [selected[0], next];
  return selected;
}

export function copyText(lessons: Lesson[], pair: Pair) {
  return pair
    .map((pick, i) => {
      const status = verify(lessons, pick);
      if (typeof status === 'string') throw Error(status);
      const from = [pick.course, pick.title, pick.date, pick.where].filter(Boolean).join(' · ');
      return (i ? 'B' : 'A') + '｜' + from + '\n' + pick.source.quote;
    })
    .join('\n\n');
}
