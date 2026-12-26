import { contrast, facts, fold } from '../recall/facts.ts';
import { key, contains, type GuideInput, type Request } from './ask.ts';
import type { Reading, Definition } from './relations.ts';

type Ranked = { item: Reading; score: number };
export type Plan = {
  main: Reading;
  other?: Reading;
  pair?: [Definition, Definition];
  check?: string;
  extra?: Reading;
};

function link(item: Reading, q: Request) {
  const {
    text,
    passages: [p],
    relation: r,
  } = item;
  const name = key(q.name);
  if (!name) return 0;
  const label = r.kind === 'definition' ? key(r.def.name) : '';
  if (label === name) return 10;
  const body = key(text);
  if (contains(body, name)) return 8;
  if (q.linked) return q.linked.every((t) => contains(body, t)) ? 7 : -1;
  if (q.selected && body.length >= 6 && name.includes(body)) return 7;
  const detail = /(?:的|有哪些|有什么)([\p{Script=Han}]{2,12})$/u.exec(name)?.[1];
  if (detail && !/关系|条件|作用|意义|特征|原理|步骤|方法|过程|性质/.test(detail) && !body.includes(detail))
    return -1;
  // Headings can locate a process or a rule, but a mention in the slide title
  // alone cannot establish the meaning of a term or answer an off-topic query.
  if ((r.kind === 'steps' || r.kind === 'rule' || r.kind === 'cause') && contains(key(p.heading), name))
    return 4;
  if (r.kind === 'steps' && name.length >= 4 && q.lookup.compare(key(p.heading)).lexical >= 0.5) return 4;
  if (name.length < 3) return -1;
  const m = q.lookup.compare(text.normalize('NFKC').toLowerCase());
  if (m.incomplete || m.hits < 2 || m.lexical < 0.43) return -1;
  return m.lexical * 7;
}

function rank(rows: Reading[], input: GuideInput, q: Request) {
  const pool: Ranked[] = [];
  for (const item of rows) {
    const {
      passages: [p],
      relation: r,
    } = item;
    const { ref } = p;
    if (q.wanted && q.wanted !== ref.kind) continue;
    if (
      q.numeric &&
      !/[\d０-９]|[一二两三四五六七八九十零百千万]+(?:毫|千|兆)?(?:秒|米|克|度|赫|伏|瓦|次|个)/.test(
        item.text,
      )
    )
      continue;
    if (!q.name && ref.page !== input.page) continue;
    if (r.kind === 'counter' && !q.counter) continue;
    const overlap = link(item, q);
    if (overlap < 0) continue;
    if (
      p.warnings.length &&
      (overlap < 7 ||
        p.warnings.length > 1 ||
        (/自动/.test(p.warnings[0]) &&
          /[\d０-９]|大于|小于|超过|单位是|百分|不得|不低于|[一二两三四五六七八九十零百千万]+(?:毫|千|兆)?(?:秒|米|克|度|赫|伏|瓦|次|个)/.test(
            item.text,
          )))
    )
      continue;
    let score = overlap + p.boost + (ref.page === input.page ? 1 : 0);
    if (ref.kind === '课件') score += 2;
    if (p.warnings.length) score -= 9;
    if ((q.mode === r.kind && r.kind !== 'example') || (q.mode === 'define' && r.kind === 'definition'))
      score += 6;
    if (r.kind === 'rule' || r.kind === 'steps' || r.kind === 'compare' || r.kind === 'cause') score += 1.5;
    if (r.kind === 'definition') score += !q.name && contains(key(p.heading), key(r.def.name)) ? 3 : 1;
    if (r.kind === 'point') score -= 2;
    if (r.kind === 'example' || r.kind === 'analogy' || r.kind === 'counter') score -= 4;
    if (q.mode === 'example' && p.next && /^(?:例如|比如|举例|例子|例[:：])/.test(p.next.body)) score += 2;
    if (q.selected && key(item.text).includes(key(q.selected))) score += 6;
    pool.push({ item, score });
  }
  pool.sort((a, b) => b.score - a.score);
  return pool;
}

function comparison(rows: Reading[], q: Request): Plan | undefined {
  const [a, b] = q.pair!.map(key);
  if (a === b) return;
  const choices = new Map<string, Ranked>();
  for (const item of rows) {
    const {
      passages: [p],
      relation: r,
    } = item;
    if (p.warnings.length || (q.wanted && p.ref.kind !== q.wanted)) continue;
    if (r.kind === 'compare') {
      const [x, y] = r.pair;
      const names = r.pair.map((v) => key(v.name));
      if (names.includes(a) && names.includes(b))
        return { main: item, pair: names[0] === a ? [x, y] : [y, x] };
    }
    if (r.kind !== 'definition') continue;
    const term = key(r.def.name);
    if (term !== a && term !== b) continue;
    const score = p.boost + (p.ref.kind === '课件' ? 2 : 0);
    if ((choices.get(term)?.score ?? -1) < score) choices.set(term, { item, score });
  }
  const main = choices.get(a)?.item,
    other = choices.get(b)?.item;
  if (!main || !other || main.relation.kind !== 'definition' || other.relation.kind !== 'definition') return;
  return { main, other, pair: [main.relation.def, other.relation.def] };
}

