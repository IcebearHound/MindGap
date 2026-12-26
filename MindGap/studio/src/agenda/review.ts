import {
  uid,
  type Activity,
  type Lesson,
  type Attempt,
  type Card,
  type Note,
  type Workspace,
} from '../core/model.ts';
import { dayDiff, dayOf, excerpt, dateLabel, eventStart, eventEnd, sortEvents } from '../core/time.ts';
import { pageOf } from '../core/timeline.ts';
import { fitSessions, slotEnd, validateTime, type Slot } from './slots.ts';

type Source = Pick<Workspace, 'lessons' | 'events'>;
export type Topic = {
  key: string;
  lesson: string;
  section: string;
  page: number;
  card?: string;
  title: string;
  reason: string;
  rank: number;
  due: string;
};
export type Session = Topic & Slot;

// An explicitly associated class wins. Without one, only match a complete
// course name; a title fragment is not evidence of what the exam covers.
export function reviewCourses(exam: Activity, lessons: Lesson[]) {
  const groups = new Map<string, Lesson[]>();
  for (const l of lessons) {
    const name = l.course.trim() || l.title;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(l);
  }
  const linked = lessons.find((l) => l.id === exam.lesson);
  const selected = linked ? linked.course.trim() || linked.title : exam.course.trim();
  const initial = groups.get(selected)?.filter((l) => l.id === exam.lesson || !l.sample || exam.sample);
  return { groups, course: initial?.length ? selected : '', selected: initial?.map((l) => l.id) ?? [] };
}

export const canPrepare = (e: Activity, now = Date.now()) =>
  (e.kind === '考试' || e.kind === '实验') && !e.completed && eventStart(e) > now;

function latestAttempts(l: Lesson) {
  const last = new Map<string, Attempt>();
  for (const a of l.attempts) {
    const prev = last.get(a.card);
    if (!prev || a.answerAt >= prev.answerAt) last.set(a.card, a);
  }
  return last;
}

function dueLabel(due: string, day: string) {
  const delta = dayDiff(day, due);
  return delta > 0 ? '逾期 ' + delta + ' 天' : delta === 0 ? '今天到期' : dateLabel(due) + '到期';
}

// Group by the original page rather than the number of clicks or attempts.
// The rank is an ordering rule, not a prediction of a grade or mastery.
function topics(l: Lesson, exam: Activity, day: string) {
  const latest = latestAttempts(l);
  const questions = new Map<number, Note[]>();
  for (const note of l.notes) {
    if (note.type !== 'question' || note.solved || !note.text.trim()) continue;
    const page = pageOf(l, note);
    if (!questions.has(page)) questions.set(page, []);
    questions.get(page)!.push(note);
  }
  const pages = new Map<number, Topic>();
  function candidate(page: number, card?: Card) {
    const notes = questions.get(page) ?? [];
    const last = card && latest.get(card.id);
    const wrong = last && !last.correct;
    const hinted = last?.correct && last.hint;
    const passed = last?.correct && !last.self && !last.hint;
    const recent = passed && dayDiff(day, last.day) >= 0 && dayDiff(day, last.day) < 7;
    const open = notes.length > 0;
    const due = card && card.due <= exam.date;
    if (!l.slides[page] || (!wrong && !hinted && !open && !due)) return;
    // Do not turn a distant unrelated card into a retest for a question
    // just because the two happen to be on the same slide.
    if (card && !wrong && !hinted && !due && !notes.some((n) => n.id === card.note)) return;
    const why: string[] = card?.sample ? ['示例卡'] : [];
    if (wrong) why.push(last.self ? '上次自评有遗漏' : '上次未答对');
    else if (hinted) why.push('上次借助了提示');
    if (open) why.push(notes.length + ' 条未解疑问');
    if (passed) why.push(dateLabel(last.day) + '独立答对');
    else if (last?.self && !wrong && !hinted) why.push('上次为自评');
    if (due) why.push(dueLabel(card.due, day));
    const linked = card?.note && notes.some((n) => n.id === card.note);
    const rank = wrong ? 0 : hinted ? 1 : linked ? 2 : !card ? 3 : recent ? 6 : card.due <= day ? 4 : 5;
    const old = pages.get(page);
    if (old && (old.rank < rank || (old.rank === rank && old.due <= (card?.due ?? day)))) return;
    pages.set(page, {
      key: 'prep:' + exam.id + ':' + l.id + ':' + page,
      lesson: l.id,
      page,
      section: excerpt(l.title, 72),
      card: card?.id,
      title: excerpt(card?.question || notes[0]?.text || l.slides[page].title, 95),
      due: rank < 4 ? day : (card?.due ?? day),
      reason: why.join(' · '),
      rank,
    });
  }
  for (const c of l.cards) if (!c.archived) candidate(c.page, c);
  for (const p of questions.keys()) candidate(p);
  return [...pages.values()];
}

