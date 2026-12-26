import { calculate } from '../arithmetic/evaluate.ts';
import { fold } from '../recall/facts.ts';
import type { Passage } from './collect.ts';
import { numberOf } from './relations.ts';

// Recognise literal readings, not equations or conversions. The words are
// normalised only for matching; every citation retains the source spelling.
const names = new Map([
  ['毫米', 'mm'],
  ['厘米', 'cm'],
  ['米', 'm'],
  ['千米', 'km'],
  ['公里', 'km'],
  ['克', 'g'],
  ['千克', 'kg'],
  ['公斤', 'kg'],
  ['毫升', 'mL'],
  ['升', 'L'],
  ['分钟', 'min'],
  ['毫秒', 'ms'],
  ['秒', 's'],
  ['小时', 'h'],
  ['伏', 'V'],
  ['元', '元'],
]);
const units = [...new Set([...names.keys(), ...names.values()])]
  .sort((a, b) => b.length - a.length)
  .join('|');
const figures = /[零一二三四五六七八九两]/;
const numeric = /[+-]?(?:\d{1,9}(?:\.\d{1,9})?)/;
const reading = new RegExp(
  '(?<![.\\d第约近+-])(' + numeric.source + ')(' + units + ')(?![a-zA-Z²³/%]|每秒|每分|每时)',
  'g',
);
const spoken = new RegExp(
  '(?<![零一二三四五六七八九两十百千万亿点])([负正]?)([一二三四五六七八九]?十[一二三四五六七八九]?|' +
    figures.source +
    ')(点[零一二三四五六七八九]{1,9})?(' +
    units +
    ')',
  'g',
);

export function measured(text: string) {
  const digit = (s: string) => String('零一二三四五六七八九'.indexOf(s === '两' ? '二' : s));
  return text
    .replace(/(?<!\d)\s+|\s+(?!\d)/gu, '')
    .replace(/−/g, '-')
    .replace(/负(?=\d)/g, '-')
    .replace(/正(?=\d)/g, '+')
    .replace(spoken, (_, sign, integer, decimal = '', unit) => {
      const tens = integer.split('十');
      const value =
        tens.length === 1
          ? digit(integer)
          : (tens[0] ? digit(tens[0]) : '1') + (tens[1] ? digit(tens[1]) : '0');
      return (
        (sign === '负' ? '-' : sign === '正' ? '+' : '') +
        value +
        decimal.replace('点', '.').replace(/[零一二三四五六七八九]/g, digit) +
        unit
      );
    })
    .replace(reading, (_, n, u) => n + (names.get(u) ?? u));
}

function literals(body: string) {
  return [...measured(body).matchAll(reading)].map((m) => ({
    text: m[0],
    value: m[1],
    unit: m[2],
    at: m.index,
  }));
}

export const hasMeasure = (body: string) => literals(body).length > 0;

// Two numbered, consecutive displacements can refer to amounts on a
// different slide. Add them only when the second starts at the first
// endpoint and both directions, actions and units agree. Name the actual
// origin, not a possible synonym from the learner's question.
export function offsets(first: string, next: string, choices: Passage[]) {
  const [a, b] = [first, next].map((s) =>
    /从([\p{Script=Han}\d]{2,12}?)[向往]([上下左右前后])(?:量|走|移|推)?第([一二三四五六七八九\d])次的?([\p{Script=Han}]{1,4}?)量/u.exec(
      s,
    ),
  );
  if (!a || !b || a[4] !== b[4] || numberOf(b[3]) !== numberOf(a[3]) + 1) return;
  const names = [a, b].map((m) => '第' + m[3] + '次' + m[4]);
  const data = choices.filter((p) => hasMeasure(p.body) && names.every((n) => p.body.includes(n)));
  if (data.length !== 1) return;
  const p = data[0];
  if (
    a[2] !== b[2] ||
    !first.endsWith(b[1]) ||
    /不|别|切忌|禁止|改为|约|如果|至少|最多|示例|[~±×÷=]/.test(first + next + p.body)
  )
    return { p };
  const text = measured(p.body);
  const terms = literals(text);
  if (
    terms.length !== 2 ||
    terms[0].unit !== terms[1].unit ||
    terms.some(
      (t, i) =>
        !/^\d+(?:\.\d+)?$/.test(t.value) ||
        !text.slice(0, t.at).endsWith(names[i]) ||
        !/^(?:[,，;；]|$)/.test(text.slice(t.at + t.text.length)),
    )
  )
    return { p };
  const sum = terms.map((t) => t.value).join(' + ');
  const value = calculate(sum)?.value;
  if (!value) return { p };
  return {
    p,
    origin: a[1],
    unit: terms[0].unit,
    answer: '两次都向' + a[2] + '，合计 ' + sum + ' = **' + value + ' ' + terms[0].unit + '**。',
  };
}

