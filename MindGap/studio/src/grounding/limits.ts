import type { Passage } from './collect.ts';

export const scope =
  /全部|全都|全(?:写|记|做|放|留|用|填|加|保留|算|背)|一律|都(?:得|要|需|必须|写|做|放|记)/;
export const limit =
  /只(?:写|保留|需|要|选|能|有|可)|仅限|不必|无[需须]|不用|不需要|不得|不能|必须|而非|可以(?:不|留空|省略|留在)|除外|例外/;
const first = /第一次|首次|初次/;
const repeat = /第二次|再次|重复|再一次/;

// “全写” asks for a boundary on writing. A nearby constraint on a
// subsequent step may share more of the wording, including the heading.
export function scopePreference(question: string) {
  if (!scope.test(question)) return () => 0;
  const action =
    /(?:全(?:部|都)?|都|一律)(?:必须|需要|得|要)?(?:重新)?(填写?|写|记|做|放|保留|留|用|加|算|背|提交|打印)/.exec(
      question,
    )?.[1];
  const specific = first.test(question) || repeat.test(question) || /每次|补交/.test(question);
  return (s: string) => {
    if (!limit.test(s)) return 0;
    const step = !specific && (first.test(s) || repeat.test(s) || /补交/.test(s));
    const verb = /(?:只(?:能|需|可)?|必须|不得|不必|无[需须]|不用|不需要)(.{1,2})/.exec(s)?.[1];
    return (action && verb?.startsWith(action) ? 0.11 : 0) - (step ? 0.08 : 0);
  };
}

export const exception = /^(?:不过|但是|但(?!凡)|然而|例外|有一个例外)/;
function phase(s: string) {
  const when = s.replace(/^[^，,]{1,14}?(?:必须|无需|应该|需要|可以|不得)[在于]/, '');
  const m = /^(?:请问)?(?:在|当)?([\p{L}]{2,10}?)(的时候|时(?!间)|前(?!台)|后(?!续))/u.exec(when);
  if (!m || limit.test(m[1]) || /都要|按$|和|与|需要/.test(m[1])) return;
  return m[1] + (m[2] === '的时候' ? '时' : m[2]);
}
function inCommon(question: string, ...sources: string[]) {
  for (let i = 0; i + 1 < question.length; i++) {
    const word = question.slice(i, i + 2);
    if (!/^[\p{L}]{2}$/u.test(word) || /必须|全部|都要|都需|需要|是否|一律|每次/.test(word)) continue;
    if (sources.every((s) => s.includes(word))) return true;
  }
  return false;
}

// A specific attempt outranks a close match on the action alone.
export function attempt(question: string, passages: Passage[], wanted?: string) {
  if (!scope.test(question) || first.test(question) === repeat.test(question)) return;
  const which = first.test(question) ? first : repeat;
  const other = which === first ? repeat : first;
  const topic = question.replace(which, '');
  const eligible = passages.filter(
    (p) =>
      !p.warnings.length &&
      p.ref.kind !== '词条' &&
      (!wanted || p.ref.kind === wanted) &&
      limit.test(p.body) &&
      inCommon(topic, p.body),
  );
  const matches = eligible.filter((p) => which.test(p.body));
  if (matches.length || eligible.some((p) => other.test(p.body))) return new Set(matches);
}

// Only restore a rule that would have been unsafe on its own if both
// clauses pass the usual source checks and the qualification is explicit.
export function qualifies(a: string, b: string, question: string) {
  if (exception.test(a) || !inCommon(question, a)) return false;
  return (
    limit.test(a) &&
    limit.test(b) &&
    (inCommon(question, a, b) ||
      /除外|例外/.test(b) ||
      (/只需|仅限|只能/.test(a) && /必须(?:全部|全都)|一律/.test(b)))
  );
}

function names(question: string) {
  const topic = question
    .split(/[，,；;。]/)
    .at(-1)
    ?.split(/都(?:必须|要求|需要|要|得|需)/);
  if (topic?.length !== 2 || !topic[1]) return;
  const items = topic[0]
    .replace(/^请问/, '')
    .replace(/^.{2,10}?时(?=.{2,}[、和与跟])/, '')
    .split(/[、和与跟]/);
  if (items.length < 2 || items.length > 3 || items.some((s) => !/^[\p{L}]{2,10}$/u.test(s))) return;
  if (items.some((a, i) => items.some((b, j) => i !== j && a.includes(b)))) return;
  return items;
}

const sides = ['上下', '内外', '正反', '前后', '左右'];
const condition = /^(?:如果|假如|若|仅当|一旦|只要|除非|遇到)/;
function complementary(a: string, b: string, question: string) {
  if (!inCommon(question, a, b)) return false;
  if (/每次/.test(question) && first.test(a) && repeat.test(b)) return true;
  // A special case must repeat the subject, not just the verb.
  if (condition.test(b) && !condition.test(a)) {
    return inCommon(question.replace(/填写|提交|记录(?=[吗呢？])|打印|携带|完成|使用|参加|提供/g, ' '), a, b);
  }
  return sides.some(([x, y]) => {
    for (const [one, two] of [
      [x, y],
      [y, x],
    ]) {
      const at = a.indexOf(one);
      if (at < 0) continue;
      const noun = a[at + 1];
      if (
        noun &&
        question.includes(noun) &&
        b.includes(two + noun) &&
        (question.includes(x + y) ||
          question.includes(y + x) ||
          (!question.includes(one + noun) && !question.includes(two + noun)))
      )
        return true;
    }
    return false;
  });
}

// Restrict additions to adjacent, independently attributable rules. No
// jumping over a broken sentence, another author or a change of phase.
export function relatedLimits(question: string, main: Passage, passages: Passage[]) {
  if (!scope.test(question) || !limit.test(main.body) || main.warnings.length || main.ref.kind === '词条')
    return;
  const items = names(question);
  const used = [main];
  const missing = () => items?.filter((name) => !used.some((p) => p.body.includes(name)));
  if (items && missing()?.length === items.length) return;
  const stage = phase(question) ?? phase(main.body);
  function include(p?: Passage) {
    if (!p || p.warnings.length || !limit.test(p.body) || /^(?:例如|比如|举例|反例)/.test(p.body)) return;
    const other = phase(p.body);
    if (stage && other && stage !== other && !/每次/.test(question)) return;
    if (items) {
      if (condition.test(p.body) && !question.includes(p.body.split(/[，,]/)[0])) return;
      if (!missing()?.some((name) => p.body.includes(name))) return;
    } else {
      const [a, b] = p.next === main ? [p, main] : [main, p];
      if (used.length !== 1 || !complementary(a.body, b.body, question)) return;
    }
    if (p.next === used[0]) used.unshift(p);
    else used.push(p);
  }
  for (let i = 1; i < (items?.length ?? 2); i++) {
    include(passages.find((p) => p.next === used[0]));
    include(used.at(-1)?.next);
  }
  const gap = missing() ?? [];
  if (used.length > 1 || gap.length) return { used, gap };
}
