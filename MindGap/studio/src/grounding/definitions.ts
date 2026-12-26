import type { Lesson, Slide, Term } from '../core/model.ts';
import { definitionLines } from './collect.ts';
import { definition } from './relations.ts';

export const termKey = (s: string) => s.trim().toLowerCase();
type Evidence = { page: number; quote: string };
type Entry = { meaning: string; sources: Evidence[] };
type Candidate = { name: string; meaning: string; quote: string };

// The tutor can use comparisons, assumptions and examples. A ready-to-save
// definition needs a named subject and an explicit, affirmative statement.
function read(slide: Slide) {
  const result: Candidate[] = [];
  if (/^(?:练习|问题|题目|测验|作业|例题|辨误|纠错|反例)/.test(slide.title)) return result;
  const seen = new Set<string>();
  for (const { body, quote } of definitionLines(slide.title, slide.text)) {
    if (seen.has(body)) continue;
    seen.add(body);
    const s = body.replace(/^[-*]\s+|^\d{1,2}[、.）)]\s*/, '').replace(/\*\*|\x60|[“”「」]/g, '');
    const denied = /^(.{2,26}?)(?:并非|并?不(?:是|指|等于)| is not )/i.exec(s);
    if (denied) {
      result.push({ name: termKey(denied[1]), meaning: '', quote });
      continue;
    }
    const def = definition(s);
    if (!def || !/^(?:是|是指|指的是|指|定义为|is defined as|refers to)$/i.test(def.verb.trim())) continue;
    const { name, description } = def;
    if (
      !/^[\p{L}][\p{L}\p{N}_ -]{1,25}$/u.test(name) ||
      /^(?:在|对于|而|但是|其实|这里|今天|上面|这个|这些|我们|他们|错误|答案|例如|反例|比如|假如|注意|请|假定|例题|有人|可能)|(?:可|可能|应该|也许|应当|一般|通常|未必|不一定|的|可以|主要|并|常)$/.test(
        name,
      ) ||
      /(?:[；;]|不是|并非|错误|不正确|不成立|未必|不一定|而是|可能|应该|据说|(?:吗|呢|吧)$)/.test(s) ||
      /^(?:不|非|没有|如图|一个例子|指的|什么|谁|指令|如下|某种|上述|同上|待定|未知|它|这样)/.test(
        description,
      ) ||
      description.length < 3 ||
      !/[\p{L}]/u.test(description) ||
      (def.verb === '是' && !/的.|一[种类组项门个]|之比/.test(description)) ||
      /[，,].{1,26}(?:是|指|定义为)/.test(description)
    )
      continue;
    result.push({ name: termKey(name), meaning: description, quote });
  }
  return result;
}

// The vault uses immutable slide arrays. Playback, note edits and asking a
// question keep the same index. Correcting one page only reparses that page.
const pageCache = new WeakMap<Slide, Candidate[]>();
const lessonCache = new WeakMap<Slide[], Map<string, Entry>>();
function entries(slides: Slide[]) {
  const cached = lessonCache.get(slides);
  if (cached) return cached;
  const index = new Map<string, Entry>();
  slides.forEach((slide, page) => {
    const candidates = pageCache.get(slide) ?? read(slide);
    pageCache.set(slide, candidates);
    for (const { name, meaning, quote } of candidates) {
      const prior = index.get(name);
      if (!prior) index.set(name, { meaning, sources: [{ page, quote }] });
      else if (prior.meaning !== meaning && prior.sources.length === 1) prior.sources.push({ page, quote });
    }
  });
  // A denial alone is never a definition. When two statements disagree,
  // keep both sources visible but offer neither as the answer.
  for (const [name, row] of index) if (!row.meaning && row.sources.length === 1) index.delete(name);
  lessonCache.set(slides, index);
  return index;
}

export function definitionFor(l: Lesson, term: string) {
  if (l.sample) return;
  const entry = entries(l.slides).get(termKey(term));
  if (!entry || !entry.sources.every((s) => l.slides[s.page]?.text.includes(s.quote))) return;
  return entry.sources;
}

// Keep the dictionary and the read-only candidates separate. Matching
// scales with the text and possible lengths, not every word in a textbook.
type Lexicon = Map<string, Map<number, Set<string>>>;
const lexicons = new WeakMap<Term[] | Slide[], Lexicon>();
function lexicon(owner: Term[] | Slide[], names: () => Iterable<string>) {
  const cached = lexicons.get(owner);
  if (cached) return cached;
  const words: Lexicon = new Map();
  for (const name of names()) {
    if (!name || name.length > 180) continue;
    const lengths = words.get(name[0]) ?? new Map<number, Set<string>>();
    const bucket = lengths.get(name.length) ?? new Set<string>();
    bucket.add(name);
    lengths.set(name.length, bucket);
    words.set(name[0], lengths);
  }
  lexicons.set(owner, words);
  return words;
}

function match(words: Lexicon | undefined, lower: string, at: number, best: number) {
  const sizes = words?.get(lower[at]);
  if (!sizes) return best;
  const latin = /[a-z0-9_]/;
  if (latin.test(lower[at]) && latin.test(lower[at - 1] ?? '')) return best;
  for (const [size, bucket] of sizes) {
    if (size <= best || !bucket.has(lower.slice(at, at + size))) continue;
    if (latin.test(lower[at + size - 1]) && latin.test(lower[at + size] ?? '')) continue;
    best = size;
  }
  return best;
}

export function* termsIn(l: Lesson, text: string, includeSlides: boolean) {
  const saved = lexicon(l.terms, () => l.terms.map((t) => termKey(t.term)));
  const auto = includeSlides && !l.sample ? lexicon(l.slides, () => entries(l.slides).keys()) : undefined;
  if (!saved.size && !auto?.size) return;
  // Never translate offsets from a longer Unicode case fold to the original.
  const folded = text.toLowerCase();
  const lower = folded.length === text.length ? folded : text;
  for (let at = 0; at < text.length;) {
    const size = match(auto, lower, at, match(saved, lower, at, 0));
    if (size) yield { at, term: text.slice(at, at + size) };
    at += size || 1;
  }
}

// Used for native reader text runs and rich content that isn't annotated
// inline. Selection and formula handling happen before the caret lookup.
export function termAt(l: Lesson, raw: string, offset: number) {
  const from = Math.max(0, offset - 181);
  const text = raw.slice(from, offset + 181);
  let edge = '';
  for (const { at, term } of termsIn(l, text, true)) {
    if (from + at > offset) break;
    if (from + at + term.length > offset) return term;
    if (from + at + term.length === offset) edge = term;
  }
  return edge;
}
