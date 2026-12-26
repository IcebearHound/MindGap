import type { Attempt, Journal, Lesson, Note, Turn, Workspace } from '../core/model.ts';
import { sampleCardIds } from '../core/practice.ts';
import { shift } from '../core/time.ts';

export type Counts = NonNullable<Journal['snapshot']>;
type Form = 'first' | 'repeat' | 'variant' | 'cross';
export type Answer = { l: Lesson; a: Attempt; sample?: boolean; form?: Form; prior?: Attempt };
export type DayRecord = {
  day: string;
  notes: { l: Lesson; n: Note }[];
  questions: { l: Lesson; h: Turn }[];
  attempts: Answer[];
  independent: Answer[];
  counts: Counts;
};

export const forms: Record<Form, string> = {
  first: '首次',
  repeat: '原题',
  variant: '同日变式',
  cross: '跨日变式',
};
export const support = (a: Attempt) => a.support || (a.hint ? 'hint' : undefined);
export const passed = (a: Attempt) => !a.self && !support(a) && a.correct;
export const successes = (s: Counts) => s.first + s.repeat + s.variant + s.cross;
export const activity = (s: Counts) => s.notes + s.questions + s.attempts;
export const courseLabel = (l: Lesson) => (l.sample ? '示例课 · ' : '') + (l.course || l.title);

export function resultLabel({ a, form, sample }: Answer) {
  const help = support(a);
  const how = help === 'solution' ? '对照答案' : help ? '看提示' : a.self ? '自评' : '无提示';
  const outcome = a.self ? (a.correct ? '通过' : '有遗漏') : a.correct ? '答对' : '答错';
  return [sample && '示例卡', form && forms[form], how + (help ? (a.self ? '后自评' : '后') : '') + outcome]
    .filter(Boolean)
    .join(' · ');
}

function empty(day: string): DayRecord {
  return {
    day,
    notes: [],
    questions: [],
    attempts: [],
    independent: [],
    counts: {
      at: 0,
      notes: 0,
      questions: 0,
      attempts: 0,
      objective: 0,
      hints: 0,
      solutions: 0,
      self: 0,
      first: 0,
      repeat: 0,
      variant: 0,
      cross: 0,
    },
  };
}

// Forms are compared only within the same card, including attempts older
// than the visible week. A changed prompt is not proof of broader mastery.
export function records(w: Workspace, end: string, length: 1 | 7) {
  const days = Array.from({ length }, (_, i) => empty(shift(end, i + 1 - length)));
  const dates = new Map(days.map((d) => [d.day, d]));
  const samples = sampleCardIds(w.lessons);
  for (const l of w.lessons) {
    for (const n of l.notes) if (!n.sample) dates.get(n.created)?.notes.push({ l, n });
    for (const h of l.history) if (!h.sample) dates.get(h.day)?.questions.push({ l, h });
    if (!l.attempts.some((a) => dates.has(a.day))) continue;
    const history = new Map<string, { last: Attempt; seen: Map<string, Attempt>; earlier?: Attempt }>();
    const ordered = l.attempts
      .filter((a) => a.day <= end)
      .sort((a, b) => a.day.localeCompare(b.day) || a.answerAt - b.answerAt);
    for (const a of ordered) {
      const d = dates.get(a.day);
      const item: Answer = { l, a, sample: samples.has(a.card) };
      if (!a.self) {
        const q = a.question.trim();
        const log = history.get(a.card);
        const prior = log?.seen.get(q);
        if (log && log.last.day < a.day) log.earlier = log.last;
        const earlier = log?.earlier && log.earlier.day < a.day ? log.earlier : undefined;
        item.prior = prior ?? earlier ?? log?.last;
        item.form = !log ? 'first' : prior ? 'repeat' : earlier ? 'cross' : 'variant';
        if (!log) history.set(a.card, { last: a, seen: new Map([[q, a]]) });
        else {
          log.last = a;
          log.seen.set(q, a);
        }
      }
      if (!d) continue;
      d.attempts.push(item);
      const c = d.counts;
      const help = support(a);
      if (help === 'solution') c.solutions++;
      else if (help) c.hints++;
      else if (a.self) c.self++;
      else {
        c.objective++;
        if (a.correct && item.form) c[item.form]++;
      }
    }
  }
  for (const d of days) {
    d.notes.sort((a, b) => b.n.updated - a.n.updated);
    d.questions.sort((a, b) => b.h.createdAt.localeCompare(a.h.createdAt));
    d.attempts.sort((a, b) => b.a.answerAt - a.a.answerAt);
    d.independent = d.attempts.filter((x) => passed(x.a));
    Object.assign(d.counts, {
      notes: d.notes.length,
      questions: d.questions.length,
      attempts: d.attempts.length,
    });
  }
  return days;
}

export function totals(days: DayRecord[]) {
  const counts = empty('').counts;
  for (const day of days)
    for (const key of Object.keys(counts) as (keyof Counts)[]) {
      if (key !== 'at') counts[key] += day.counts[key];
    }
  return counts;
}

export function evidenceText(c: Counts, answers: Answer[] = []) {
  const samples = answers.filter((x) => x.sample);
  const proof = (Object.keys(forms) as Form[]).filter((k) => c[k]).map((k) => forms[k] + ' ' + c[k] + ' 次');
  const parts = [
    samples.length
      ? `练习 ${c.attempts} 次，含示例卡 ${samples.length} 次（独立答对 ${samples.filter((x) => passed(x.a)).length} 次）。`
      : '',
    c.objective
      ? '无提示客观题 ' +
        c.objective +
        ' 次，独立答对 ' +
        successes(c) +
        ' 次' +
        (proof.length ? '（' + proof.join('、') + '）' : '') +
        '。'
      : '',
    c.hints + c.solutions
      ? '辅助作答 ' +
        (c.hints + c.solutions) +
        ' 次：看提示 ' +
        c.hints +
        ' 次、对照答案 ' +
        c.solutions +
        ' 次。'
      : '',
    c.self ? '另有 ' + c.self + ' 次无辅助自评。' : '',
  ];
  return parts.filter(Boolean).join('');
}
