import { produce } from 'immer';
import {
  findLesson,
  uid,
  type Lesson,
  type Note,
  type Source,
  type Turn,
  type Workspace,
} from '../core/model.ts';
import { today } from '../core/time.ts';
import { timeline } from '../core/timeline.ts';
import { checkedSource } from '../core/corrections.ts';
import { originalNote } from '../grounding/collect.ts';
import { citation, fields, location, materials } from '../intelligence/search/passages.ts';
import { citationList, resolveCitation, sourceKey } from './citation.ts';

export const maxSources = 6;
export type ResponseTarget = { lesson: Lesson; turn: Turn };

// A response is an interpretation, not another primary source. Never offer
// the answer, a copied AI response or a previous recall as a source for it.
export function usableSource(l: Lesson, s: Source) {
  if (s.lesson !== l.id || !s.quote.trim() || s.quote.length > 2000) return false;
  if (s.note && !l.notes.some((n) => n.id === s.note && originalNote(n))) return false;
  return resolveCitation(l, s).state === 'found';
}

export function suggestedSources({ lesson, turn }: ResponseTarget) {
  const audit = checkedSource(turn);
  return citationList(turn.refs).flatMap(({ source }) =>
    (!audit || !source.note) && usableSource(lesson, source) ? [source] : [],
  );
}

// Literal selection is independent of semantic ranking. Preserve newlines,
// case and punctuation from each owner so saving is reversible and checkable.
function* lines(text: string, match: string) {
  const lower = (s: string) => s.toLowerCase();
  if (match && !lower(text).includes(match)) return;
  let start = 0;
  for (const split of text.matchAll(/[。！？!?]+[」”’]?|(?<!\d)\.(?=\s|$)|[\r\n]+|$/gu)) {
    const end = split.index + split[0].length;
    const line = text.slice(start, end).trim();
    start = end;
    if (!line || /^#{1,6}\s/.test(line)) continue;
    const at = match ? lower(line).indexOf(match) : 0;
    if (at < 0) continue;
    if (line.length <= 420) {
      yield line;
      continue;
    }
    // Without punctuation, keep every part accessible by page. Overlap
    // keyword windows so a word on a cut is not lost. No fabricated ellipsis.
    const step = match ? 420 - match.length - 1 : 420;
    for (let left = 0; left < line.length;) {
      let right = left + 420;
      if (/[\uDC00-\uDFFF]/u.test(line.charAt(right))) right--;
      const quote = line.slice(left, right).trim();
      if (quote && (!match || lower(quote).includes(match))) {
        yield quote;
        if (match) break;
      }
      left = match ? left + step : right;
      if (/[\uDC00-\uDFFF]/u.test(line.charAt(left))) left--;
    }
  }
}

export function sourceLines(
  l: Lesson,
  page: number | undefined,
  query: string,
  limit = 24,
  classroomOnly = false,
) {
  const match = query.trim().toLowerCase();
  const refs: Source[] = [];
  let omitted = false;
  if ((page == null && !match) || match.length > 360) return { refs, omitted, more: false };
  for (const m of materials(l)) {
    if ('note' in m && (classroomOnly || !originalNote(m.note))) continue;
    if (page != null && location(m) !== page) continue;
    const seen = new Set<string>();
    const parts = fields(m);
    if (match && 'page' in m && m.title && !parts.includes(m.title)) parts.push(m.title);
    for (const text of parts) {
      for (const quote of lines(text, match)) {
        if (seen.has(quote)) continue;
        seen.add(quote);
        const s = citation(m, quote);
        if (!usableSource(l, s)) {
          omitted = true;
          continue;
        }
        if (refs.length >= limit) return { refs, omitted, more: true };
        refs.push(s);
      }
    }
  }
  return { refs, omitted, more: false };
}

export function prepareResponse(
  w: Workspace,
  { lesson, turn }: ResponseTarget,
  raw: string,
  picked: Source[],
) {
  const l = findLesson(w, lesson.id);
  const text = raw.trim();
  if (!text || text === turn.question.trim()) throw Error('用自己的话写下你的判断或理由。');
  const checked = checkedSource(turn);
  if (checked) {
    if (
      !usableSource(l, checked) ||
      l.notes.find((n) => n.id === checked.note)?.text.trim() !== checked.quote
    )
      throw Error('原笔记已经改变。请复制这次订正，重新核对。');
    if (picked.some((s) => s.note)) throw Error('请从课件或转写中选择订正依据。');
    if (text === checked.quote) throw Error('订正和原笔记相同，请写下要改的地方。');
  }
  if (text.length > 32000) throw Error('作答最多 32,000 字。');
  if (
    !l.history.includes(turn) ||
    !l.slides[turn.page] ||
    turn.time > l.duration ||
    l.slides[turn.page] !== lesson.slides[turn.page]
  )
    throw Error('原问题或课件已经变化。请复制这次作答，重新打开问题。');
  const refs = citationList(picked).map(({ source }) => ({ ...source }));
  if (refs.length > maxSources) throw Error('一次最多选择 ' + maxSources + ' 处原文。');
  for (const s of refs) {
    if (
      !usableSource(l, s) ||
      !usableSource(lesson, s) ||
      (s.kind === '课件' && timeline(l)[s.page].start !== timeline(lesson)[s.page].start)
    )
      throw Error('P' + (s.page + 1) + ' 的依据已经变化。请移除后重新选择。');
  }
  const previous = l.notes.find(
    (n) =>
      n.response?.turn === turn.id &&
      n.text === text &&
      n.refs?.length === refs.length &&
      n.refs.every((r, i) => sourceKey(r) === sourceKey(refs[i])),
  );
  if (previous) return { next: w, note: previous };
  const note: Note = {
    id: uid(),
    type: 'recall',
    text,
    star: false,
    created: today(),
    updated: Date.now(),
    pinnedPage: turn.page,
    time: turn.time,
    response: { turn: turn.id, question: turn.question },
    refs,
  };
  const next = produce(w, (draft) => {
    const live = findLesson(draft, l.id);
    live.notes.push(note);
    live.updated = note.updated;
  });
  return { next, note };
}
