import type { Activity, Card, Lesson, Note, Turn, Workspace } from '../core/model.ts';
import { dateLabel, dayOf, eventStart } from '../core/time.ts';
import { revisions } from '../core/corrections.ts';
import { pageOf } from '../core/timeline.ts';
import { liveQueues } from '../core/digest.ts';
import { defaultDeck } from '../core/practice.ts';
import { support, type Answer, type DayRecord } from './evidence.ts';

export type Step = { title: string; why: string; event?: Activity } & (
  | { kind: 'practice'; l: Lesson; c: Card; source?: Answer }
  | { kind: 'note'; l: Lesson; n: Note; revised?: true }
  | { kind: 'page'; l: Lesson; page: number; source: Answer | Turn }
  | { kind: 'event'; event: Activity }
);

// A due date or an upcoming exam isn't a learning record. Keep the actual
// source of a recommendation, including repeat attempts with identical text.
export function sourceDay(step: Step) {
  if (step.kind === 'event') return;
  if (step.kind === 'note') return step.n.created;
  const s = step.source;
  return s && ('a' in s ? s.a.day : s.day);
}

export const when = (e: Activity, day: string) =>
  (e.date === day ? '今天' : dateLabel(e.date)) + ' ' + e.time + ' · ' + e.kind;
const related = (e: Activity, l: Lesson) =>
  e.lesson ? e.lesson === l.id : !!e.course.trim() && e.course.trim() === l.course.trim();

export function nextStep(w: Workspace, week: DayRecord[], now = new Date()): Step | undefined {
  const current = dayOf(now);
  if (week.at(-1)?.day !== current) return;
  const { issues, due, near } = liveQueues(w, now);
  const personal = defaultDeck(w.lessons) === '我的卡';
  const soon = near.find(
    (e) => e.kind !== '复习' && e.date <= current && eventStart(e) < +now + 60 * 60 * 1000,
  );
  if (soon)
    return {
      kind: 'event',
      event: soon,
      title: soon.title,
      why: soon.location || '查看时间、地点和准备事项。',
    };
  for (const review of near) {
    if (review.kind !== '复习' || !review.card || review.date !== current) continue;
    const l = w.lessons.find((l) => l.id === review.lesson);
    const c = l?.cards.find((c) => !c.archived && c.id === review.card);
    if (l && c && !(personal && c.sample))
      return { kind: 'practice', l, c, event: review, title: c.question, why: '这是你排在今天的复习。' };
  }
  const targets = near.filter((e) => e.kind === '考试' || e.kind === '实验' || e.kind === '复习');
  const records = week.slice().reverse();
  const seen = new Set<string>();
  const retries: Step[] = [];
  for (const source of records.flatMap((d) => d.attempts)) {
    const { l, a, sample } = source;
    if (personal && sample) continue;
    if (seen.has(a.card)) continue;
    seen.add(a.card);
    const help = support(a);
    if (a.correct && !help) continue;
    const c = l.cards.find((c) => c.id === a.card && !c.archived);
    if (!c) continue;
    const event = targets.find((e) => related(e, l));
    const why =
      help === 'solution'
        ? '上次对照了答案，先合上资料再试。'
        : help
          ? '上次看过提示，这次先独立想一遍。'
          : a.self
            ? '上次自评有遗漏，再试着复述一遍。'
            : '上次没有答对，重试时留意题目的条件。';
    retries.push({ kind: 'practice', l, c, source, title: a.question, why, event });
  }
  for (const event of targets) {
    const retry = retries.find((s) => s.event === event);
    if (retry) return retry;
    const issue = issues.find((x) => related(event, x.l));
    if (issue)
      return { kind: 'note', ...issue, event, title: issue.n.text, why: '这门课还有一个疑问，回原页核对。' };
    const card = due.find((x) => related(event, x.l));
    if (card)
      return {
        kind: 'practice',
        ...card,
        event,
        title: card.c.question,
        why: '这张卡已到期，先做一次回忆练习。',
      };
  }
  if (retries.length) return retries[0];
  if (issues.length)
    return {
      kind: 'note',
      ...issues[0],
      title: issues[0].n.text,
      why: '这个疑问还未解决，回到原页再想一次。',
    };
  if (due.length)
    return { kind: 'practice', ...due[0], title: due[0].c.question, why: '这张卡已到期，试着不看资料回答。' };
  const event = targets[0] ?? near[0];
  if (event) return { kind: 'event', title: event.title, event, why: '查看日程，给准备工作留出时间。' };
  for (const d of records) {
    const correction = d.notes.find(({ l, n }) => revisions(l).responses.has(n.id));
    if (correction) {
      const { l, n } = correction;
      return {
        kind: 'note',
        ...correction,
        revised: true,
        title: '「' + (l.slides[pageOf(l, n)]?.title || l.title) + '」中，哪一步需要改？',
        why: '先说一遍原因和改法，再对照你写的订正。',
      };
    }
    const note = d.notes.find(({ l, n }) => !revisions(l).current.has(n.id));
    if (note)
      return {
        kind: 'note',
        ...note,
        title: note.n.text || note.l.title,
        why: '尝试用自己的话复述，再与这条笔记核对。',
      };
    const question = d.questions[0];
    if (question)
      return {
        kind: 'page',
        l: question.l,
        page: question.h.page,
        source: question.h,
        title: question.h.question,
        why: '先回答曾经问过的问题，再回原页核对。',
      };
    const item = d.attempts.find((x) => !personal || !x.sample);
    if (item)
      return {
        kind: 'page',
        l: item.l,
        page: item.a.page,
        source: item,
        title: item.a.question,
        why: '试着解释答案的依据，再对照原页。',
      };
  }
}
