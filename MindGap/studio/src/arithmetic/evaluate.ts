// A normalized fraction has a positive denominator. Null means a zero divisor,
// distinct from an expression that was not completely understood.
type Fraction = { n: bigint; d: bigint };
type Term = { expression: string; value: Fraction | null };
export type Calculation = { expression: string; value: string | null; steps: string[] };

const unsupported = Symbol();
const maxMagnitude = 10n ** 48n;

function fraction(n: bigint, d: bigint): Fraction | null {
  if (!d) return null;
  if (d < 0n) return fraction(-n, -d);
  let a = n < 0n ? -n : n,
    b = d;
  while (b) [a, b] = [b, a % b];
  n /= a;
  d /= a;
  if (n <= -maxMagnitude || n >= maxMagnitude || d >= maxMagnitude) throw unsupported;
  return { n, d };
}

function format({ n, d }: Fraction) {
  const sign = n < 0n ? '−' : '';
  if (n < 0n) n = -n;
  if (d === 1n) return sign + n;
  // Never display a rounded approximation as an equality.
  let digits = '',
    rest = n % d;
  while (rest && digits.length < 24) {
    digits += String((rest * 10n) / d);
    rest = (rest * 10n) % d;
  }
  return sign + (rest ? n + '/' + d : n / d + '.' + digits);
}

function operand(value: Fraction) {
  const s = format(value);
  return value.n < 0n || s.includes('/') ? '(' + s + ')' : s;
}

function compute(a: Fraction, op: string, b: Fraction) {
  if (op === '×') return fraction(a.n * b.n, a.d * b.d);
  if (op === '÷') return fraction(a.n * b.d, a.d * b.n);
  return fraction(a.n * b.d + (op === '+' ? b.n : -b.n) * a.d, a.d * b.d);
}

// Read one whole side, including any LaTeX fraction groups. Tokenizing spaces
// separately prevents e.g. a list of two numbers from becoming a larger number.
function parse(source: string) {
  const tokens = source.match(/\d+(?:\.\d+)?|\.\d+|\\[dt]?frac|[^\s]/g) ?? [];
  const steps: string[] = [];
  let cursor = 0;
  function take(expected: string) {
    if (tokens[cursor] !== expected) return false;
    cursor++;
    return true;
  }
  function group(depth: number, close: string) {
    if (depth > 8) throw unsupported;
    const inner = expression(depth);
    if (!take(close)) throw unsupported;
    return inner;
  }
  function combine(a: Term, op: string, b: Term): Term {
    if (steps.length >= 12) throw unsupported;
    const expression = a.expression + ' ' + op + ' ' + b.expression;
    if (!a.value || !b.value) return { expression, value: null };
    const value = compute(a.value, op, b.value);
    let line = format(a.value) + ' ' + op + ' ' + operand(b.value);
    if (op === '−' && b.value.n < 0n) {
      line += ' = ' + format(a.value) + ' + ' + format({ ...b.value, n: -b.value.n });
    }
    steps.push(line + (value ? ' = ' + format(value) : '：除数不能为 0'));
    return { expression, value };
  }
  function factor(depth: number): Term {
    const sign = take('−') ? '−' : take('+') ? '+' : '';
    let term: Term;
    if (take('(')) {
      const inner = group(depth + 1, ')');
      term = { ...inner, expression: '(' + inner.expression + ')' };
    } else if (take('\\frac') || take('\\dfrac') || take('\\tfrac')) {
      function part() {
        if (!take('{')) throw unsupported;
        const t = group(depth + 1, '}');
        return t.expression.includes(' ') ? { ...t, expression: '(' + t.expression + ')' } : t;
      }
      const ratio = combine(part(), '÷', part());
      term = { ...ratio, expression: '(' + ratio.expression + ')' };
    } else {
      const raw = tokens[cursor++];
      if (!raw || !/^(?:\d+|\d*\.\d+)$/.test(raw) || raw.length > 32) throw unsupported;
      const decimals = raw.split('.')[1]?.length ?? 0;
      term = { expression: raw, value: fraction(BigInt(raw.replace('.', '')), 10n ** BigInt(decimals)) };
    }
    term.expression = sign + term.expression;
    if (sign === '−' && term.value) term.value = { ...term.value, n: -term.value.n };
    if (take('%')) {
      if (steps.length >= 12) throw unsupported;
      term.expression += '%';
      if (term.value) {
        term.value = fraction(term.value.n, term.value.d * 100n);
        if (term.value) steps.push(term.expression + ' = ' + format(term.value));
      }
    }
    return term;
  }
  function product(depth: number) {
    let result = factor(depth);
    while (tokens[cursor] === '×' || tokens[cursor] === '÷') {
      result = combine(result, tokens[cursor++], factor(depth));
    }
    return result;
  }
  function expression(depth: number) {
    let result = product(depth);
    while (tokens[cursor] === '+' || tokens[cursor] === '−') {
      const op = tokens[cursor++];
      if (tokens[cursor] === '+' || (op === '+' && tokens[cursor] === '−')) throw unsupported; // ambiguous ±
      result = combine(result, op, product(depth));
    }
    return result;
  }
  const term = expression(0);
  if (cursor !== tokens.length) throw unsupported;
  return { ...term, steps };
}

export function halfWidth(source: string) {
  // NFKC would silently turn superscripts and subscripts into operands.
  return source.replace(/[０-９＋－＊／（）：％＝．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

function normalize(source: string) {
  return halfWidth(source)
    .replace(/\\left\s*\(/g, '(')
    .replace(/\\right\s*\)/g, ')')
    .replace(/\\(?:times|cdot)(?![a-z])|[*⋅·]/gi, '×')
    .replace(/\\div(?![a-z])|\//gi, '÷')
    .replace(/\\%/g, '%')
    .replace(/\\[,;! ]/g, ' ')
    .replace(/[-﹣]/g, '−');
}

export const inputLimit = 256;

export function calculate(source: string) {
  if (source.length > inputLimit) return;
  try {
    const { expression, value, steps } = parse(normalize(source));
    return { expression, value: value && format(value), steps, fraction: value };
  } catch (error) {
    if (error !== unsupported) throw error;
  }
}

// Only explain a plausible loss of precision for a final decimal/percent.
// Compare the exact rationals first; no tolerance ever produces an "equal".
export function precisionNote(exact: Fraction, written: string) {
  const literal = /^([−+]?)(\d*\.?\d+)(%?)$/.exec(written);
  if (!literal) return;
  const [, sign, number, percent] = literal;
  const places = number.split('.')[1]?.length ?? 0;
  if (!places && !percent) return;
  const scale = 10n ** BigInt(places + (percent ? 2 : 0));
  const scaled = exact.n * scale;
  const target = BigInt(number.replace('.', '')) * (sign === '−' ? -1n : 1n);
  const cut = scaled / exact.d;
  const rest = (scaled < 0n ? -scaled : scaled) % exact.d;
  const rounded = rest * 2n < exact.d ? cut : cut + (scaled < 0n ? -1n : 1n);
  if (rounded === target) return '四舍五入后是 ' + written + '，近似值可用 ≈ 表示。';
  if (cut === target) return '截去多余小数后是 ' + written + '，请核对取舍要求。';
}
