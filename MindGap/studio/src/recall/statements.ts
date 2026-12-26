import { facts, fold } from './facts.ts';

type Rule = { when: string; then: string; mode: '只有' | '只要' | '限定' | '前提' };
type Listing = { subject: string; parts: string[] };
export type Statement = { quote: string; line: string; rule?: Rule; list?: Listing };
export type Context = { source: '课件' | '转写'; time: number };
export type Excerpt = Statement & Context;
export type Hint = { kind: '方向' | '条件' | '要点'; title: string; detail: string };

const doubtful =
  /反例|误区|错误|错例|误解|误以为|记错|不对[的，。]|判断题|选择题|[（(]错[)）]|(?:这|该)(?:句|个|段|种|条).{0,60}(?:不成立|不正确|有误|为假)|有人(?:说|认为)|以为|听不清|待核|示错|(?:并非|不是)[^。！？\n]{0,72}(?:而是|不)|既不|不得不|不能不|不可能不|并不是说|未必|并不意味着|[✘✗×]$|^\s*[A-D][、.)]\s/m;
const unreliable =
  /[？?…�□]|\.{3}|http[s]?:|是不是|是否|多少|怎么办|能否|如何|为什么|例如下图|好像|大概是|可能是|也许|不确定|[吗呢][。！]?$|^\s*(?:请|练习|题目|第\d+题|提示|听说|猜想|答案|如果没有记错)/;

export function disputed(text: string) {
  return doubtful.test(text);
}

// Quotes must be verbatim contiguous substrings. Never concatenate adjacent
// captions, or derive a claim from just the last half of a conditional.
export function* statements(text: string): Generator<Statement> {
  if (disputed(text)) return;
  let start = 0;
  for (const end of text.matchAll(/[。！？?]|[!](?!=)|\.(?=\s|$)|[\r\n]|$/g)) {
    const quote = text.slice(start, end.index + end[0].length).trim();
    start = end.index + end[0].length;
    if (quote.length < 3 || quote.length > 220 || unreliable.test(quote) || quote.split('$').length % 2 === 0)
      continue;
    if (
      quote.includes('“') !== quote.includes('”') ||
      (/[\r\n]/.test(end[0]) && /^\s*(?:的|与|和|或|以及|但|而)/.test(text.slice(start, start + 20)))
    )
      continue;
    const line = fold(quote.replace(/^[•●▪]\s*|[。.！!]$/g, ''));
    if (!line || /[,:;]$/.test(line)) continue;
    yield { quote, line, rule: ruleOf(line), list: listOf(line) };
  }
}

function ruleOf(line: string): Rule | undefined {
  const parts = line.split(',');
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const then = parts[i + 1] ?? '';
    const direct = /^(只有|只要|如果|若|当|仅当)(.{2,36}?)(?:(?<!小)时(?!间|长)|才|则|就)(.{3,64})$/.exec(
      part,
    );
    if (direct && i === 0)
      return { when: direct[2].replace(/^当/, ''), then: direct[3], mode: mode(direct[1]) };
    const inline = /^(.{1,24}[<>=≤≥≠].{1,24}?)(?<!小)时(?!间|长)(.{3,64})$/.exec(part);
    if (inline && i === 0) return { when: inline[1], then: inline[2], mode: '限定' };
    const prefix = /^(只有|只要|如果|若|当|仅当|假设|在)(.{2,45}?)(?:的时候|时|的条件下|条件下|下)?$/.exec(
      part,
    );
    if (then && prefix) return { when: prefix[2].replace(/^当/, ''), then, mode: mode(prefix[1]) };
    const suffix = /^(.{3,32})(?<!小)时$/.exec(part);
    if (then && suffix) return { when: suffix[1], then, mode: '限定' };
  }
  const dep = /^(.{3,20}?)(?:的前提是|依赖于?|的必要条件是)(.{2,24})$/.exec(line);
  if (dep && !dep[1].endsWith('不')) return { when: dep[2], then: dep[1], mode: '前提' };
}
function mode(prefix: string): Rule['mode'] {
  return prefix === '只有' || prefix === '仅当' ? '只有' : prefix === '只要' ? '只要' : '限定';
}
function listOf(line: string): Listing | undefined {
  const m = /^([^,;:]{2,24}?)(?:包括|包含|分为|由|有)([^,;:]{3,80}?)(?:组成|构成)?$/.exec(line);
  if (!m) return;
  const parts = m[2].split(/、|以及|和|与|及/);
  if (
    parts.length < 2 ||
    parts.length > 6 ||
    parts.some((x) => !x || x.length > 14) ||
    new Set(parts).size !== parts.length
  )
    return;
  return { subject: m[1], parts };
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/可微分?/g, '可导')
    .replace(
      /(?:该点|这点|此点|一个点|这一点|一点|某点|它的|函数在|化为|可写成|写作|变成|就是|可能|可以|才能|就能|才|就|则|为|是|=|的)/g,
      '',
    );