// A single amended cell is safe to substitute only when the source gives
// both its *old and new* values, the other cell is explicitly unchanged,
// and the requested formula literally names both columns in that same row.
export function substitute(
  question: string,
  before: Passage,
  change: Passage,
  retained: Passage | undefined,
  page: Passage[],
) {
  if (
    !retained ||
    !/多少|计算|算出|算一|怎么算|结果/.test(question) ||
    /假设|改用|如果|假如|改为|换成|不按|不是|不算|不要算|不用算|换算/.test(question)
  )
    return;
  if (
    [before, change, retained].some(
      (p) =>
        p.warnings.length ||
        /[≈~%×÷*/^]|例如|比如|暂定|约为|可能|假如|如果|多于|少于|没有改|不改成|不改为|不是|别改/.test(p.body),
    )
  )
    return;
  const row = measured(before.body),
    amended = measured(change.body),
    hold = measured(retained.body);
  const pair = literals(amended);
  if (
    pair.length !== 2 ||
    pair[0].unit !== pair[1].unit ||
    !/^(?:改成|改为|更正为|换成)$/.test(amended.slice(pair[0].at + pair[0].text.length, pair[1].at))
  )
    return;
  const formula = page
    .filter((p) => p.ref.kind === '课件')
    .flatMap((p) => {
      const m =
        /^([\p{Script=Han}]{2,10})(?:等于|=)([\p{Script=Han}]{2,10}?)(减去?|加上?|[+-])([\p{Script=Han}]{2,10})(?:[，,]保留正负号)?$/u.exec(
          p.body.replace(/\s/g, ''),
        );
      if (!m || m[2] === m[4] || !question.includes(m[1].slice(-2))) return [];
      return [{ p, label: m[1], left: m[2], right: m[4], op: /减|-/.test(m[3]) ? '-' : '+' }];
    });
  if (formula.length !== 1) return;
  const { p, label, left, right, op } = formula[0];
  const which = (s: string) => /第[\d一二三四五六七八九十]+[段组行项列次批]/.exec(s)?.[0];
  const targets = [row, hold, amended, question].map(which).filter(Boolean);
  if (new Set(targets).size > 1) return;
  if (
    !which(question) &&
    !which(amended) &&
    page.some(
      (r) =>
        r !== before &&
        r !== p &&
        r.ref.kind === '课件' &&
        hasMeasure(r.body) &&
        r.body.includes(left) &&
        r.body.includes(right),
    )
  )
    return;
  const cells = literals(row);
  function read(name: string) {
    const matches = cells.filter(
      (c) =>
        row
          .slice(0, c.at)
          .split(/[,，:：;；]/)
          .at(-1)
          ?.replace(/(?:是|为|=)$/, '') === name && /^(?:[,，;；]|$)/.test(row.slice(c.at + c.text.length)),
    );
    if (matches.length !== 1 || matches[0].unit !== pair[0].unit) return;
    const cell = matches[0];
    if (amended.includes(name) && cell.text === pair[0].text && !hold.includes(name))
      return { changed: true, value: pair[1].value };
    if (hold.includes(name + cell.text) && !amended.includes(name))
      return { changed: false, value: cell.value };
  }
  const a = read(left),
    b = read(right);
  if (!a || !b || a.changed === b.changed) return;
  if (
    page.some(
      (r) => r !== change && r.ref.kind === '转写' && /改成|更正为|改为|撤回|换成|以原|作废/.test(r.body),
    )
  )
    return;
  const result = calculate(a.value + op + '(' + b.value + ')');
  if (!result?.value) return;
  const rightSide = /^[+-]/.test(b.value) ? '(' + b.value + ')' : b.value;
  const answer =
    label +
    '：' +
    a.value +
    (op === '-' ? ' − ' : ' + ') +
    rightSide +
    ' = **' +
    result.value +
    ' ' +
    pair[0].unit +
    '**。';
  return { p, answer };
}

// Compare two hypothetical readings with one absolute limit. A lecture's
// worked example, a different unit or a second threshold cannot pick a branch.
export function compareLimit(question: string, page: Passage[]) {
  if (
    !/分别|能否|可以|超限|通过|合格|该怎么/.test(question) ||
    /约|大概|至少|以上|以内|最多|超过|小于|大于|不满|不到|[<>≤≥×÷*/^~≈]|每秒|每时|每分|正负/.test(question)
  )
    return;
  const given = literals(question);
  if (given.length !== 2 || given[0].unit !== given[1].unit) return;
  const rules = page.filter((p) => !p.warnings.length && p.ref.kind === '课件' && /绝对值/.test(p.body));
  if (rules.length !== 1) return;
  const p = rules[0];
  const values = literals(p.body);
  if (values.length !== 1 || given[0].unit !== values[0].unit || !/^\d{1,8}$/.test(values[0].value)) return;
  const [limit] = values;
  const text = fold(measured(p.body));
  const m =
    /^(?:[^,]{1,20}规定,)?([\p{Script=Han}]{2,12}?)的?绝对值(≤|<)([^,]+?)才(?:能|可以)([^,]{2,26})$/u.exec(
      text,
    );
  if (!m || m[3] !== limit.text || /假设|例如|上次|如果|不能|不得|不必|不需要|反例|也要/.test(text)) return;
  if (
    !question.includes(m[1]) &&
    !(
      given.every((x) => /^[+-]/.test(x.value)) &&
      /^(?:如果|假如|要是|若|假设)?(?:我们|我|他|她|你们|你|本组)?(?:算出|测出|测得|结果|读数)(?:来|的|为|是)*$/.test(
        measured(question).slice(0, given[0].at),
      )
    )
  )
    return;
  if (
    page.some((r) => r !== p && r.body.includes(m[1]) && /改成|改为|更正为|改到|上限|不能超过/.test(r.body))
  )
    return;
  if (given.some((x) => !/^[-+]?\d{1,8}$/.test(x.value))) return;
  const n = Number(limit.value);
  const checks = given.map((x) => {
    const v = Math.abs(Number(x.value));
    const ok = v < n || (v === n && m[2] === '≤');
    const conclusion = ok
      ? (v === n ? '恰好达标' : '符合这条限制') + '，满足' + m[4] + '的这一条件'
      : '超出允许范围，先不' + m[4];
    return '**' + x.value + ' ' + x.unit + '**：绝对值为 ' + v + ' ' + x.unit + '，' + conclusion + '。';
  });
  return { p, inclusive: m[2] === '≤', answer: '按本页的' + m[1] + '限值判断：\n' + checks.join('\n') };
}
