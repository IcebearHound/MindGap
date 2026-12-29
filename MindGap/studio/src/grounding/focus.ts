import { queryOf } from '../intelligence/search/rank.ts';
import { subject } from '../intelligence/voice.ts';
import { type GuideInput, type Request, key } from './ask.ts';
import type { Passage } from './collect.ts';
import { compared, cues, expands } from './goals.ts';
import { scope, limit } from './limits.ts';
import type { Need } from './requirement.ts';

export type Similarity = (query: string, sentences: string[]) => Promise<number[]>;
type Candidate = {
  p: Passage;
  hit: ReturnType<Request['lookup']['compare']>;
  prior: number;
  situated: boolean;
};
type Scored = Candidate & { sim: number; score: number };
export type Focus = { main: Passage; used: Passage[]; compare: boolean; basis?: Passage };
const follow =
  /^(?:此外|前者|后者|上述|因此|所以|从而|这(?:说明|样|时|就|也)|它|其[中余]|而这|据此|由此|该结果|二者)/;
const example = /^(?:例如|比如|举例|例[:：]|以.+为例)/;
const normalize = (s: string) => s.normalize('NFKC').toLowerCase();

// Spend the on-device budget on full statements. Don't let a long page
// crowd out all of the shorter sources just because it appeared first.
function shortlist(
  input: GuideInput,
  q: Request,
  passages: Passage[],
  activity?: string,
  scope?: ReadonlySet<Passage>,
) {
  const rows: Candidate[] = [];
  const match = cues(input.question, q);
  for (const p of passages) {
    if (p.warnings.length || p.ref.kind === '词条' || (q.wanted && p.ref.kind !== q.wanted)) continue;
    if (p.body.length < 5 || (key(p.heading) === key(p.body) && !/[。！？.!?]$/.test(p.ref.quote))) continue;
    if (!q.counter && /^反例[：:，,\s]/.test(p.body)) continue;
    const hit = q.lookup.compare(normalize(p.body));
    // An example containing the person's name can resemble both halves
    // more closely than the instructions. Require the object *and* an
    // operation, using the heading for scope, never as an answer.
    let task = 0;
    if (activity) {
      const subject = activity.slice(1);
      const named = p.body.replaceAll('的', '').includes(subject);
      const section = p.heading.replaceAll('的', '').includes(subject);
      const action = p.body.includes(activity[0]);
      if ((!named && !section) || (!action && !/应|须|需要|不能|不得|不许|要先|请先|改为/.test(p.body)))
        continue;
      task = (named ? 0.09 : 0.04) + (action ? 0.12 : 0);
    }
    // In a multi-clause situation the last 的 often belongs to the example,
    // not to a missing attribute like “实验的参考书目”.
    if (/[,，;；？?]/.test(q.name)) hit.incomplete = false;
    const situated = !!scope?.has(p);
    const prior =
      p.boost * 0.008 +
      (situated ? 0.2 : 0) +
      task +
      (p.ref.page === input.page ? 0.002 : 0) +
      match(p) +
      (q.mode === 'example' && example.test(p.body) ? 0.03 : 0);
    rows.push({ p, hit, prior, situated });
  }
  const rank = (c: Candidate) => c.hit.lexical + c.hit.weak * 0.16 + c.prior * 3;
  rows.sort((a, b) => rank(b) - rank(a));
  const selected: Candidate[] = [];
  const seen = new Set<number>();
  let budget = 1800;
  const add = (c: Candidate) => {
    const cost = c.p.body.length + 6;
    if (cost > budget || selected.length >= 40 || selected.includes(c)) return;
    budget -= cost;
    selected.push(c);
  };
  for (const r of rows)
    if (!seen.has(r.p.ref.page)) {
      add(r);
      seen.add(r.p.ref.page);
    }
  for (const r of rows) add(r);
  return selected;
}

