import type { Slide } from '../core/model.ts';
import { functionWord } from './english.ts';

// Keep Latin identifiers intact and use overlapping pairs for Han scripts.
// Collapse artificial CJK spacing left by OCR/PDF extraction.
const clean = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, '');
const runs = (s: string) => clean(s).match(/\p{Script=Han}+|[\p{Script=Latin}\p{N}_]+/gu) ?? [];
const han = (s: string) => /^\p{Script=Han}/u.test(s);
function tokens(s: string) {
  const set = new Set<string>();
  for (const run of runs(s)) {
    if (!han(run)) {
      if (run.length >= 2 && /\p{Script=Latin}/u.test(run)) set.add(run);
      continue;
    }
    const chars = Array.from(run);
    for (let i = 1; i < chars.length; i++) set.add(chars[i - 1] + chars[i]);
  }
  return set;
}

function limit(s: string, size: number) {
  if (s.length <= size) return s;
  const first = Math.floor(size * 0.7);
  return s.slice(0, first) + '\n…\n' + s.slice(first - size);
}

// Context of a matching pair with one intervening character. A gap need
// not be an ASR error, so this signal never supplies text for a quotation.
function context(text: string, pair: string) {
  const letters = new Set<string>();
  for (let i = text.indexOf(pair); i >= 0; i = text.indexOf(pair, i + 1)) {
    if (i >= 2 && han(text[i - 1]) && han(text[i - 2])) letters.add('<' + text[i - 2]);
    if (i + 3 < text.length && han(text[i + 2]) && han(text[i + 3])) letters.add('>' + text[i + 3]);
  }
  return letters;
}

export interface Hit {
  page: number;
  count: number;
  unique: number;
  heading: number;
  identifier: boolean;
  mass: number;
  // A short non-generic body match can bridge a gap. Only page-specific
  // ones can also form a pair of independent single-word captions.
  fragment?: string;
}

