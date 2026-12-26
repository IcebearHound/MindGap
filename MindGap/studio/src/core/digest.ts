import { revisions, checkedSource } from './corrections.ts';
import type { Workspace, Journal, Source, Lesson, Note } from './model.ts';
import { dayOf, excerpt, eventEnd, sortEvents, shift } from './time.ts';
import { allCards } from './practice.ts';
import { pageOf } from './timeline.ts';
import {
  courseLabel,
  evidenceText,
  passed,
  records,
  resultLabel,
  support,
  type Answer,
  type DayRecord,
} from '../journal/evidence.ts';

// These three queues are mutable. A historical day has no reliable record
// of when an issue was marked solved or a card was last rescheduled.
export function liveQueues(w: Workspace, now = new Date()) {
  const day = dayOf(now);
  const issues = w.lessons.flatMap((l) =>
    l.notes
      .filter((n) => n.type === 'question' && !n.solved && n.created <= day && !n.sample)
      .map((n) => ({ l, n })),
  );
  const due = allCards(w.lessons).filter(({ c }) => c.due <= day && !c.sample && c.created <= day);
  const until = shift(day, 6);
  const near = sortEvents(
    w.events.filter((e) => !e.completed && !e.sample && e.date <= until && eventEnd(e) > +now),
  );
  return { issues, due, near };
}

export function dailyFacts(w: Workspace, day: string, now = new Date()) {
  const dayRecord = records(w, day, 1)[0];
  const queues = day === dayOf(now) ? liveQueues(w, now) : { issues: [], due: [], near: [] };
  return { ...dayRecord, ...queues };
}

export function recordName(l: Lesson, n: Note, day: string) {
  const { current, responses } = revisions(l);
  if (current.get(n.id)?.some((other) => other.created <= day)) return '原笔记 · 已订正';
  return responses.has(n.id) ? '我的订正' : n.response ? '我的作答' : '笔记';
}

// An archived journal is a snapshot. Filter its excerpts for a new model
// call without rewriting the saved record or inserting later corrections.
export function insightSources(w: Workspace, items: Source[]) {
  return items.filter((s) => {
    if (!s.note) return true;
    if (s.label.startsWith('原笔记 · 已订正')) return false;
    const l = w.lessons.find((x) => x.id === s.lesson);
    if (!l) return true;
    return ![...revisions(l).responses.values()].some((h) => {
      const original = checkedSource(h)!;
      return (
        original.note === s.note &&
        (original.quote === s.quote.trim() || excerpt(original.quote, 120) === s.quote.trim())
      );
    });
  });
}

function headline(
  d: DayRecord,
  mine: Answer[],
  focus: Answer | undefined,
  hasQuestion: boolean,
  revised: boolean,
) {
  if (focus?.sample) return '回看示例卡练习';
  if (focus?.form === 'cross' && passed(focus.a)) return '隔天换题，独立答对了';
  if (focus?.form === 'variant' && passed(focus.a)) return '换个问法，独立答对了';
  if (mine.some(({ a }) => support(a) === 'solution')) return '把答案放一边，再想一次';
  if (mine.some(({ a }) => support(a))) return '下次试试不看提示';
  if (hasQuestion) return '从课堂里的一个疑问说起';
  if (revised) return '把订正过的地方再讲一遍';
  if (d.questions.length) return '把提问变成自己的解释';
  if (d.notes.length) return '从课堂记录里找一个重点';
  return focus ? '回看这次练习' : '留给自己的一句话';
}

export function summarizeDay(d: DayRecord): Journal {
  const { day, notes, questions, attempts, counts: c } = d;
  // Include all actual answers in the totals, but lead with a personal
  // practice item even if the last thing opened was a sample.
  const mine = attempts.filter((x) => !x.sample);
  const focus =
    d.independent.find((x) => !x.sample && x.form === 'cross') ??
    d.independent.find((x) => !x.sample && x.form === 'variant') ??
    mine[0] ??
    attempts[0];
  const question = notes.find(({ n }) => n.type === 'question');
  const corrected = notes.find(({ l, n }) => revisions(l).responses.has(n.id));
  const title = headline(d, mine, focus, !!question, !!corrected);
  const story = [
    notes.length ? '记下 ' + notes.length + ' 条笔记' : '',
    questions.length ? '提出 ' + questions.length + ' 个问题' : '',
  ]
    .filter(Boolean)
    .join('，');
  const line = focus
    ? '「' + excerpt(focus.a.question, 60) + '」 · ' + resultLabel(focus)
    : question
      ? '疑问：' + excerpt(question.n.text, 90)
      : corrected
        ? '回忆「' +
          excerpt(corrected.l.slides[pageOf(corrected.l, corrected.n)]?.title || corrected.l.title, 42) +
          '」：哪一步容易弄错？你后来是怎么想的？'
        : questions.length
          ? '提问：' + excerpt(questions[0].h.question, 90)
          : notes.length
            ? '课堂摘记：' + excerpt(notes[0].n.text || notes[0].l.title, 90)
            : '';
  const items: Source[] = [
    ...attempts.slice(0, 6).map((x): Source => ({
      lesson: x.l.id,
      page: x.a.page,
      time: x.l.cards.find((c) => c.id === x.a.card)?.time || 0,
      kind: '课件',
      label: excerpt(resultLabel(x) + ' · ' + courseLabel(x.l), 180),
      quote: x.a.question,
    })),
    ...notes.slice(0, 6).map(({ n, l }): Source => ({
      lesson: l.id,
      page: pageOf(l, n),
      time: n.time,
      kind: '笔记',
      note: n.id,
      label: excerpt(recordName(l, n, day) + ' · ' + courseLabel(l), 180),
      quote: excerpt(n.text || l.title, 120),
    })),
    ...questions.slice(0, 6).map(({ h, l }): Source => ({
      lesson: l.id,
      page: h.page,
      time: h.time,
      kind: '课件',
      label: excerpt('提问 · ' + courseLabel(l), 180),
      quote: excerpt(h.question, 120),
    })),
  ];
  const text = [evidenceText(c, attempts) || (story ? story + '。' : ''), line].filter(Boolean).join('\n');
  return { day, title, text, items, model: '本机整理' };
}
export function digest(w: Workspace, day: string): Journal {
  return summarizeDay(records(w, day, 1)[0]);
}
