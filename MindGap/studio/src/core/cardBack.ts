import type { Card, Lesson, Note, Source } from './model.ts';
import { checkedSource, revisions } from './corrections.ts';
import { evidence, fromSource, isObjective } from './practice.ts';
import { today } from './time.ts';
import { timeline } from './timeline.ts';

export type CardEntry = {
  note?: Note;
  question?: string;
  answer?: string;
  time?: number;
  figure?: Card['figure'];
  voice?: Card['voice'];
  basis?: Card['basis'];
};

export function draftCard(l: Lesson, page: number, entry: CardEntry = {}) {
  const current = l.slides[page];
  const n = entry.note;
  const question = entry.question ?? (n?.type === 'question' ? n.text : '用自己的话解释：' + current.title);
  // A question points at a page, but the whole page is not an answer to it.
  const answer =
    entry.answer ?? (!n ? current.text : n.type === 'question' ? '' : n.text + (n.ocr ? '\n' + n.ocr : ''));
  const card = fromSource(page, entry.time ?? n?.time ?? timeline(l)[page].start, question, answer, n);
  if (entry.figure) card.figure = entry.figure;
  if (entry.voice) {
    card.voice = { ...entry.voice };
    card.time = entry.voice.from / 10;
  }
  // Give the card its own source snapshots: copying or relocating a lesson
  // may remap these records separately from the original turn or note.
  const kind = entry.basis?.kind ?? (entry.answer == null && !n && answer.trim() ? 'page' : 'note');
  const refs = entry.basis?.refs ?? n?.refs ?? [];
  card.basis = { kind, refs: refs.map((s) => ({ ...s })) };
  return card;
}

export function backLabel(c: Card, l?: Lesson) {
  if (c.derived || isObjective(c)) return '卡背 · 参考答案';
  switch (c.basis?.kind) {
    case 'turn':
      return '卡背 · 助教回答';
    case 'response':
      if (l && c.note && revisions(l).responses.has(c.note)) return '卡背 · 我的订正';
      return '卡背 · 我上次的回答';
    case 'page':
      return '卡背 · 建卡时的课件';
    case 'note':
      return '我的卡背';
    default:
      return '卡背 · 未记录来源';
  }
}

// Reuse only explicit citations. Never infer a source from a coincidental
// match between a number on the card back and the text of the linked page.
export function cardSources(l: Lesson, c: Card): Source[] {
  const d = c.derived;
  if (!d) return c.basis?.refs ?? [];
  return [
    {
      kind: d.source,
      lesson: l.id,
      page: c.page,
      time: c.time,
      label: d.term ?? l.slides[c.page].title,
      quote: d.quote,
    },
  ];
}

// Both card editors compare the actual saved text, including when a user
// changes it and then undoes the edit. A date change alone keeps its origin.
const clean = (s: string) => s.replace(/\r\n?/g, '\n').trim();
export const sameBack = (c: Card, text: string) => clean(c.answer) === clean(text);

// A note link alone does not make a question, an AI answer or a separately
// written back a copy. Only an exact snapshot can suspend self-assessment.
export function backCorrection(l: Lesson, c: Card) {
  if (!c.note || c.derived || c.figure || isObjective(c)) return;
  if (c.basis && c.basis.kind !== 'note' && c.basis.kind !== 'response') return;
  const { current, responses } = revisions(l);
  if (!responses.size) return;
  const linked = responses.get(c.note);
  if (linked) {
    const original = checkedSource(linked)!.quote;
    const edited = l.notes.find((n) => n.id === c.note)!;
    if (sameBack(c, edited.text) || !edited.text.trim() || clean(edited.text) === clean(original)) return;
    if (sameBack(c, original) || c.basis?.kind === 'response') return { stale: true, choices: [edited] };
    return;
  }
  // The notebook may have changed since the check. In that case match
  // only the recorded ID *and* the wording on the checked version.
  const copied: Note[] = [];
  for (const [id, turn] of responses) {
    const source = checkedSource(turn)!;
    if (source.note !== c.note || !sameBack(c, source.quote)) continue;
    const n = l.notes.find((n) => n.id === id)!;
    if (n.text.trim() && !sameBack(c, n.text)) copied.push(n);
  }
  if (copied.length) return { stale: true, choices: copied };
  const choices = current.get(c.note)?.filter((n) => n.text.trim() && !sameBack(c, n.text));
  if (choices?.length) return { stale: false, choices };
}

export function reviewEvidence(l: Lesson, c: Card) {
  const correction = backCorrection(l, c);
  if (correction) return correction.stale ? '旧卡背待核对' : '关联笔记有订正';
  if (c.note && !isObjective(c) && !c.derived && !c.figure) {
    const { current, responses } = revisions(l);
    if (
      current.has(c.note) ||
      responses.has(c.note) ||
      (c.basis?.kind === 'response' && c.support === 'solution')
    ) {
      const last = l.attempts.findLast((a) => a.card === c.id);
      if (
        c.support === 'solution' ||
        (last && (!last.self || last.question !== c.question || !sameBack(c, last.answer)))
      )
        return '卡背已更新 · 待重练';
    }
  }
  return evidence(l, c);
}

// Recheck object identity in the latest published lesson, not an Immer
// draft. An editor opened on a superseded snapshot must not win a race.
export function adoptCorrection(l: Lesson, c: Card, n: Note): Card {
  if (c.archived || !l.cards.includes(c) || !backCorrection(l, c)?.choices.includes(n))
    throw Error('卡背或订正已经变化，请重新核对。');
  return {
    ...c,
    note: n.id,
    answer: n.text,
    basis: { kind: 'response', refs: (n.refs ?? []).map((s) => ({ ...s })) },
    due: today(),
    step: 0,
    support: 'solution',
  };
}

export function reviseCard(l: Lesson, c: Card, question: string, answer: string, due?: string) {
  question = clean(question);
  answer = clean(answer);
  if (!question || (!answer && !c.voice))
    throw Error(c.voice ? '请输入要回忆的问题。' : '请输入问题和卡背内容。');
  const card = { ...c, question, answer, due: due ?? c.due };
  const backChanged = !sameBack(c, answer);
  const toSelf = (c.derived || c.topic) && (backChanged || clean(c.question) !== question);
  if (backChanged || toSelf) {
    const refs = cardSources(l, c).filter((s) => s.quote.length <= 2000);
    card.basis = { kind: 'note', refs };
    delete card.derived;
    delete card.topic;
    if (backChanged && backCorrection(l, c)) {
      card.step = 0;
      card.support = 'solution';
      card.due = due ?? today();
    }
  }
  return card;
}
