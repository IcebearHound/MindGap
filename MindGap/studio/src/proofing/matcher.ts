import type { Anchor, Cue, Lesson } from '../core/model.ts';
import { clock } from '../core/time.ts';
import { chronology } from '../core/timeline.ts';
import { overlaps, type Change } from './patches.ts';

// Keep attachments, history, and the recording out of the worker. Empty
// placeholders preserve original cue indices and page numbers.
export function prepare(lesson: Lesson, rows: readonly Anchor[]) {
  let limited = false;
  let space = 240000;
  const take = (text: string, max: number) => {
    const s = text.slice(0, Math.min(space, max));
    if (s.length < text.length) limited = true;
    space -= s.length;
    return s;
  };
  const terms = lesson.terms
    .slice(0, 2000)
    .map((t) => ({ name: take(t.term, 64), definition: take(t.definition, 100) }));
  space = 320000;
  const pages = lesson.slides.slice(0, 3000).map((s) => take(s.title, 160) + '\n' + take(s.text, 2600));
  const cues: Cue[] = [];
  space = 200000;
  for (const c of lesson.cues) {
    if (space <= 0 || cues.length >= 18000) break;
    const size = c.text.length + (c.original?.length ?? 0);
    if (size > 1000 || size > space) {
      limited = true;
      cues.push({ start: c.start, end: c.end, text: '' });
      continue;
    }
    space -= size;
    cues.push({ start: c.start, end: c.end, text: c.text, original: c.original, origin: c.origin });
  }
  const times = lesson.projection
    ? chronology(lesson).map(({ start, end, confidence, method, page }) => ({
        start,
        end,
        confidence,
        method,
        page,
      }))
    : rows
        .slice(0, pages.length)
        .map(({ start, end, confidence, method }, page) => ({ start, end, confidence, method, page }));
  limited ||=
    lesson.terms.length > terms.length ||
    lesson.slides.length > pages.length ||
    lesson.cues.length > cues.length;
  return { terms, pages, cues, times, limited };
}
type Material = ReturnType<typeof prepare>;
export type Report = { rows: Change[]; limited: boolean };

const han = /^\p{Script=Han}{2,8}$/u;
const skip = /[不没无非未否正负前后上下左右增减少多大小高低零一二三四五六七八九十百千万亿几每第哪]/u;
const changedSafely = (a: string, b: string) =>
  ![...a].some((c, i) => c !== b[i] && (skip.test(c) || skip.test(b[i])));
const filler =
  /我们|他们|这个|那个|所以|可以|因为|没有|应该|现在|同学|就是|还是|一个|需要|如果|这样|时候|比如|一下|来说|讲的|第一|这里|然后/;
function quoteOf(text: string, key: string) {
  const offset = text.indexOf(key);
  if (offset < 0) return '';
  const before = text
    .slice(Math.max(0, offset - 56), offset)
    .split(/[，。！？；,\n]/)
    .at(-1)!;
  const after = text
    .slice(offset + key.length, offset + key.length + 42)
    .match(/^[^，。！？；,\n]*[。！？]?/)![0];
  return (before + key + after).trim();
}

// Smallest changed span, with stable left and right witnesses. Only a manual
// cue is a correction pair. Saved word-level edits remain unverified ASR.
function difference(a: string, b: string) {
  let start = 0,
    end = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  while (end < Math.min(a.length, b.length) - start && a[a.length - end - 1] === b[b.length - end - 1]) end++;
  return { start, end, from: a.slice(start, a.length - end), to: b.slice(start, b.length - end) };
}
function corrections(cues: Cue[], known: string) {
  const memory = new Map<string, { to: string; cue: Cue } | null>();
  for (const cue of cues) {
    if (cue.origin !== 'manual' || !cue.original || cue.original === cue.text) continue;
    const { from, to, start, end } = difference(cue.original, cue.text);
    if ((!start && !end) || !/^\p{Script=Han}{1,8}$/u.test(from)) continue;
    if (!/^(?:\p{Script=Han}{2,8}|[A-Za-z][A-Za-z_0-9]{1,20})$/u.test(to)) continue;
    if (skip.test(from) || skip.test(to)) continue;
    const old = memory.get(from);
    if (old === null || (old && old.to !== to)) memory.set(from, null);
    else memory.set(from, { to, cue });
  }
  // Resolve disagreements before looking up a term. The decision cannot
  // depend on which of two contradictory manual edits was made first.
  for (const [from, pair] of memory) {
    if (pair && (!known.includes(pair.to) || known.includes(from))) memory.delete(from);
  }
  return memory;
}
function sharedPhrase(text: string, page: string, except = '') {
  for (let size = 5; size >= 2; size--) {
    for (let i = 0; i + size <= text.length; i++) {
      const w = text.slice(i, i + size);
      if (
        han.test(w) &&
        !filler.test(w) &&
        !except.includes(w) &&
        (!except || !w.includes(except)) &&
        page.includes(w)
      )
        return w;
    }
  }
  return '';
}
function touching(text: string, at: number, from: string, to: string, proof: string) {
  const anchored = (s: string) =>
    han.test(s) && !filler.test(s) && s.replace(/[的里是了在有把]/g, '').length >= 2;
  for (let width = 4; width >= 2; width--) {
    const left = text.slice(Math.max(0, at - width), at),
      right = text.slice(at + from.length, at + from.length + width);
    if (anchored(left) && proof.includes(left + to)) return left + to;
    if (anchored(right) && proof.includes(to + right)) return to + right;
  }
  return '';
}