function credible(c: Scored, median: number, q: Request) {
  const { sim, hit } = c;
  if (c.situated && hit.hits >= 2 && !hit.incomplete) return true;
  if (hit.exact || (!hit.incomplete && hit.lexical >= 0.42)) return true;
  if (!sim) return hit.hits >= 2 && hit.weak >= 0.45 && !hit.incomplete;
  if (sim >= 0.71) return true;
  if (hit.incomplete && sim < 0.65) return false;
  if (sim >= 0.61 && hit.hits > 0) return true;
  if (c.prior >= 0.1 && ((hit.hits >= 1 && sim >= 0.53) || (sim >= 0.62 && hit.weak >= 0.13))) return true;
  const margin = sim - median;
  // Questions in everyday words often name the section, not the
  // technical term in its answer. A role match alone never suffices.
  if (
    c.prior >= 0.1 &&
    sim >= Math.max(0.53, median) &&
    !hit.incomplete &&
    q.lookup.compare(key(c.p.heading)).hits >= 2
  )
    return true;
  if (hit.hits >= 2 && hit.weak >= 0.38 && sim >= 0.55 && margin >= 0.065) return true;
  if (hit.hits > 0) return sim >= (hit.hits === 1 && hit.weak < 0.3 ? 0.57 : 0.49) && margin >= 0.09;
  return sim >= 0.56 && margin >= 0.095 && (c.prior > 0.03 || hit.weak >= 0.16 || sim >= 0.62);
}

// The same word in two similar names cannot count as both definitions.
function covers(p: Passage[], pair: string[]) {
  const lines = key(p.map((x) => x.body).join('。'));
  const [a, b] = pair.map((s, i) => {
    const name = key(s)
      .replace(/分别.+$/, '')
      .replace(/的(?:作用|意义|用途|适用范围|原理|特点|要求|含义|关系)$/, '');
    return i === 0 ? name.replace(/^[^，,]{1,12}(?:的|对)(?=.{2,8}$)/, '') : name;
  });
  return [a, b].every((s, i) => {
    if (lines.includes(s)) return true;
    const other = i ? a : b;
    const own = [...s].filter((x) => !other.includes(x) && !'的了是什么有吗呢也就都和对与分别'.includes(x));
    const m = queryOf(s).compare(lines);
    return (
      m.hits > 0 && (m.weak >= 0.4 || m.hits >= 2) && (!own.length || own.some((x) => lines.includes(x)))
    );
  });
}

function meaning(p: Passage, main: Passage, q: Request) {
  for (const part of p.body.split(/[,，;；]/)) {
    const m = /^([^：:]{2,30}?)(?:指的是|定义为|是指|指(?!标|数|向|令)|表示|衡量|反映|等于|是(?!否))/.exec(
      part,
    );
    if (!m) continue;
    for (let n = Math.min(m[1].length, 16); n >= 2; n--) {
      const label = m[1].slice(-n);
      if (main.body.includes(label) && q.name.includes(label)) return true;
    }
  }
  return false;
}

