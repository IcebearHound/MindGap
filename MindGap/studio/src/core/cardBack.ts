import type { Card, Lesson, Note, Source } from './model.ts';
import { fromSource, isObjective } from './practice.ts';
import { timeline } from './timeline.ts';

export type CardEntry = {
  note?: Note;
  question?: string;
  answer?: string;
  time?: number;
  figure?: Card['figure'];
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
  // Give the card its own source snapshots: copying or relocating a lesson
  // may remap these records separately from the original turn or note.
  const kind = entry.basis?.kind ?? (entry.answer == null && !n && answer.trim() ? 'page' : 'note');
  const refs = entry.basis?.refs ?? n?.refs ?? [];
  card.basis = { kind, refs: refs.map((s) => ({ ...s })) };
  return card;
}

export function backLabel(c: Card) {
  if (c.derived || isObjective(c)) return '卡背 · 参考答案';
  switch (c.basis?.kind) {
    case 'turn':
      return '卡背 · 助教回答';
    case 'response':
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
export function reviseCard(l: Lesson, c: Card, question: string, answer: string, due = c.due) {
  question = clean(question);
  answer = clean(answer);
  if (!question || !answer) throw Error('请输入问题和卡背内容。');
  const card = { ...c, question, answer, due };
  const backChanged = !sameBack(c, answer);
  const toSelf = (c.derived || c.topic) && (backChanged || clean(c.question) !== question);
  if (backChanged || toSelf) {
    const refs = cardSources(l, c).filter((s) => s.quote.length <= 2000);
    card.basis = { kind: 'note', refs };
    delete card.derived;
    delete card.topic;
  }
  return card;
}
