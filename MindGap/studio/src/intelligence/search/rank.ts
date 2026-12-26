import type { Lesson, Source } from '../../core/model.ts';
import {
  centered,
  citation,
  fields,
  location,
  materials,
  passages,
  width,
  type Material,
} from './passages.ts';

export type Focus = { lesson: string; page: number };
const fold = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
const fillers =
  /为什么|怎么(?:样|办)?|如何|怎样|什么(?:意思)?|是什么意思|是不是|有哪些|哪一个|能不能|可不可以|请问|是否|讲一下|解释一下|告诉我|举个例子|应该|我们|这(?:个|一页|页)|一下|一个|可以|[的了着是在把将就和与请吗呢呀]|\s+/gu;
const roman = /[a-z0-9_]/i;
const fillerWords = new Set([
  'a',
  'an',
  'the',
  'in',
  'at',
  'on',
  'of',
  'to',
  'is',
  'are',
  'how',
  'what',
  'does',
  'why',
  'do',
  'for',
  'and',
  'or',
  'can',
  'it',
]);

function positionOf(s: string, part: string) {
  for (let i = s.indexOf(part); i >= 0; i = s.indexOf(part, i + 1)) {
    if (roman.test(part[0]) && roman.test(s[i - 1] ?? '')) continue;
    if (roman.test(part.at(-1)!) && roman.test(s[i + part.length] ?? '')) continue;
    return i;
  }
  return -1;
}

/** Bigrams and intact Latin identifiers carry evidence. Single characters
 * from longer queries can aid discovery but do not prove a match. */
export function queryOf(raw: string) {
  const query = raw
    .trim()
    .replace(
      /^(?:你好[，,\s]*)?(?:请你?|麻烦你?|帮我|能不能|可不可以|讲解一下|解释一下|说说|讲讲|问一下|告诉我)+/u,
      '',
    )
    .trim();
  const normalized = fold(query);
  const phrase = normalized
    .replace(/^(?:问|关于|解释|什么是|什么叫|讲解|为什么|如何|怎么|求(?=.{1,30}的))\s*/, '')
    .replace(/[。！？?!，,\s]+$/gu, '')
    .replace(/(?:是什么意思|是什么|的含义|有什么用|怎么理解|怎么算|为什么|呢|吗)$/u, '')
    .trim();
  // For a compound request “X 的 Y”, matching X alone is weak evidence.
  // This matters especially when the user asks for a particular artifact
  // (a timetable, a reading list), not just the subject of a lesson.
  const head = /^.{2,}的(\p{Script=Han}{3,8})$/u.exec(phrase)?.[1];
  const significant = head && !/(?:方法|方式|原理|过程|意义|特征|条件|原因|区别|性质|作用)$/u.test(head);
  const tokens = new Set<string>(),
    chars = new Set<string>();
  const words =
    normalized.replace(fillers, ' ').match(/[\p{Script=Han}]+|[\p{Script=Latin}\p{Script=Greek}\p{N}_]+/gu) ??
    [];
  for (const word of words) {
    if (/^\p{Script=Han}/u.test(word)) {
      const units = Array.from(word);
      for (const ch of units) chars.add(ch);
      for (let i = 1; i < units.length; i++) tokens.add(units[i - 1] + units[i]);
    } else if (!fillerWords.has(word)) tokens.add(word);
  }
  if (!tokens.size && chars.size === 1) tokens.add(chars.values().next().value!);
  function compare(s: string) {
    let hits = 0,
      loose = 0;
    let start = Infinity;
    let incomplete = !!significant;
    for (const term of tokens) {
      const pos = positionOf(s, term);
      if (pos < 0) continue;
      start = Math.min(start, pos);
      if (incomplete && head?.includes(term)) incomplete = false;
      hits++;
    }
    for (const ch of chars) if (s.includes(ch)) loose++;
    const pos = phrase ? positionOf(s, phrase) : -1;
    const exact = pos >= 0;
    const coverage = tokens.size ? hits / tokens.size : 0;
    const weak = chars.size ? loose / chars.size : 0;
    const lexical = exact ? 1 : coverage * (incomplete ? 0.35 : 0.8);
    return { lexical, weak, hits, exact, incomplete, start: exact ? pos : start };
  }
  return { query, phrase, compare, usable: tokens.size + chars.size > 0 };
}