function group(pool: Scored[], top: Scored, q: Request, question: string): Focus | undefined {
  const main = top.p;
  const scoped = scope.test(question) && limit.test(main.body);
  const adjacent = (a: Passage, b: Passage) => a.next === b || b.next === a;
  const list = [main];
  const add = (p?: Passage) => {
    if (p && !list.some((x) => x.body === p.body)) list.push(p);
  };
  const prev = pool.find((c) => c.p.next === main);
  const comparison = compared(question, q);
  const comparing = !!comparison;
  const near = pool.filter(
    (c) =>
      c !== top &&
      c.p.body !== main.body &&
      (c.sim >= Math.max(0.5, top.sim - 0.2) || c.hit.lexical >= 0.28 || (!top.sim && c.hit.hits >= 2)),
  );
  const gain = (c: Scored) => q.lookup.compare(normalize(main.body + '。' + c.p.body)).hits - top.hit.hits;
  let basis: Passage | undefined;
  if (comparison) {
    const { pair } = comparison;
    const alternatives = near.filter((c) => gain(c) > 0 && (!pair || covers([main, c.p], pair)));
    const utility = (c: Scored) =>
      c.score +
      Math.min(gain(c), 4) * 0.045 +
      (adjacent(main, c.p) ? 0.045 : 0) +
      (pair?.some((term) => c.p.body.includes(term) && !main.body.includes(term)) ? 0.17 : 0);
    const other = alternatives.sort((a, b) => utility(b) - utility(a))[0];
    if (!pair || !pair.every((x) => main.body.includes(x))) add(other?.p);
    if (pair && !covers(list, pair)) return;
    if (
      !pair &&
      list.length === 1 &&
      q.mode === 'compare' &&
      !/[，,;；].+(?:而|则|相比|不同|分别)/.test(main.body)
    )
      return;
  }
  // A hypothetical premise next to its conclusion defines when it applies.
  // Preserve that premise even if the student has not used the same words.
  if (
    prev &&
    /^(?:假定|假设|设想|假如|已知|这里约定|本例中)/.test(prev.p.body) &&
    (q.mode === 'cause' || near.includes(prev)) &&
    !example.test(main.body)
  )
    add(prev.p);
  if (q.mode === 'cause' && !/还是/.test(question)) {
    const illustration = prev && example.test(prev.p.body) ? prev.p : undefined;
    add(illustration);
    basis = pool.find(
      (c) =>
        c !== top &&
        c.p !== illustration &&
        c.p.ref.page === main.ref.page &&
        c.hit.hits > 0 &&
        meaning(c.p, main, q),
    )?.p;
    if (!basis)
      basis = near.find(
        (c) => adjacent(main, c.p) && /^(?:因为|由于|所以|因此|为了|原因|这是因为)/.test(c.p.body),
      )?.p;
    add(basis);
  }
  if (
    prev &&
    (follow.test(main.body) ||
      (!scoped && /^(?:只有|仅当)/.test(main.body) && near.includes(prev) && gain(prev) > 0))
  )
    add(prev.p);
  // Scenario descriptions can outrank the rule that resolves them. Keep
  // an intervening step only across verified consecutive source boundaries.
  if (list.length === 2) {
    const middle = near.find((c) => adjacent(c.p, list[0]) && adjacent(c.p, list[1]));
    if (middle && (middle.hit.hits > 0 || follow.test(list[1].body))) add(middle.p);
  }
  if (list.length === 1 && !/还是/.test(question)) {
    const qualifier = pool.find(
      (c) =>
        adjacent(main, c.p) &&
        expands(question, main.body, c.p.body) &&
        (c.sim >= Math.max(0.43, top.sim - 0.14) || c.hit.lexical >= 0.28),
    );
    add(qualifier?.p);
    const next = near.find((c) => c.p === main.next && c.sim >= top.sim - 0.12 && gain(c) > 0);
    if (
      next &&
      !scoped &&
      (/^(?:只有|仅当|为此|因此|所以|这样|这时|此时|若|如果|遇到|具体|计算|按规定)/.test(next.p.body) ||
        /怎么办|怎么处理|怎么算/.test(question))
    )
      add(next.p);
  }
  if (follow.test(main.body) && !prev && !basis) return;
  const ordered = list.sort(
    (a, b) => a.ref.page - b.ref.page || a.ref.time - b.ref.time || (a.at ?? 0) - (b.at ?? 0),
  );
  return { main, used: ordered, compare: comparing, basis };
}

export async function focus(
  input: GuideInput,
  q: Request,
  passages: Passage[],
  need?: Need,
  semantic?: Similarity,
  activity?: string,
  scope?: ReadonlySet<Passage>,
) {
  // A choice rule or a number from an adjacent topic is not a candidate
  // when the student explicitly names one section of the handout.
  const requested = key(input.question);
  const headings = new Set(
    input.lesson.slides.map((s) => key(s.title)).filter((s) => s.length >= 3 && requested.includes(s)),
  );
  const only = headings.size === 1 ? [...headings][0] : undefined;
  const valid = (p: Passage) =>
    !need ||
    (need.supports(p.body) &&
      (!only || key(p.body).includes(only) || key(input.lesson.slides[p.ref.page].title) === only));
  // A named order already binds the two operands, property and predicate.
  // Find it before truncating the semantic budget to the best topic hits.
  const rows = shortlist(input, q, need?.namedOrder ? passages.filter(valid) : passages, activity, scope);
  if (need?.namedOrder) {
    const direct = rows.map((c) => c.p).filter((p, i, all) => all.findIndex((r) => r.body === p.body) === i);
    if (!direct.length) return;
    return { main: direct[0], used: direct.slice(0, 3), compare: true };
  }
  if (!rows.some((c) => valid(c.p))) return;
  const prompt = subject(input.question).slice(0, 240);
  const values = semantic
    ? await semantic(
        prompt,
        rows.map((r) => r.p.body),
      )
    : [];
  const median = values.length >= 6 ? [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] : 0;
  const pool = rows
    .map((c, i) => {
      const sim = values[i] ?? 0;
      const score = sim + c.hit.lexical * (sim ? 0.2 : 1) + c.hit.weak * (sim ? 0.06 : 0.15) + c.prior;
      return { ...c, sim, score };
    })
    .sort((a, b) => b.score - a.score);
  const top = pool.find((c) => (!scope || c.situated) && valid(c.p) && credible(c, median, q));
  return top && group(pool, top, q, prompt);
}
