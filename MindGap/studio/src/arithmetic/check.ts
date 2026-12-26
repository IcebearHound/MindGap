import { calculate, halfWidth, precisionNote, type Calculation } from './evaluate.ts';

export type ArithmeticReview = {
  sides: Calculation[];
  unit: string;
  status: 'match' | 'different' | 'precision' | 'undefined';
  // First side differing from the preceding side, or containing division by zero.
  index: number;
  note?: string;
};

// These are display labels, not operands. Never remove a unit inside a side,
// or cancel units across the equals sign.
const labels = new Set(
  '个 件 本 人 次 辆 张 份 组 箱 支 只 天 日 小时 分钟 秒 毫秒 元 角 分 米 千米 公里 厘米 毫米 平方米 平方厘米 立方米 克 千克 公斤 吨 升 毫升 度 摄氏度 ℃ °C kg cm km mm mL cm² m² km/h m/s'.split(
    ' ',
  ),
);

function unitLabel(text: string) {
  const m =
    /(?:\\(?:text|mathrm)\{([^{}]{1,12})\}|[（(]([^()（）]{1,12})[)）]|([a-zA-Z°℃²³/]{1,12}|[\p{Script=Han}]{1,12}))$/u.exec(
      text,
    );
  const unit = (m?.[1] || m?.[2] || m?.[3] || '').trim();
  if (!m || !(labels.has(unit) || (!m[3] && /^(?:s|m|g|L|h)$/.test(unit)))) return;
  return { unit, text: text.slice(0, m.index).trimEnd() };
}

const wrappers = [
  ['$$', '$$'],
  ['$', '$'],
  ['\\(', '\\)'],
  ['\\[', '\\]'],
  ['**', '**'],
];

function unwrap(clause: string) {
  if (/日期|年月|编号|序号|下标|换算/.test(clause)) return;
  let text = clause
    .replace(/^(?:[-*•]\s+|\d+[.、]\s*)(?=[\p{Script=Han}$*]|\\[(\[])/u, '')
    .replace(/^\*\*[\p{Script=Han} ]{1,60}(?:[:：]\*\*|\*\*[:：])\s*/u, '')
    .replace(/^[\p{Script=Han} ]{1,60}[:：]\s*/u, '')
    .replace(
      /^[\p{Script=Han}]{0,30}(?:代入后?|计算|总计|合计|所以|因此|得|得到|结果是|例如|即|为|则)\s*/u,
      '',
    )
    .trim();
  if (clause === text && /^-\s/.test(text)) return; // ambiguous Markdown bullet
  let unit = '';
  for (let i = 0; i < 4; i++) {
    const label = !unit && unitLabel(text);
    if (label) {
      ({ text, unit } = label);
      continue;
    }
    const wrap = wrappers.find(([a, b]) => text.startsWith(a) && text.endsWith(b));
    if (!wrap) break;
    text = text.slice(wrap[0].length, -wrap[1].length).trim();
  }
  return { text, unit };
}

function review(clause: string): ArithmeticReview | undefined {
  const source = unwrap(clause);
  if (!source) return;
  const { text, unit } = source;
  const parts = text.split(/[=＝]/);
  if (parts.length < 2 || parts.length > 6) return;
  const sides: Calculation[] = [];
  const exact = [];
  for (const side of parts) {
    // Keep the unambiguous mathematical signs ÷ and − available for calculations.
    if (
      /\b(?:(?:19|20|21)\d\d[-/]\d{1,2}|\d{1,4}[-/]\d{1,2}[-/]\d{2,4})\b/.test(
        halfWidth(side).replace(/\s/g, ''),
      )
    )
      return;
    const result = calculate(side);
    if (!result) return;
    const { fraction, ...parsed } = result;
    sides.push(parsed);
    exact.push(fraction);
  }
  const steps = sides.reduce((n, s) => n + s.steps.length, 0);
  if (!steps || steps > 12) return;
  const zero = exact.indexOf(null);
  if (zero !== -1) return { sides, unit, status: 'undefined', index: zero };
  // Values are canonical: a terminating decimal when short, otherwise a reduced fraction.
  const index = sides.findIndex((s) => s.value !== sides[0].value);
  if (index === -1) return { sides, unit, status: 'match', index: 0 };
  const note =
    index === sides.length - 1 ? precisionNote(exact[index - 1]!, sides[index].expression) : undefined;
  return { sides, unit, status: note ? 'precision' : 'different', index, note };
}

// Accept complete clauses, not substrings found near "=". A failed operand
// invalidates the whole chain; never retry from a later number or equals sign.
export function inspectArithmetic(answer: string): ArithmeticReview[] {
  const results: ArithmeticReview[] = [];
  if (answer.length > 16384) return results;
  const lines = answer
    .replace(/\\[,;! ]/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim());
  let fenced = false,
    attempts = 0;
  for (const [i, line] of lines.entries()) {
    if (/^(?:\x60{3}|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced || !/[=＝]/.test(line)) continue;
    // A line break can also be a continuation of a larger formula.
    const next = lines[i + 1] ?? '';
    if (
      /(?:[+−/×÷=＝≈±^_({-]|[^*]\*)$/.test(lines[i - 1] ?? '') ||
      /^[/×÷=＝≈±^_)}]/.test(next) ||
      (/^[+−*-]/.test(next) && !/[=＝]/.test(next))
    )
      continue;
    for (const sentence of line.split(/[。；;]/)) {
      const clauses = sentence.split(/[,，]/).map((s) => s.trim());
      for (const [j, clause] of clauses.entries()) {
        if (clause.length > 384 || !/[=＝]/.test(clause)) continue;
        // Never split digit lists, decimal commas or thousands separators.
        if (
          (j && !/[\p{Script=Han}]$/u.test(clauses[j - 1])) ||
          (j + 1 < clauses.length && !/^[\p{Script=Han}]/u.test(clauses[j + 1]))
        )
          continue;
        if (++attempts > 48) return results;
        const item = review(clause);
        if (item) results.push(item);
        if (results.length === 6) return results;
      }
    }
  }
  return results;
}