export function difference(a: Reading, b: Reading) {
  const left = a.relation,
    right = b.relation;
  if ([left, right].some((r) => r.kind === 'example' || r.kind === 'counter' || r.kind === 'analogy')) return;
  if (left.kind === 'rule' && right.kind === 'rule') {
    const then = (s: string) => key(s).replace(/才|则|就|那么/g, '');
    if (then(left.then) === then(right.then)) {
      if (key(left.when) !== key(right.when))
        return '两处给出的前提不同，先分别看，不能把它们拼成一组必需条件。';
      if (left.mode !== right.mode)
        return '两句的条件方向不同。要判断能否互推，先核对是否确实讨论同一种情况。';
    }
    if (key(left.when) !== key(right.when)) return;
  } else if (left.kind === 'rule' || right.kind === 'rule') return;
  const parts = (r: Reading) => facts(fold(r.text.replace(/[。.]$/, '')));
  const slots = new Map(Array.from(parts(a), (v) => [v.key, v]));
  for (const v of parts(b)) {
    const u = slots.get(v.key);
    if (!u) continue;
    const diff = contrast(u, v);
    if (diff)
      return (
        '两处的' +
        (diff.kind === '数值' ? '数值或单位' : '表述方向或边界') +
        '不同。先核对适用条件和记录来源，不能只取其中一句。'
      );
  }
}

function linked(a: Reading, b: Reading, q: Request) {
  const p = a.passages.at(-1)!,
    candidate = b.passages[0];
  if (candidate.warnings.length || p.warnings.length) return false;
  if (p.next === candidate) return true;
  const subject = a.relation.kind === 'definition' ? a.relation.def.name : q.name;
  return !!subject && contains(key(b.text), key(subject));
}

export function choose(rows: Reading[], input: GuideInput, q: Request): Plan | undefined {
  if (q.pair) {
    const pair = comparison(rows, q);
    if (pair || q.mode === 'compare') return pair;
  }
  const pool = rank(rows, input, q);
  const main = pool[0]?.item;
  if (!main) return;
  const {
    relation: r,
    passages: [p],
  } = main;
  if (q.mode === 'compare' && r.kind !== 'compare') return;
  if (q.step && r.kind !== 'steps') return;
  if (!q.name && ['point', 'example', 'counter', 'analogy'].includes(r.kind)) return;
  if (!q.name && q.mode === 'rule' && r.kind !== 'rule') return;
  if (!q.name && q.mode === 'cause' && r.kind !== 'cause' && r.kind !== 'rule') return;
  if (!q.name && q.mode === 'steps' && r.kind !== 'steps' && r.kind !== 'rule' && r.kind !== 'cause') return;
  if (
    q.mode === 'define' &&
    q.name &&
    !q.selected &&
    r.kind === 'definition' &&
    key(r.def.name) !== key(q.name)
  )
    return;
  if (!p.warnings.length) {
    for (const { item } of pool.slice(1, 14)) {
      if (item.passages[0].warnings.length || item.text === main.text) continue;
      const check = difference(main, item);
      if (check) return { main, other: item, check };
    }
  }
  if (r.kind === 'compare') return { main, pair: r.pair };
  if (r.kind === 'point' && q.mode === 'define' && !q.selected) return;
  const plan: Plan = { main };
  if (p.warnings.length) return plan;
  const candidates = rows.filter((row) => row !== main && row.text !== main.text && linked(main, row, q));
  const illustration = (kind: 'counter' | 'example' | 'analogy') =>
    candidates.find(
      (row) =>
        row.relation.kind === kind &&
        ((q.name && contains(key(row.text), key(q.name))) || p.next === row.passages[0]),
    );
  if (q.counter) plan.extra = illustration('counter');
  else if (q.mode === 'example' || q.style === '案例') plan.extra = illustration('example');
  else if (q.style === '类比') plan.extra = illustration('analogy');
  if (!plan.extra && q.depth === '详细' && !q.counter && !q.example) {
    plan.extra =
      illustration('example') ??
      pool
        .slice(1)
        .map((x) => x.item)
        .find(
          (row) =>
            candidates.includes(row) &&
            row.relation.kind !== r.kind &&
            ['definition', 'rule', 'cause'].includes(row.relation.kind) &&
            (!!q.name || row.passages[0] === p.next),
        );
  }
  return plan;
}