// A singleton posting is just a page number. A negative sign marks headings.
// Zero means the term is too common; later occurrences cost no extra memory.
export function indexPages(slides: Slide[], english = false) {
  const postings = new Map<string, number | number[]>();
  const n = slides.length;
  const size = Math.max(64, Math.min(6144, Math.floor(1500000 / n)));
  const titleSize = Math.min(256, Math.floor(size / 2));
  const maxDf = Math.min(32, Math.max(1, n - 1));
  const pages = slides.map((slide, i) => {
    const title = limit(slide.title || '', titleSize);
    const body = limit(slide.text || '', size - title.length);
    const heading = tokens(title);
    const words = tokens(body);
    for (const t of heading) words.add(t);
    for (const t of words) {
      if (english && functionWord(t)) continue;
      const entry = postings.get(t);
      const p = heading.has(t) ? -i - 1 : i + 1;
      if (entry === undefined) postings.set(t, p);
      else if (entry !== 0) {
        if (typeof entry === 'number') postings.set(t, maxDf === 1 ? 0 : [entry, p]);
        else if (entry.length >= maxDf) postings.set(t, 0);
        else entry.push(p);
      }
    }
    return { title: clean(title), body: clean(body) };
  });
  const weight = Array.from({ length: maxDf + 1 }, (_, df) =>
    df <= 1 ? 1 : Math.log((n + 0.5) / (df + 0.5)) / Math.log((n + 0.5) / 1.5),
  );

  function search(text: string) {
    const hits = new Map<number, Hit>();
    for (const token of tokens(text)) {
      const found = postings.get(token);
      if (!found) continue;
      const single = typeof found === 'number';
      const idf = weight[single ? 1 : found.length];
      for (const p of single ? [found] : found) {
        const page = Math.abs(p) - 1;
        let hit = hits.get(page);
        if (!hit) {
          hit = { page, count: 0, unique: 0, heading: 0, mass: 0, identifier: false };
          hits.set(page, hit);
        }
        hit.count++;
        if (hit.count === 1 && p > 0 && idf >= 0.48 && !generic.test(token)) hit.fragment = token;
        if (single) {
          hit.unique++;
          // Ordinary prose also has long, unique words. An isolated one
          // shouldn't act like a distinctive identifier in spoken English.
          if (token.length >= 4 && !han(token) && (!english || /[\d_]/.test(token))) hit.identifier = true;
        }
        if (p < 0) hit.heading += idf;
        hit.mass += (p < 0 ? 2 : 1) * idf;
      }
    }
    return [...hits.values()].sort((a, b) => b.mass - a.mass || a.page - b.page);
  }

  // A reason must quote text actually found in both sources, not a generated
  // topic label. Prefer the longest contiguous matches with rare pairs.
  function sharedTerms(page: number, text: string, maxTerms = 2) {
    const { title, body } = pages[page];
    const includes = (term: string) => title.includes(term) || body.includes(term);
    const shared = new Set<string>();
    for (const run of runs(text)) {
      if (!han(run)) {
        const list = postings.get(run);
        if (list && (typeof list === 'number' ? [list] : list).some((p) => Math.abs(p) === page + 1))
          shared.add(run);
        continue;
      }
      const chars = Array.from(run);
      for (let i = 0; i < chars.length - 1; i++) {
        let phrase = chars[i] + chars[i + 1];
        if (!postings.get(phrase) || !includes(phrase)) continue;
        let j = i + 2;
        while (j < chars.length && j - i < 24 && includes(phrase + chars[j])) phrase += chars[j++];
        // Drop dangling particles at the edges, but keep the span literal.
        const core = phrase.replace(/^.?的|的$/gu, '');
        shared.add(core.length >= 2 && [...tokens(core)].some((t) => postings.get(t)) ? core : phrase);
        i = j - 1;
      }
    }
    const ranked = [...shared]
      .map((term) => {
        let score = 0;
        for (const t of tokens(term)) {
          const list = postings.get(t);
          if (list) score += typeof list === 'number' ? 1 : weight[list.length];
        }
        return {
          term,
          score: Math.min(8, score) * (title.includes(term) ? 2 : 1) * (term.length > 14 ? 0.8 : 1),
        };
      })
      .filter((t) => t.score > 0)
      .sort((a, b) => b.score - a.score);
    const result: string[] = [];
    for (const { term } of ranked) {
      if (term.length > 14 && result.length) continue;
      if (!result.some((t) => t.includes(term))) result.push(term);
      if (result.length === maxTerms) break;
    }
    return result;
  }

  function quote(page: number, text: string, maxTerms = 2) {
    const result = sharedTerms(page, text, maxTerms);
    const original = text.normalize('NFKC');
    const lower = original.toLowerCase();
    return result
      .map((term) => {
        const at = lower.indexOf(term);
        const shown = at < 0 ? term : original.slice(at, at + term.length);
        const chars = Array.from(shown);
        return '「' + (chars.length > 14 ? chars.slice(0, 10).join('') + '…' : shown) + '」';
      })
      .join('、');
  }
  // Keep speech order, even without sentence punctuation. Only the first
  // distinctive token can introduce a heading. If the preceding page also
  // has it, or multiple headings do, this is not a topic change signal.
  function firstHeading(page: number, text: string) {
    for (const token of tokens(text)) {
      const found = postings.get(token);
      if (!found || generic.test(token)) continue;
      const refs = typeof found === 'number' ? [found] : found;
      if (!refs.includes(-page - 1) || refs.some((p) => Math.abs(p) === page || (p < 0 && p !== -page - 1)))
        return '';
      return quote(page, token, 1);
    }
    return '';
  }

  // Only evaluated for a short body match next to an established peak,
  // against one bounded page, not against the entire slide collection.
  function nearPhrase(page: number, text: string, fragment: string) {
    if (fragment.length !== 2 || !han(fragment)) return false;
    const around = context(clean(text), fragment);
    if (!around.size) return false;
    for (const letter of context(pages[page].body, fragment)) if (around.has(letter)) return true;
    return false;
  }

  // Only compare the two neighbouring pages when a weak opening has no
  // literal pair on either. Scattered characters cannot form a quote.
  function leansForward(page: number, text: string, next: string) {
    const here = pages[page],
      prior = pages[page - 1];
    const before = new Set(prior.title + prior.body);
    const after = new Set(here.title + here.body);
    let left = 0,
      right = 0,
      heading = 0;
    for (const char of new Set(clean(text).match(/\p{Script=Han}/gu) ?? [])) {
      if (after.has(char) && !before.has(char)) right++;
      if (before.has(char) && !after.has(char)) left++;
      if (here.title.includes(char)) heading++;
    }
    if (right < 3 || right < 2 * left) return false;
    if (heading >= 2) return true;
    const echo = tokens(next);
    for (const term of tokens(text)) if (!generic.test(term) && echo.has(term)) return true;
    return false;
  }

  // A local index for an otherwise unmatched heading. The spoken form
  // may transpose two neighbours in a three-character Han phrase.
  function reorderedTitle(page: number) {
    const alternatives = new Map<string, string>();
    for (const [, a, b, c] of pages[page].title.matchAll(
      /(?=(\p{Script=Han})(\p{Script=Han})(\p{Script=Han}))/gu,
    )) {
      if (a === b || a === c || b === c) continue;
      alternatives.set(a + c + b, a + b + c);
      alternatives.set(b + a + c, a + b + c);
    }
    if (!alternatives.size) return;
    return (text: string) => {
      for (const [, spoken] of text.matchAll(/(?=(\p{Script=Han}{3}))/gu)) {
        const title = alternatives.get(spoken);
        if (title) return { spoken, title };
      }
    };
  }

  return { english, search, quote, sharedTerms, firstHeading, nearPhrase, leansForward, reorderedTitle };
}
export type Index = ReturnType<typeof indexPages>;

