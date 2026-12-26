import type { Lesson, Source } from '../core/model.ts';
import { revisions } from '../core/corrections.ts';
import { excerpt } from '../core/time.ts';
import { findEvidence, searchSession } from '../intelligence/retrieval.ts';
import type { SelectText } from '../intelligence/search/rank.ts';
import { askedSource } from './ask.ts';
import { originalNote } from './collect.ts';
import { questions } from './goals.ts';

// Library search is allowed to find a student's question. An answer must
// not spend its limited candidate slots on copies of that same question.
export function studyText(wanted?: Source['kind']): SelectText {
  return (owner, quote) => {
    if (
      'note' in owner &&
      (!originalNote(owner.note) || (!wanted && revisions(owner.lesson).current.has(owner.note.id)))
    )
      return '';
    const kind = 'page' in owner ? '课件' : 'cue' in owner ? '转写' : '笔记';
    if (wanted && wanted !== kind) return '';
    if (!/[？?]/.test(quote)) return quote;
    const parts = quote.split(/(?<=[。！？!?\n])/);
    return (
      parts
        .filter((s) => !/[?？]/.test(s))
        .map((s) => s.trim())
        .sort((a, b) => b.length - a.length)[0] || ''
    );
  };
}

// Preserve the best hit for each part before taking a second result for any
// one of them. The second page could otherwise be crowded out entirely.
// All references are candidates; only sentences actually used are shown.
export function combine(groups: Source[][], limit = 8) {
  const refs: Source[] = [];
  for (let i = 0; i < Math.max(...groups.map((g) => g.length)); i++)
    for (const group of groups) {
      const r = group[i];
      if (
        !r ||
        refs.some(
          (p) =>
            p.page === r.page &&
            p.kind === r.kind &&
            p.note === r.note &&
            p.time === r.time &&
            p.quote === r.quote,
        )
      )
        continue;
      refs.push(r);
      if (refs.length === limit) return refs;
    }
  return refs;
}

export async function locate(
  l: Lesson,
  page: number,
  question: string,
  search: string,
  split: boolean,
  signal?: AbortSignal,
  session = searchSession(signal),
) {
  const parts = split && questions(question);
  const groups: Source[][] = [];
  for (const part of parts || [search]) {
    signal?.throwIfAborted();
    const wanted = askedSource(parts ? part : question);
    const topic = wanted
      ? part.replace(
          /^(?:按|根据|在)?(?:我的)?(?:笔记|课件|幻灯片|ppt|转写|老师的原话)(?:里|中|上)(?:说的)?[，,：:]?/i,
          '',
        )
      : part;
    const r = await findEvidence(
      [l],
      excerpt(topic || part, 175),
      { lesson: l.id, page },
      6,
      studyText(wanted),
      session,
    );
    groups.push(r.choices);
  }
  const choices = combine(groups);
  return { choices, warning: session.warning, matched: choices.length > 0 };
}
