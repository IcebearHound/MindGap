import type { Slide } from '../core/model.ts';

export type Group = { name: string; total: number; hits: number };
export type Frequencies = {
  first: Group;
  second: Group;
  unit: string;
  actor: string;
  event: string;
  target: string;
  a: string;
  b: string;
};
type Line = { page: number; quote: string; at: number };
export type Example = Frequencies & { records: Line; formulas: Line; method?: Line; population?: Line };

export const compact = (s: string) =>
  s
    .replace(/[！-～]/g, (v) => String.fromCharCode(v.charCodeAt(0) - 0xfee0))
    .replace(/[\s$]/g, '')
    .replace(/\\mid|∣/g, '|')
    .replace(/\\%/g, '%')
    .replace(/[。.]$/, '');

export const conditional = /[PＰ]\s*[(（]\s*[A-ZＡ-Ｚ]\s*(?:[|｜∣]|\\mid)/;
const disputed =
  /误区|错例|错误|不正确|不成立|有误|不对|反例|待核|判断题|选择题|推测|听不清|不确定|可能是|[�□✘✗]|\.{3}/;
function lines(slide: Slide, page: number) {
  const result: Line[] = [];
  for (const m of slide.text.matchAll(/[^\r\n。？！!?]+[。？！!?]?/gu)) {
    const quote = m[0].trim();
    if (quote && !/^#+\s/.test(quote)) result.push({ page, quote, at: m.index + m[0].indexOf(quote) });
  }
  return result;
}

function group(s: string) {
  const row =
    /^([1-9]\d{0,5})(?:个|名|位)?(\p{Script=Han}{1,10}?)(?:中|里)?,(?:其中)?(\p{Script=Han}{0,8}?)(?:也|共)?有(\d{1,6})(天|次|人|件)(\p{Script=Han}{1,10})$/u.exec(
      s,
    );
  if (!row) return;
  const [, amount, name, actor, hits, unit, event] = row;
  if (
    +amount < +hits ||
    /^(?:不|没|未|无|非|并非)/.test(event) ||
    /至少|至多|大约|只有|不到|约|可能|估计|、|或|和|不|没|未|无|还|多|少/.test(actor)
  )
    return;
  return { name, total: +amount, hits: +hits, actor, unit, event };
}

// A denominator written as a sum must enumerate the two *actual* cells.
// Equal-looking ratios alone don't establish which event is known.
function equation(s: string) {
  const m =
    /^([\p{Script=Han},]{2,46}?)的?概率P\(([A-Z])\|([A-Z])\)=(\d{1,6})\/(?:(\d{1,7})|\((\d{1,6})\+(\d{1,6})\))(?:=(\d{1,3}(?:\.\d{1,4})?)%)?$/u.exec(
      s,
    );
  if (!m) return;
  const [, phrase, goal, given, numerator, total, x, y, percent] = m;
  const denominator = total ? +total : +x + +y;
  if (
    !denominator ||
    goal === given ||
    (percent && Math.abs(+percent * denominator - +numerator * 100) > 1e-6)
  )
    return;
  return { phrase, goal, given, numerator: +numerator, denominator, sum: total ? null : [+x, +y] };
}

function pair(counts: string, left: string, right: string): Frequencies | undefined {
  const rows = counts.split(';').map(group);
  const [first, second] = rows;
  if (
    rows.length !== 2 ||
    !first ||
    !second ||
    first.unit !== second.unit ||
    first.name === second.name ||
    first.event !== second.event ||
    !(first.actor === second.actor || (first.actor && /^(?:他|她|它)?$/.test(second.actor))) ||
    !first.hits ||
    !second.hits
  )
    return;
  const { unit, actor, event } = first;
  const one = equation(left),
    two = equation(right);
  if (
    !one ||
    !two ||
    one.given !== two.goal ||
    one.goal !== two.given ||
    one.numerator !== first.hits ||
    two.numerator !== first.hits
  )
    return;
  for (const [direct, inverse] of [
    [one, two],
    [two, one],
  ]) {
    if (
      direct.sum ||
      direct.denominator !== first.total ||
      inverse.denominator !== first.hits + second.hits ||
      (inverse.sum && !inverse.sum.includes(first.hits))
    )
      continue;
    const split = /^(?:当)?(.{1,12}?)(?:时,?|中,)(.+)$/.exec(direct.phrase);
    if (!split || ![event, actor + event].includes(split[2])) continue;
    const target = split[1];
    if ([event, actor + event, second.name].includes(target)) continue;
    if (
      first.name !== target &&
      !(
        unit === '天' &&
        [target + '天', target.replace(/^(?:下|刮|起)/, '').replace(/天$/, '') + '天'].includes(first.name)
      )
    )
      continue;
    const reverse = inverse.phrase
      .replace(/^(?:看到|已知|观察到|发现|给定)/, '')
      .replace(/(?:时)?,(?:推断|求|判断|推测|反推)?|时/, '|');
    if (![actor + event + '|' + target, event + '|' + target].includes(reverse)) continue;
    return { first, second, unit, actor, event, target, a: direct.given, b: direct.goal };
  }
}

function span(slides: readonly Slide[], start: Line, end: Line) {
  if (start.page !== end.page) return;
  const quote = slides[start.page].text.slice(start.at, end.at + end.quote.length);
  if (quote.length > 250 || /[\r\n]\s*[\r\n]|#/.test(quote)) return;
  return { ...start, quote };
}

function checkContext(example: Example, context: Line[]) {
  const { a, b, actor, event, target, first, second, unit } = example;
  for (const l of context) {
    if (
      [example.records, example.formulas].some(
        (r) => r.page === l.page && r.at <= l.at && l.at < r.at + r.quote.length,
      )
    )
      continue;
    const s = compact(l.quote);
    if (s.includes('?')) continue;
    if (s.includes('P(' + a + '|' + b + ')') || s.includes('P(' + b + '|' + a + ')')) {
      if (/=\d/.test(s)) return false;
    }
    if (
      s.includes(event) &&
      /\d/.test(s) &&
      (s.includes(first.name) || s.includes(second.name) || s.includes(target))
    )
      return false;
    for (const [, symbol, meaning] of s.matchAll(
      /(?:^|[,;])设?([A-Z])(?:表示|代表|指)(\p{Script=Han}+)(?=$|[,;])/gu,
    )) {
      if ((symbol === a && meaning !== target) || (symbol === b && ![event, actor + event].includes(meaning)))
        return false;
    }
    if (unit === '天' && s.includes('其中') && s.includes(target) && /\d天/.test(s)) {
      const totals = /^.*?(\d+)天[^,]*,其中(\d+)天(\p{Script=Han}+),(\d+)天(\p{Script=Han}+)$/u.exec(s);
      if (
        !totals ||
        +totals[1] !== first.total + second.total ||
        +totals[2] !== first.total ||
        +totals[4] !== second.total ||
        totals[3] !== target ||
        ![second.name, second.name.replace(/天$/, '')].includes(totals[5])
      )
        return false;
      example.population = l;
    }
    if (
      /^先(?:确认|确定|找出)已知条件,(?:列出|找出|圈出|保留)所有符合条件的(?:记录|样本),再看其中符合目标的比例$/.test(
        s,
      )
    )
      example.method = l;
  }
  return true;
}

/** Read complete sentences, anchored on the page with the two worked fractions.
 * Only the counts may occupy the end of the preceding page, never a partial row.
 * A quiz requires the entire worked example on one page. */
export function readExample(slides: readonly Slide[], page: number, onePage = false): Example | undefined {
  const slide = slides[page];
  if (!slide || slide.text.length > 12000 || !conditional.test(slide.text)) return;
  const start = Math.max(0, page - 1);
  const context: Line[] = [];
  for (let i = start; i < Math.min(page + 2, slides.length); i++) {
    const s = slides[i];
    if (s.text.length > 12000 || disputed.test(s.title + '\n' + s.text)) return;
    context.push(...lines(s, i));
  }
  const worked = context.filter(
    (l) => l.page === page && conditional.test(l.quote) && /[=＝]\s*[0-9０-９]/.test(l.quote),
  );
  if (worked.length !== 2) return;
  const at = context.indexOf(worked[0]);
  if (!at || context[at + 1] !== worked[1]) return;
  const last = context[at - 1];
  if (onePage && last.page !== page) return;
  const both = /[;；]/.test(last.quote);
  const first = both ? last : context[at - 2];
  if (!first) return;
  const records = span(slides, first, last),
    formulas = span(slides, worked[0], worked[1]);
  if (!records || !formulas || (records.page === page && !span(slides, first, worked[1]))) return;
  const source = [records.quote, formulas.quote].join(' ');
  if (/[\d０-９]\s+[\d０-９]|[？?]|[!！]/.test(source) || source.split('$').length % 2 === 0) return;
  const table = pair(
    (both ? '' : compact(first.quote) + ';') + compact(last.quote),
    compact(worked[0].quote),
    compact(worked[1].quote),
  );
  if (!table) return;
  const example: Example = { ...table, records, formulas };
  return checkContext(example, context) ? example : undefined;
}

export function exampleQuote(text: string, x: Example) {
  return text.slice(x.records.at, x.formulas.at + x.formulas.quote.length);
}
