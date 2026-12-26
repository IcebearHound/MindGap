import { fold } from '../recall/facts.ts';
import type { Passage } from './collect.ts';
import { definition } from './relations.ts';

// Read only two explicit, opposite, strict branches in the same sentence.
// An inclusive inequality, negation or equality cannot select either one.
function branch(text: string) {
  const match = /^(.*?)(?:如果|当|若)([^，,；;]+?)(?:时)?[，,](?:就|则)?([^，,；;]+)$/.exec(text);
  if (!match) return;
  const pair = /^([\p{L}]{1,14})([<>])([\p{L}]{1,14})$/u.exec(fold(match[2]));
  if (!pair || /不|未|非|可能|并非|并不/.test(match[2])) return;
  return { scope: match[1], a: pair[1], op: pair[2], b: pair[3], when: match[2], action: match[3] };
}

// Resolve an informal name only through an adjacent, explicit definition.
// Keep qualifiers, and require both the measure and its modifier to match.
function aligns(phrase: string, name: string, context: Passage[]): boolean | Passage {
  if (phrase === name) return true;
  const change = /^(?:新增|增加|额外|多出|多出来)的?(.{2,14})$/.exec(phrase)?.[1];
  if (!change) return false;
  const matching = context.filter((p) => {
    const d = definition(p.body);
    if (!d || !/^(?:是|就是|指|是指|叫作|称为)$/.test(d.verb)) return false;
    const text = d.name === name ? d.description : d.description.endsWith(name) ? d.name : '';
    if (!/新增|增加|额外|多出/.test(text) || /不含|不计|排除|扣除|不包括|减去/.test(text)) return false;
    return text.includes(change) || (change === '费用' && /(?:[\p{L}]{1,8}费[、和与及等]){2}/u.test(text));
  });
  return matching.length === 1 && matching[0];
}

export function decide(question: string, main: Passage, pool: Passage[]) {
  if (main.warnings.length || /[*$]/.test(main.body)) return;
  const branches = main.body.split(/[；;]/);
  if (branches.length !== 2) return;
  const x = branch(branches[0]),
    y = branch(branches[1]);
  if (!x || !y || x.a !== y.a || x.b !== y.b || x.a === x.b || x.op === y.op || y.scope) return;
  // Only apply an explicit limiting assumption if the question adopts it.
  if (x.scope) {
    const limit = /^只(?:看|考虑)(.{2,10}?)时[，,]$/.exec(x.scope)?.[1];
    if (
      !limit ||
      !['只看', '只考虑'].some((prefix) => question.includes(prefix + limit)) ||
      /不只|不光|不仅|还要考虑|还得考虑|不能只/.test(question)
    )
      return;
  }
  const comparisons = fold(question)
    .split(/[,。;?！!]/)
    .filter((s) => /[≥≤<>≠=]|不够(?:支付|付|覆盖)|不足以(?:支付|覆盖)/.test(s));
  if (comparisons.length !== 1) return;
  const m =
    /^(?:假如|已知|如果|若|当)?([\p{L}]{1,22}?)([<>]|还?不够(?:支付|付|覆盖)|不足以(?:支付|覆盖))([\p{L}]{1,22}?)(?:时|的话)?$/u.exec(
      comparisons[0],
    );
  if (!m || /不|未|非|可能|并非|是否|难道|或许|也许|未必|没有|还是/.test(m[1] + m[3])) return;
  const prev = pool.find((p) => p.next === main);
  const context = prev ? pool.filter((p) => !p.warnings.length && (p === prev || p.next === prev)) : [];
  const first = aligns(m[1], x.a, context),
    second = aligns(m[3], x.b, context);
  const swappedFirst = aligns(m[1], x.b, context),
    swappedSecond = aligns(m[3], x.a, context);
  const direct = !!(first && second),
    reverse = !!(swappedFirst && swappedSecond);
  if (direct === reverse) return;
  const matched = direct ? [first, second] : [swappedFirst, swappedSecond];
  if (typeof matched[0] !== 'boolean' && matched[0] === matched[1]) return;
  const greater = direct ? m[2] === '>' : m[2] !== '>';
  const selected = (x.op === '>') === greater ? x : y;
  const answer = (x.scope || '') + selected.when + '，**' + selected.action + '**。';
  return { answer, used: [...context.filter((p) => matched.includes(p)), main] };
}