export function recommend(material: Material, readings: Record<string, string>): Report {
  const { pages, terms, cues, times } = material;
  const rows: Change[] = [];
  const dictionary = terms.map((t) => t.name).join('\n') + '\n' + pages.join('\n');
  const memory = corrections(cues, dictionary);
  const sourceText = cues.map((c) => c.text).join('\n');
  const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
  const byTone = new Map<string, string | null>();
  const names = new Map(terms.map((t) => [t.name, t.definition]));
  function sound(word: string) {
    const syllables = [];
    for (const c of word) {
      if (!readings[c]) return;
      syllables.push(readings[c]);
    }
    return syllables.join('/');
  }
  function index(word: string) {
    if (!han.test(word)) return;
    const syllables = sound(word);
    if (!syllables) return;
    const found = byTone.get(syllables);
    byTone.set(syllables, found !== undefined && found !== word ? null : word);
  }
  for (const t of terms) index(t.name);
  for (const page of pages) for (const w of segmenter.segment(page)) index(w.segment);
  const original = new Map<string, boolean>();
  const attested = (word: string) => {
    if (!original.has(word)) original.set(word, dictionary.includes(word));
    return original.get(word);
  };
  let cursor = 0;
  for (const [cue, c] of cues.entries()) {
    if (c.origin !== 'asr' || !c.text) continue;
    while (cursor + 1 < times.length && times[cursor + 1].start <= c.start) cursor++;
    const time = times[cursor],
      p = time?.page;
    const aligned =
      time &&
      c.start >= time.start &&
      c.end <= time.end &&
      (pages.length === 1 || time.method !== 'estimate');
    const weak = time?.method === 'text' && time.confidence < 0.55;
    const page = aligned ? (pages[p] ?? '') : '';
    const protectedRange = c.original && c.original !== c.text ? difference(c.original, c.text) : null;
    const candidates: Change[] = [];
    const tokens = [...segmenter.segment(c.text)];
    for (let i = 0; i < tokens.length; i++) {
      const offset = tokens[i].index;
      let from = '';
      for (let j = i; j < tokens.length; j++) {
        from += tokens[j].segment;
        if (from.length > 8 || !/^\p{Script=Han}+$/u.test(from)) break;
        if (
          protectedRange &&
          offset + from.length > protectedRange.start &&
          offset < c.text.length - protectedRange.end
        )
          continue;
        const prior = memory.get(from);
        const paired = prior && touching(c.text, offset, from, prior.to, prior.cue.text);
        if (prior && paired) {
          candidates.push({
            cue,
            stamp: c.start,
            offset,
            from,
            to: prior.to,
            evidence: {
              label: '已校订 · ' + clock(prior.cue.start),
              quote: quoteOf(prior.cue.text, paired),
              reason: '原词、校订词和相邻字与之前的校订一致。',
            },
          });
          continue;
        }
        if (!han.test(from) || memory.has(from)) continue;
        const key = sound(from);
        const to = key && byTone.get(key);
        if (!to || to === from || !changedSafely(from, to) || attested(from)) continue;
        const onPage = page.includes(to),
          definition = names.get(to);
        if (!onPage && definition === undefined) continue;
        const witness = onPage ? page : definition!;
        // A homophone alone is not an edit. Require an intact adjacent phrase
        // in the material, or two independent neighbours + a separate occurrence.
        let reason = '',
          proof = to;
        const phrase = touching(c.text, offset, from, to, witness);
        if (phrase) {
          reason = '读音相同，相邻词与材料一致。';
          proof = phrase;
        } else if (!onPage) {
          const topic = sharedPhrase(c.text, witness, from);
          if (topic.length < 4) continue;
          reason = '读音相同，原句与词条释义都提到「' + topic + '」。';
          proof = topic;
        } else if (!c.text.includes(to) && sourceText.includes(to)) {
          const prev = cues[cue - 1],
            next = cues[cue + 1];
          if (
            !prev ||
            !next ||
            prev.start < time.start ||
            next.end > time.end ||
            c.start - prev.end > 5 ||
            next.start - c.end > 5
          )
            continue;
          const left = sharedPhrase(prev.text, page, to),
            right = sharedPhrase(next.text, page, left);
          if (!left || !right || right === to || (weak && Math.max(left.length, right.length) < 4)) continue;
          // If another content word directly modifies the heard word but is
          // absent from this page, the intervening sentence may be off-topic.
          if (
            [tokens[i - 1], tokens[j + 1]].some((t) => t && han.test(t.segment) && !page.includes(t.segment))
          )
            continue;
          reason = '读音相同；前后两句提到「' + left + '」「' + right + '」，其他转写也有「' + to + '」。';
        }
        if (!reason) continue;
        candidates.push({
          cue,
          stamp: c.start,
          offset,
          from,
          to,
          evidence: {
            label: onPage ? '课件 P' + (p + 1) + (weak ? ' · 弱匹配' : '') : '词条 · ' + to,
            quote: quoteOf(witness, proof),
            reason,
          },
        });
      }
    }
    // Nested candidates are ambiguous unless they produce identical text.
    // Keep the longest exact phrase, never two overlapping suggestions.
    const choices = candidates.sort((a, b) => b.from.length - a.from.length);
    const used: Change[] = [];
    for (const m of choices) {
      if (used.some((other) => overlaps(m, other))) continue;
      const result = c.text.slice(0, m.offset) + m.to + c.text.slice(m.offset + m.from.length);
      if (
        choices.some(
          (n) =>
            overlaps(m, n) &&
            result !== c.text.slice(0, n.offset) + n.to + c.text.slice(n.offset + n.from.length),
        )
      )
        continue;
      used.push(m);
    }
    rows.push(...used.sort((a, b) => a.offset - b.offset));
    if (rows.length >= 96) return { rows: rows.slice(0, 96), limited: true };
  }
  return { rows, limited: material.limited };
}