type Query = ReturnType<typeof queryOf>;
export type Candidate = {
  owner: Material;
  quote: string;
  doc: string;
  id: string;
  rank: number;
  local: number;
  lexical: number;
  weak: number;
  hits: number;
  exact: boolean;
  incomplete: boolean;
};

/** Bounded, stable, quote-deduplicated shortlist. Repeating a footer cannot
 * crowd out the rest of a lecture. */
function shortlist(size: number) {
  const rows: Candidate[] = [];
  const seen = new Map<string, Candidate>();
  function offer(row: Candidate) {
    if (rows.length === size && row.rank <= rows.at(-1)!.rank) return;
    const prev = seen.get(row.id);
    if (prev) {
      if (prev.rank >= row.rank) return;
      rows.splice(rows.indexOf(prev), 1);
    }
    let lo = 0,
      hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (rows[mid].rank >= row.rank) lo = mid + 1;
      else hi = mid;
    }
    rows.splice(lo, 0, row);
    seen.set(row.id, row);
    if (rows.length > size) seen.delete(rows.pop()!.id);
  }
  return { rows, offer };
}

/** Inspect every original field. Keep strong matches globally, plus an
 * independent quota per lesson. A strided sample retains the beginning,
 * middle and end even when a synonym has zero lexical overlap. */
export type SelectText = (owner: Material, quote: string) => string;
export async function candidates(ls: Lesson[], q: Query, focus?: Focus, select?: SelectText) {
  const strongest = shortlist(96);
  const groups: Candidate[][] = [];
  const quota = Math.max(3, Math.ceil(112 / ls.length));
  let started = performance.now(),
    scanned = 0;
  for (const l of ls) {
    const local = shortlist(quota);
    const samples: Candidate[] = [];
    let stride = 1,
      position = 0,
      last: Candidate | undefined;
    for (const owner of materials(l)) {
      const near = focus?.lesson === l.id ? (location(owner) === focus.page ? 0.025 : 0.005) : 0;
      const heading = owner.title.trim();
      const title = heading && !/^第\s*\d+\s*页$/.test(heading) ? heading : '';
      const headingMatch = title ? q.compare(fold(title)) : undefined;
      for (const field of fields(owner)) {
        let exact = false;
        const record = (quote: string, first: boolean) => {
          if (select) {
            quote = select(owner, quote);
            if (!quote) return;
          }
          let normalized = fold(quote);
          if (!normalized || !/[\p{L}\p{N}]/u.test(normalized)) return;
          let evidence = q.compare(normalized);
          if (
            evidence.start >= 20 &&
            evidence.start < normalized.length &&
            normalized.length === quote.length
          ) {
            const before = quote.slice(0, evidence.start);
            const start = before.search(/[^。？！；\n]*$/u);
            const suffix = quote.slice(start).trimStart();
            if (start > 0 && suffix.length >= 8 && !/^(?:这|其|该|因此|而|所以|它|比如|例如)/u.test(suffix)) {
              quote = suffix;
              normalized = fold(quote);
              evidence = q.compare(normalized);
            }
          }
          exact ||= evidence.exact;
          const includeTitle = title && first && !quote.includes(title) && title.length <= 30;
          const doc = includeTitle ? title.replace(/[。？！!?]+$/u, '') + '。' + quote : quote;
          const headingBonus = first ? (headingMatch?.lexical ?? 0) * 0.14 : 0;
          const row: Candidate = {
            ...evidence,
            owner,
            quote,
            doc,
            id: normalized.replace(/\s+/g, ''),
            local: near,
            rank: evidence.lexical + evidence.weak * 0.11 + near + headingBonus,
          };
          strongest.offer(row);
          local.offer(row);
          if (position++ % stride === 0) {
            samples.push(row);
            if (samples.length > quota * 2) {
              samples.splice(0, samples.length, ...samples.filter((_, i) => i % 2 === 0));
              stride *= 2;
            }
          }
          last = row;
        };
        let first = true;
        for (const quote of passages(field)) {
          record(quote, first);
          first = false;
          if (++scanned % 128 === 0 && performance.now() - started >= 12) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            started = performance.now();
          }
        }
        // A phrase can straddle a forced cut or two sentences. Include a
        // window centered on the actual hit rather than a page prefix.
        if (!exact && field.length > width && q.phrase) {
          const pos = field.toLowerCase().indexOf(q.phrase);
          if (pos >= 0) record(centered(field, pos, q.phrase.length, width), false);
        }
        if (!exact && headingMatch?.exact && heading !== field)
          record(
            centered(heading, Math.max(0, heading.toLowerCase().indexOf(q.phrase)), q.phrase.length, width),
            false,
          );
      }
    }
    if (!last) continue;
    const interleaved: Candidate[] = [];
    // Endpoints, then progressively denser, evenly spaced samples.
    const span = [last, samples[0]];
    for (let pieces = 2; pieces < samples.length * 2; pieces *= 2)
      for (let i = 1; i < pieces; i += 2) span.push(samples[Math.floor((i * samples.length) / pieces)]);
    for (let i = 0; i < Math.max(local.rows.length, span.length); i++) {
      if (local.rows[i]) interleaved.push(local.rows[i]);
      if (span[i]) interleaved.push(span[i]);
    }
    groups.push(interleaved);
  }
  const selected: Candidate[] = [];
  const seen = new Set<string>();
  let remaining = 3400;
  function pick(row: Candidate) {
    if (seen.has(row.id) || selected.length >= 96) return;
    const cost = Math.min(row.doc.length, 510) + 8;
    if (cost > remaining) return;
    remaining -= cost;
    selected.push(row);
    seen.add(row.id);
  }
  // Relevance and discovery are separate channels. An exact hit always has
  // a route to the model; one large course does not own the entire budget.
  for (const row of strongest.rows.slice(0, 8)) if (row.lexical) pick(row);
  groups.sort((a, b) => b[0].rank - a[0].rank);
  const slots = groups.map(() => 0);
  let top = 0;
  for (let round = 0; round < quota * 6 + 4 && remaining >= 9 && selected.length < 96; round++) {
    if (round >= 2) for (let i = 0; i < 3 && top < strongest.rows.length; i++) pick(strongest.rows[top++]);
    let more = false;
    for (const [i, pool] of groups.entries()) {
      while (slots[i] < pool.length && seen.has(pool[slots[i]].id)) slots[i]++;
      if (slots[i] < pool.length) {
        more = true;
        pick(pool[slots[i]++]);
      }
    }
    if (!more && top === strongest.rows.length) break;
  }
  return selected;
}