export function reviewPlan(w: Source, exam: Activity, ids: string[], now = new Date()) {
  const selected = new Set(ids);
  const lessons = w.lessons.filter((l) => selected.has(l.id));
  const items = lessons
    .flatMap((l) => topics(l, exam, dayOf(now)))
    .sort((a, b) => a.rank - b.rank || a.due.localeCompare(b.due) || a.page - b.page);
  const keys = new Map<string, Activity>();
  const existing = new Set<Activity>();
  const examTime = eventStart(exam);
  for (const event of w.events) {
    if (event.kind !== '复习' || !event.lesson || !selected.has(event.lesson)) continue;
    if (event.externalId?.startsWith('prep:' + exam.id + ':')) {
      keys.set(event.externalId, event);
      existing.add(event);
    }
    if (!event.completed && eventStart(event) < examTime && eventEnd(event) > now.getTime()) {
      if (event.page != null) keys.set(event.lesson + ':' + event.page, event);
      if (event.card) keys.set('card:' + event.card, event);
    }
  }
  const candidates = items.filter((item) => {
    const match =
      keys.get(item.key) ??
      keys.get(item.lesson + ':' + item.page) ??
      (item.card && keys.get('card:' + item.card));
    if (match) {
      existing.add(match);
      return false;
    }
    return true;
  });
  const slots = canPrepare(exam, +now) ? fitSessions(exam, w.events, candidates.slice(0, 4), now) : [];
  const drafts: Session[] = slots.map((slot, i) => ({ ...candidates[i], ...slot }));
  return { drafts, existing: sortEvents([...existing]), candidates };
}

// Resolve again against the live workspace at confirmation. In particular,
// never commit an automatically replaced topic or a stale time slot.
export function confirmedReviews(
  w: Source,
  exam: Activity,
  ids: string[],
  chosen: Session[],
  now = new Date(),
) {
  const active = w.events.find((x) => x.id === exam.id);
  if (
    !active ||
    !canPrepare(active, +now) ||
    eventStart(active) !== eventStart(exam) ||
    active.kind !== exam.kind
  )
    throw Error('考试或实验时间有变化，请重新打开安排。');
  if (!chosen.length) throw Error('至少选择一段复习。');
  const { candidates } = reviewPlan(w, active, ids, now);
  const available = new Map(candidates.map((item) => [item.key, item]));
  const events: Activity[] = [];
  for (const [i, session] of chosen.entries()) {
    const topic = available.get(session.key);
    const lesson = topic && w.lessons.find((l) => l.id === topic.lesson);
    if (
      !topic ||
      !lesson ||
      topic.card !== session.card ||
      topic.title !== session.title ||
      topic.reason !== session.reason
    )
      throw Error('复习记录或日程有变化，请重新核对安排。');
    available.delete(session.key);
    const problem = validateTime(session, active, w.events, chosen.slice(0, i), now);
    if (problem) throw Error(problem);
    const page = 'P' + (topic.page + 1);
    events.push({
      id: uid(),
      externalId: topic.key,
      kind: '复习',
      date: session.date,
      time: session.time,
      end: slotEnd(session),
      title: page + ' · ' + topic.title,
      detail:
        '准备「' +
        excerpt(active.title, 110) +
        '」\n' +
        topic.section +
        ' · ' +
        page +
        '\n' +
        dateLabel(dayOf(now)) +
        ' 安排：' +
        topic.reason,
      course: lesson.course,
      lesson: lesson.id,
      page: topic.page,
      card: topic.card,
      location: '',
      ...(active.sample ? { sample: true } : {}),
    });
  }
  return sortEvents(events);
}
