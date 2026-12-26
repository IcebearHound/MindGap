import { timeline, pageAt } from '../core/timeline.ts';
import type { Anchor, Lesson, Term } from '../core/model.ts';
import { normalized, label, review, sentences, usable, type Draft, type Prompt } from './prompts.ts';
import { transfer } from './variants.ts';
import { exampleQuote, readExample } from '../conditional/frequencies.ts';
export { freshVariant, type FreshVariant } from './fresh.ts';

type At = { page: number; time: number };
export type Proposal = Prompt &
  At & {
    /** A complete contiguous passage in slide.text, cue.text or term.definition. */
    quote: string;
    source: '课件' | '转写' | '词条';
    term?: string;
  };

type Candidate = { proposal: Proposal; weight: number; topic: string };
const key = (text: string) => text.toLowerCase().replace(/[\s。？！.!?]+/g, '');
function owner(rows: readonly Anchor[], start: number) {
  let lo = 0,
    hi = rows.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].start <= start) lo = mid;
    else hi = mid;
  }
  return lo;
}

// LectureLens' compact term record has no page field. Use an actual mention
// for the jump target (heading > text > cue), never a fuzzy semantic match.
function glossary(terms: Term[]) {
  type Entry = { item: Term; name: string; location?: At; rank: number };
  type Branch = { next?: Map<string, Branch>; entry?: Entry };
  const index: Branch = {};
  const entries = new Map<string, Entry | null>();
  for (const item of terms) {
    const name = item.term.trim().toLowerCase();
    if (!label(name) || item.definition.length > 180) continue;
    const prev = entries.get(name);
    if (prev === undefined) entries.set(name, { item, name, rank: 0 });
    else if (prev && key(prev.item.definition) !== key(item.definition)) entries.set(name, null);
  }
  const distinct = [...entries.values()].filter((e) => e !== null);
  for (const e of distinct) {
    let node = index;
    for (let i = 0; i < e.name.length; i++) {
      const c = e.name[i];
      node.next ??= new Map();
      if (!node.next.has(c)) node.next.set(c, {});
      node = node.next.get(c)!;
    }
    node.entry = e;
  }

  function match(raw: string, where: At, rank: number) {
    if (!distinct.length) return;
    const text = raw.toLowerCase();
    for (let i = 0; i < text.length; i++) {
      let node: Branch | undefined = index;
      for (let end = i; end < text.length;) {
        node = node.next?.get(text[end++]);
        if (!node) break;
        const entry = node.entry;
        if (!entry || entry.rank >= rank) continue;
        if (/^[a-z0-9_]/.test(entry.name) && /[a-z0-9_]/.test(text[i - 1] ?? '')) continue;
        if (/[a-z0-9_]$/.test(entry.name) && /[a-z0-9_]/.test(text[end] ?? '')) continue;
        entry.location = where;
        entry.rank = rank;
      }
    }
  }
  return { match, entries: distinct };
}

function choose(candidates: Candidate[], limit: number) {
  const result: Proposal[] = [];
  const pages = new Set<number>(),
    kinds = new Set<string>(),
    quotes = new Set<string>(),
    questions = new Set<string>();
  const topics = new Set<string>();
  // A small batch should expose different ideas, not six phrasings from one
  // popular slide. Stable source order decides ties.
  while (result.length < limit) {
    let best: Candidate | undefined,
      high = -Infinity;
    for (const row of candidates) {
      const p = row.proposal;
      if (topics.has(row.topic) || quotes.has(p.quote) || questions.has(p.question)) continue;
      const value = row.weight + (pages.has(p.page) ? 0 : 6) + (kinds.has(p.kind) ? 0 : 4);
      if (value > high) {
        high = value;
        best = row;
      }
    }
    if (!best) break;
    const p = best.proposal;
    result.push(p);
    pages.add(p.page);
    kinds.add(p.kind);
    topics.add(best.topic);
    quotes.add(p.quote);
    questions.add(p.question);
  }
  return result;
}