export function best(rows: Candidate[], sims: number[] | undefined, limit: number): Source[] {
  if (limit < 1) return [];
  const baseline =
    sims && sims.length >= 8 ? [...sims].sort((a, b) => a - b)[Math.floor(sims.length / 2)] : 0;
  const hits = rows
    .map((row, i) => {
      const sem = sims?.[i] ?? 0;
      // A classroom question may be worth finding but is a weak explanation.
      const asks = /^[^。！？!?\n]+[?？]$/u.test(row.quote);
      const score =
        sem + row.lexical * 0.32 + row.weak * 0.055 + row.local + (row.exact ? 0.06 : 0) - (asks ? 0.055 : 0);
      const strong = row.exact || row.lexical >= 0.42;
      const margin = sem - baseline;
      // Compare to the library's own background. Topic drift tends to give
      // many mediocre scores; the current page is never evidence on its own.
      const minimum = row.incomplete
        ? 0.6
        : row.lexical >= 0.15 && row.weak >= 0.4
          ? 0.43
          : row.hits > 0
            ? 0.46
            : row.weak >= 0.3
              ? 0.5
              : 0.57;
      const relevant =
        strong || (!!sims && (sem >= 0.65 || (sem >= minimum && margin >= (minimum >= 0.57 ? 0.12 : 0.09))));
      return { row, score, relevant };
    })
    .filter((h) => h.relevant)
    .sort((a, b) => b.score - a.score);
  const result: Source[] = [];
  const owners = new Set<Material>();
  for (const { row } of hits) {
    if (owners.has(row.owner)) continue;
    result.push(citation(row.owner, row.quote));
    owners.add(row.owner);
    if (result.length >= limit) break;
  }
  return result;
}