export const mentions = (text: string, fragment: string) => tokens(text).has(fragment);

export function relative(hit: Hit, ranked: Hit[]) {
  const competitor = ranked[0] === hit ? ranked[1] : ranked[0];
  return 1 - (competitor?.mass ?? 0) / hit.mass;
}
export function strength(hit: Hit, margin: number) {
  // A heuristic, not a calibrated posterior. Close contenders and single
  // matches stay below the UI's 0.55 weak-evidence boundary.
  const cap = hit.count === 1 ? 0.45 : margin < 0.15 ? 0.53 : 0.97;
  return Math.min(cap, ((1.18 * hit.mass) / (hit.mass + 1.45)) * (0.66 + 0.34 * Math.max(0, margin)));
}
export function supports(hit: Hit) {
  return (
    hit.heading >= 0.48 ||
    hit.identifier ||
    (hit.count >= 2 && hit.mass >= 1.2 && (hit.unique > 0 || hit.mass >= 2.25))
  );
}

const photoIndices = new WeakMap<Slide[], Index>();
// Function words alone should neither link short cues nor relocate a photo.
const generic =
  /^(?:如果|还有|有一|一个|有个|只有|这种|这些|可以|因为|所以|什么|如何|我们|需要|应该|通过|进行|是否|则是|就是|作用|必须|一下|以及|对于|这样|那么|没有|下面|上面|一种|时候|第一|第二|几个|其他|其中|但是|方法|内容|同一|不同|表示)$/;
export function suggestPhoto(
  slides: Slide[],
  ocr: string,
): { page: number; confidence: number; reason: string } | null {
  if (!slides.length || !ocr.trim()) return null;
  const text = limit(ocr, 6144);
  let index = photoIndices.get(slides);
  if (!index) {
    index = indexPages(slides);
    if (Object.isFrozen(slides)) photoIndices.set(slides, index);
  }
  const ranked = index.search(text);
  const hit = ranked[0];
  if (!hit || !supports(hit) || !hit.unique) return null;
  const margin = relative(hit, ranked);
  if (margin < 0.15) return null;
  const quote = index.quote(hit.page, text);
  if (!quote || !Array.from(quote.matchAll(/「([^」]+)」/g), (m) => m[1]).some((s) => !generic.test(s)))
    return null;
  const confidence = Math.min(
    strength(hit, margin),
    hit.count <= 2 && !hit.heading && !hit.identifier ? 0.53 : 1,
  );
  return {
    page: hit.page,
    confidence,
    reason: '照片与本页共有' + quote + (confidence < 0.55 ? '，依据较少，请核对' : ''),
  };
}