export const premise = (s: string) =>
  plain(s)
    .replace(/排好序|已经排序|已排序|有序性|按顺序排好/g, '有序')
    .replace(/一个?标准大气压/, '标准大气压')
    .replace(/(?:保持)?温度不变|保持恒温|等温/g, '恒温');

function mentions(when: string, answer: string, keys: ReadonlySet<string>) {
  const target = premise(when);
  if (!target || answer.includes(target)) return true;
  // Equivalent inequalities with the operands in opposite order count as a
  // mention. An actual sign change is handled by the direction check instead.
  const key = [...facts(when)].find((f) => f.key.startsWith('界:') || f.amount)?.key;
  if (key && keys.has(key)) return true;
  const terms = target.split(/并且|且|同时|以及|、/);
  return terms.every((t) => answer.includes(t));
}

// Two independently stated ways to reach the same conclusion are not one
// longer list of mandatory requirements.
export function unambiguous(lines: Statement[]) {
  const conditions = new Map<string, Set<string>>();
  for (const { rule } of lines)
    if (rule) {
      const key = plain(rule.then);
      const alternatives = conditions.get(key) ?? new Set<string>();
      alternatives.add(premise(rule.when));
      conditions.set(key, alternatives);
    }
  return (s: Statement) => !s.rule || conditions.get(plain(s.rule.then))?.size === 1;
}
export function differentContext(a: Statement, b: Statement) {
  if (a.rule && b.rule) return premise(a.rule.when) !== premise(b.rule.when);
  const local = (line: string) => /^([^,]{1,16}(?:组|样本|阶段|地区|场景|情况下|实验中)),/.exec(line)?.[1];
  return local(a.line) !== local(b.line);
}

// Distinguish a changed precondition from an explanation of the opposite case:
// “when h = 0 the quotient is undefined” is not a reversal of “when h ≠ 0,
// the quotient simplifies to ...”.
export function comparable(a: Statement, b: Statement, key: string) {
  if (!differentContext(a, b)) return true;
  if (!a.rule || !b.rule || plain(a.rule.then) !== plain(b.rule.then)) return false;
  return [...facts(a.rule.when)].some((f) => f.key === key);
}

export function missingCondition(
  a: Statement,
  b: Statement,
  answer: string,
  keys: ReadonlySet<string>,
): Hint | undefined {
  const rule = a.rule;
  if (!rule) return;
  const then = plain(rule.then);
  if (then.length < 3 || then.length > 50 || !plain(b.line).includes(then)) return;
  if (
    rule.mode === '前提' &&
    premise(b.line).includes(premise(rule.when)) &&
    /(?:不(?:需要|依赖|要求)|无(?:需|须))/.test(b.line)
  )
    return {
      kind: '方向',
      title: '这个前提可以去掉吗？',
      detail: '原句提到「' + rule.when + '」。试找一个不满足它的例子，看看结论是否还成立。',
    };
  if (b.rule) {
    if (
      !differentContext(a, b) &&
      plain(b.rule.then) === then &&
      ((rule.mode === '只有' && b.rule.mode === '只要') || (rule.mode === '只要' && b.rule.mode === '只有'))
    )
      return {
        kind: '方向',
        title: '“只有”和“只要”能互换吗？',
        detail: '把条件和结论分开，再核对哪一个能够推出另一个。',
      };
    return;
  }
  if (mentions(rule.when, answer, keys)) return;
  return {
    kind: '条件',
    title: '这个结论在什么条件下成立？',
    detail: '原句限定了“' + rule.when + '”。你的说法是怎样体现这个前提的？',
  };
}

export function missingPart(a: Statement, b: Statement, answer: string): Hint | undefined {
  if (!a.list || !b.list || a.list.subject !== b.list.subject) return;
  const { parts, subject } = a.list;
  if (!b.list.parts.every((x) => parts.includes(x))) return;
  const rest = parts.filter((x) => !answer.includes(x));
  if (rest.length !== 1) return;
  return {
    kind: '要点',
    title: subject + ' 还提到了什么？',
    detail: '原句还列出了“' + rest[0] + '”，试着用自己的话补充它的作用。',
  };
}
