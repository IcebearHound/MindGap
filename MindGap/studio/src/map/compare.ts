import type { Lesson, Source, Turn } from '../core/model.ts';
import type { Pair } from '../core/graph.ts';
import { clock, excerpt, precise } from '../core/time.ts';
import { plainAnswer } from '../study/marks.ts';

export function place(l: Lesson, h: Turn) {
  return 'P' + (h.page + 1) + (l.audio || l.cues.length ? ' · ' + clock(h.time) : '');
}

// A matching page or second is not necessarily the same piece of evidence.
export function sameCitation(a: Source, b: Source) {
  return (
    !!a.quote.trim() &&
    a.lesson === b.lesson &&
    a.kind === b.kind &&
    a.page === b.page &&
    a.time === b.time &&
    a.note === b.note &&
    a.label === b.label &&
    a.quote === b.quote
  );
}

/** Preserve attribution when making a doubt. The note schema accepts at
 * most 24 links; interleave them rather than dropping the whole second side. */
export function citations(a: Turn, b: Turn) {
  const links: Source[] = [];
  for (let i = 0; i < Math.max(a.refs.length, b.refs.length); i++) {
    for (const ref of [a.refs[i], b.refs[i]]) {
      if (ref && !links.some((s) => sameCitation(s, ref))) links.push(ref);
      if (links.length === 24) return links;
    }
  }
  return links;
}

function clip(s: string, limit: number) {
  return s.length <= limit ? s : s.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, '') + '…';
}

export function studyPair(l: Lesson, pair: Pair) {
  const {
    a: { turn: a },
    b: { turn: b },
  } = pair;
  const base = pair.origin ?? a;
  // A bare "再举个例子" needs its immediate context on a later review.
  // fromSource keeps 450 characters for the whole two-part question.
  const line = (side: string, t: Turn) => side + '（' + place(l, t) + '）' + excerpt(t.question, 175);
  const context =
    pair.origin && pair.a.steps && pair.b.steps
      ? '共同起点：' + excerpt(pair.origin.question, 62) + '\n'
      : '';
  function promptFor(side: string, { turn, via }: Pair['a']) {
    const parent = via.at(-1);
    const prefix =
      side + '（' + place(l, turn) + '）' + (parent ? '接「' + excerpt(parent.question, 44) + '」：' : '');
    return prefix + excerpt(turn.question, 174 - prefix.length);
  }
  const prompt = context + promptFor('A', pair.a) + '\n' + promptFor('B', pair.b);
  const answer = (side: string, t: Turn) => {
    const citation = t.refs.find((r) => r.quote.trim());
    const label = citation
      ? (citation.lesson === l.id ? '' : clip(citation.label, 80) + ' · ') +
        citation.kind +
        ' · P' +
        (citation.page + 1) +
        (citation.kind === '转写' || citation.note ? ' · ' + precise(citation.time) : '')
      : '';
    const quote = citation ? label + '：' + clip(citation.quote, 980) : '未附引用，请回到提问页核对。';
    return line(side, t) + '\n讲解：' + clip(plainAnswer(t).trim(), 4300) + '\n' + quote;
  };
  return {
    place: { page: base.page, time: base.time },
    question: '分别回答这两问。你能用哪些课堂依据说明？\n' + prompt,
    answer: answer('A', a) + '\n\n' + answer('B', b),
    doubt: '这两问分别要注意哪些条件？\n' + prompt,
    refs: citations(a, b),
  };
}