/** page omitted = whole lesson. A supplied page never borrows evidence from
 * adjacent slides. Pass the studio's timeline(lesson) to reuse its alignment. */
export function suggestQuestions(
  lesson: Lesson,
  page?: number,
  limit = 6,
  rows?: readonly Anchor[],
): Proposal[] {
  const n = lesson.slides.length;
  if (
    !n ||
    !Number.isFinite(limit) ||
    limit < 1 ||
    (page !== undefined && (!Number.isInteger(page) || page < 0 || page >= n))
  )
    return [];
  const times = rows ?? timeline(lesson);
  if (times.length !== n) return [];
  const accepted = new Set(lesson.cards.map((c) => key(c.question)));
  const vocab = glossary(lesson.terms);
  const proposals: Candidate[] = [];
  const values = new Map<string, string>(),
    ambiguous = new Set<string>();
  function offer(
    draft: Draft | undefined,
    ref: At,
    quote: string,
    source: Proposal['source'],
    term?: string,
  ) {
    if (!draft || accepted.has(key(draft.question))) return;
    const { quality, topic, ...task } = draft;
    const id = key(topic);
    // If the same indicator is given conflicting values without qualifying
    // context, suppress that cloze instead of selecting one value as truth.
    if (topic.startsWith('量:')) {
      const value = task.answer.replace(/\s/g, '');
      if (values.has(id) && values.get(id) !== value) ambiguous.add(id);
      values.set(id, value);
    }
    const proposal = { ...task, ...ref, source, quote, ...(term ? { term } : {}) };
    proposals.push({
      proposal,
      topic: id,
      weight: quality * 2 + (source === '课件' ? 3 : source === '词条' ? 2 : 0),
    });
  }
  function read(text: string, at: At, source: '课件' | '转写', asr = false) {
    vocab.match(text, at, source === '课件' ? 2 : 1);
    for (const { quote, body, closed } of sentences(text)) {
      // Uncorrected ASR fragments cannot establish units or a new graded rule.
      if (asr && !closed) continue;
      const derived = source === '课件' ? transfer(body, at.page) : undefined;
      const draft = derived ?? review(body, quote, closed);
      if (asr && draft?.topic.startsWith('量:')) continue;
      if (draft && source === '转写') draft.hint += ' 作答后可回听这一句，核对转写。';
      offer(draft, at, quote, source);
    }
  }
  for (let i = page ?? 0; i < (page === undefined ? n : page + 1); i++) {
    const slide = lesson.slides[i];
    const at = { page: i, time: times[i].start };
    vocab.match(slide.title, at, 3);
    const table = readExample(lesson.slides, i, true);
    if (table) {
      const quote = exampleQuote(slide.text, table);
      if (quote.length <= 180 && usable(normalized(quote)))
        offer(transfer(normalized(quote), i), at, quote, '课件');
    }
    read(slide.text, at, '课件');
  }
  for (const cue of lesson.cues) {
    if (!Number.isFinite(cue.start) || cue.start < 0 || cue.start >= lesson.duration) continue;
    const i = lesson.projection ? pageAt(lesson, cue.start) : owner(times, cue.start);
    if (page !== undefined && page !== i) continue;
    read(cue.text, { page: i, time: cue.start }, '转写', cue.origin === 'asr');
  }
  for (const { item, location } of vocab.entries) {
    const at = location ?? (n === 1 ? { page: 0, time: times[0].start } : undefined);
    if (!at) continue;
    const term = item.term.trim(),
      quote = item.definition.trim(),
      body = normalized(quote);
    if (!usable(body) || key(body) === key(term)) continue;
    const draft = transfer(body, at.page, term) ?? review(body, quote, true, term);
    offer(draft, at, quote, '词条', term);
  }
  return choose(
    proposals.filter((p) => !ambiguous.has(p.topic)),
    Math.min(24, Math.floor(limit)),
  );
}
