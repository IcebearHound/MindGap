import type { Prefs } from '../core/model.ts';
import { readExample } from '../conditional/frequencies.ts';

export type Quadratic = { kind: 'slope'; a: number; b: number; c: number; x: number };
export type Counter = { kind: 'count'; column: string; rows: (string | null)[]; tokens?: string[] };
export type Example = Quadratic | Counter;

// Read only explicit, unambiguous inputs; never execute course material.
// All products/sums and finite differences stay in the exact integer range.
function polynomial(raw: string) {
  if (!raw || raw.length > 50) return;
  const bits = raw.match(/[+-]?[^+-]+/g);
  if (!bits || bits.length > 3 || bits.join('') !== raw) return;
  const coefficients = new Map<number, number>();
  for (const bit of bits) {
    const term = /^([+-]?)(\d{0,4})(x(?:\^2)?)?$/.exec(bit);
    if (!term || (!term[2] && !term[3])) return;
    const power = term[3] ? (term[3].length === 1 ? 1 : 2) : 0;
    if (coefficients.has(power)) return;
    coefficients.set(power, (term[1] === '-' ? -1 : 1) * Number(term[2] || 1) || 0);
  }
  const a = coefficients.get(2);
  if (!a) return;
  return { a, b: coefficients.get(1) ?? 0, c: coefficients.get(0) ?? 0 };
}
const slopeTopic = /导数|切线|斜率|差商|求导|瞬时变化率/;
const countTopic = /\b(?:count|distinct)\b|去重计数|计数去重|非空计数|聚合函数|三种计数/i;
export function relatedExample(kind: Example['kind'], text: string) {
  if (kind === 'slope') return slopeTopic.test(text) || /二次函数|抛物线/.test(text);
  return (
    countTopic.test(text) || (/\bsql\b|数据库/i.test(text) && /计数|行数|去重|聚合|分组|\bNULL\b/i.test(text))
  );
}
export function examplePrompt(sample: string | undefined, title: string, text: string) {
  const context = title + ' ' + text.slice(0, 12000);
  const table = !sample && readExample([{ title, text }], 0);
  if (table)
    return {
      label: '分母为什么变',
      question: '已知' + table.actor + table.event + '，推断' + table.target + '的概率，分母怎么选？',
    };
  if (sample === 'sql' || (!sample && relatedExample('count', context)))
    return {
      label: '验算三种计数',
      question: "id=[A, A, NULL, 'NULL']，COUNT(*)、COUNT(id) 和 COUNT(DISTINCT id) 分别是多少？",
    };
  if (sample === 'calc' || (!sample && relatedExample('slope', context)))
    return {
      label: '验算切线',
      question: '函数 y=x² 在 x=3 处的切线斜率和方程是什么？',
    };
}

// Skip expressions we cannot account for in full. In particular NFKC would
// turn x³ and 1² into x3 and 12; only fold ordinary full-width ASCII here.
function normalized(q: string) {
  return q
    .replace(/[！-～]/g, (v) => String.fromCharCode(v.charCodeAt(0) - 0xfee0))
    .toLowerCase()
    .replaceAll('$', '')
    .replaceAll('²', '^2')
    .replace(/[−–]/g, '-')
    .replace(/\\(?:cdot|times)\b/g, '*')
    .replace(/\s/g, '')
    .replaceAll('^{2}', '^2')
    .replace(/(\d)[*×·]x/g, '$1x');
}
const prose = /^[\p{Script=Han},.;:?!、。“”‘’…]*$/u;
export function readSlope(question: string): Quadratic | undefined {
  if (
    question.length > 2000 ||
    !slopeTopic.test(question) ||
    /法线|割线|极值|二阶|高阶|二次求导|拐点|积分|平均变化|不等式|分别|区间|范围|通式|值域|定义域|分之|以及|另一个|变为|改成|改为|大于|小于|不等于|垂直|平行|交点|最大|最小|分段|绝对值|加上|减去|乘以|除以/.test(
      question,
    ) ||
    /[0-9０-９]\s+[0-9０-９]/.test(question)
  )
    return;
  const q = normalized(question);
  if (!/导数|求导|切线|斜率|瞬时变化率|差商.*极限|极限.*差商/.test(q)) return;
  const formula = /(?:y|f\(x\))=([+-]?[0-9x][0-9x^+-]*)(?=$|在|时|处|上|的|其中|当|求|取|若|已知|[,。.:;?!])/;
  const point = /x=([+-]?\d{1,4})(?=$|的|时|处|上|点|求|取|位置|是否|切线|斜率|导数|差商|[,。.:;?!])/;
  const fn = formula.exec(q),
    at = point.exec(q);
  if (!fn || !at) return;
  // Everything except the stated function and point must be prose, not
  // another parameter, operation, inequality, interval, or a second point.
  const rest = q
    .replace(formula, '')
    .replace(point, '')
    .replace(/\\lim_\{h\\to0\}|h(?:→|->|趋近于?|趋于|\\to)0(?![.0-9])/g, '');
  if (
    !prose.test(rest) ||
    /(?:[或和与至到、,]|加|减|乘|除)[一二三四五六七八九十零两]+(?:处|点|时|的|,|。|$)/.test(rest)
  )
    return;
  const coeff = polynomial(fn[1]);
  if (!coeff) return;
  return { kind: 'slope', ...coeff, x: Number(at[1]) || 0 };
}
const ascii = /^[A-Za-z0-9_\u4e00-\u9fff.-]{1,30}$/;
// Keep spelling independent of comparison: '01' must still be quoted when
// reopening the editor, while A and 'A' denote a single text value.
export function readColumn(s: string) {
  if (s.length > 1400) return;
  const fields = s.split(/[,，、]/).map((v) => v.trim());
  if (!fields.length || fields.length > 40) return;
  const rows: (string | null)[] = [];
  let form = '';
  const spellings = new Map<string, string>();
  for (const word of fields) {
    if (/^null$/i.test(word)) {
      rows.push(null);
      continue;
    }
    const quoted = /^'([^']+)'$/.exec(word);
    const v = quoted?.[1] ?? word;
    if (!ascii.test(v) || (!quoted && !/^(?:[A-Za-z_][A-Za-z0-9_]*|0|[1-9]\d*|[\u4e00-\u9fff]+)$/.test(v)))
      return;
    if (/^(?:空值|空|缺失|空白|无|未知|nil|none|undefined)$/i.test(v) && !quoted) return;
    const type = !quoted && /^\d+$/.test(v) ? 'number' : 'string';
    if (form && form !== type) return;
    form = type;
    const prior = spellings.get(v.toLowerCase());
    if (prior && prior !== v) return;
    spellings.set(v.toLowerCase(), v);
    rows.push(v);
  }
  return { rows, tokens: fields };
}
export const readRows = (s: string) => readColumn(s)?.rows;
const reserved =
  /^(?:count|distinct|all|null|true|false|select|from|as|case|when|end|and|or|not|sum|avg|join|on|where|having|filter|over|group|by|order|limit|union|except|sql)$/i;
const byColumn =
  /(?:^|[^a-z_0-9])([a-z_][a-z_0-9]{0,39})(?: ?列)?(?: ?的(?:取)?值)?(?: ?依次)?(?: ?[为是=＝:：])?$/i;
const call = /\bcount\s*\(\s*(?:(distinct)\s+)?([a-z_][a-z_0-9]{0,39}|\*)\s*\)/gi;
const grouping = /条件|过滤|筛选|分组|分区|开窗|窗口|连接|联接|各组|仅当|满足|匹配|如果|先去重/;
const subset =
  /额外|新增|插入|删除|改为|改成|换成|去掉|剔除|排除|忽略|舍去|跳过|保留|取前|前几行|最后一行|前[一二三四五六七八九十两]+行|(?:只|仅)(?:统计|计|考虑|取|算|看|选)/;
const comparison = /大于|小于|等于(?!多少|几)|不等|高于|低于|超过|以上|以下|之间|为空|为非空/;
const arithmetic = /相差|差值|加|减|乘|除|之[和差积比]|求和|平均|比值|比率|百分比/;
export function readCount(q: string): Counter | undefined {
  if (q.length > 2000 || !/\bcount\b/i.test(q)) return;
  const s = q
    .replace(/[［【]/g, '[')
    .replace(/[］】]/g, ']')
    .replaceAll('（', '(')
    .replaceAll('）', ')');
  const list = /^([^\[\]]*)\[([^\[\]]+)\]([^\[\]]*)$/.exec(s);
  if (!list) return;
  const values = readColumn(list[2]);
  if (!values) return;
  let before = list[1].replace(/\s+/g, ' ').trimEnd();
  const name = byColumn.exec(before)?.[1];
  const col = name && !reserved.test(name) ? name : undefined;
  if (col) before = before.slice(0, before.lastIndexOf(col));
  // Consume every supported SQL token. Anything else (another aggregate,
  // WHERE, arithmetic, a partial call, a second column…) is out of scope.
  const surrounding = before + '，' + list[3];
  const calls = [...surrounding.matchAll(call)];
  const proseOnly = surrounding.replace(call, '').replace(/\bSQL\b/gi, '');
  const named = /(?:三|3)(?:种|类|个)\s*COUNT\b|\bCOUNT\s*(?:的)?(?:三|3)(?:种|类|个)/i;
  if (!calls.length && !named.test(proseOnly)) return;
  const rest = proseOnly.replace(named, '').replace(/[\s，：；！？]/g, '');
  if (!prose.test(rest) || [grouping, subset, comparison, arithmetic].some((re) => re.test(rest))) return;
  let column = col;
  for (const [, distinct, field] of calls) {
    if (field === '*') {
      if (distinct) return;
      continue;
    }
    if (reserved.test(field) || (column && field.toLowerCase() !== column.toLowerCase())) return;
    column ??= field;
  }
  return { kind: 'count', column: column ?? 'value', ...values };
}
export const parseExample = (q: string) => readSlope(q) ?? readCount(q);

const simple = (x: number) => (x < 0 ? '(' + x + ')' : String(x));
function poly(terms: [number, string][]) {
  let s = '';
  for (const [c, t] of terms) {
    if (!c) continue;
    const sign = c < 0 ? '-' : s ? '+' : '';
    s += sign + (t && Math.abs(c) === 1 ? '' : Math.abs(c)) + t;
  }
  return s || '0';
}
export function calc(q: Quadratic) {
  const { x, a, b, c } = q;
  if ([x, a, b, c].some((v) => !Number.isInteger(v) || Math.abs(v) > 9999) || a === 0)
    throw Error('请使用绝对值不超过 9999 的整数和非零二次项。');
  const f = (x: number) => a * x * x + b * x + c;
  const fx = f(x),
    m = 2 * a * x + b;
  const symmetric = (f(x + 1) - f(x - 1)) / 2;
  const intercept = fx - m * x;
  if (m !== symmetric || m * x + intercept !== fx) throw Error('这道题的条件没有通过复算。');
  return {
    fx,
    m,
    symmetric,
    intercept,
    up: f(x + 1),
    down: f(x - 1),
    fn: poly([
      [a, 'x^2'],
      [b, 'x'],
      [c, ''],
    ]),
    line: poly([
      [m, 'x'],
      [intercept, ''],
    ]),
    delta: poly([
      [m, 'h'],
      [a, 'h^2'],
    ]),
    quotient: poly([
      [m, ''],
      [a, 'h'],
    ]),
  };
}
export function countExample(q: Counter) {
  const nonempty = q.rows.filter((v): v is string => v !== null);
  const unique = [...new Set(nonempty)];
  return { total: q.rows.length, nonempty, unique };
}
export function explainExample(q: Example, p: Prefs, hint: boolean) {
  const brief = p.depth === '简短',
    detail = p.depth === '详细';
  if (q.kind === 'slope') {
    const { x } = q;
    const { fn, fx, m, up, down, line, delta, quotient } = calc(q);
    if (hint || p.style === '启发')
      return (
        '先不求导。用 $x=' +
        x +
        '$ 和 $x=' +
        x +
        '+h$ 取曲线上两点，写出纵坐标的差。\n\n' +
        '为什么要先约去 $h$，再让 $h$ 趋近于 0？想一想直接令分母为零会怎样。'
      );
    const at = simple(x);
    const intro = {
      推导: '从导数定义出发，先算两点之间的割线斜率，再取极限。',
      类比: '把横坐标当成时间，函数值当成位置。用位移除以时间间隔，得到平均速度。让时间间隔趋近零，就得到瞬时速度。',
      案例:
        '让 $h$ 先取 1，再取 −1，两条割线的斜率分别是 ' +
        (m + q.a) +
        ' 和 ' +
        (m - q.a) +
        '。它们还不是切线斜率。',
    }[p.style];
    const pointSlope =
      m === 0
        ? '切线水平，纵坐标与切点相同。'
        : '把切点和斜率代入点斜式：$' +
          poly([
            [1, 'y'],
            [-fx, ''],
          ]) +
          '=' +
          m +
          '(' +
          poly([
            [1, 'x'],
            [-x, ''],
          ]) +
          ')$。';
    return [
      !brief && intro,
      '已知 $f(x)=' + fn + '$，切点是 $(' + x + ',' + fx + ')$。',
      !brief && '**1　作差**\n$f(' + x + '+h)-f(' + x + ')=' + delta + '$。',
      !brief && '**2　除以非零的增量**\n当 $h\\ne0$ 时，差商为 $' + quotient + '$。此时仍然是割线。',
      (brief ? '' : '**3　取极限**\n') + "$$f'(" + x + ')=\\lim_{h\\to 0}(' + quotient + ')=' + m + '$$',
      detail && pointSlope,
      '切线斜率为 **' + m + '**，切线方程是 $y=' + line + '$。',
      !brief && p.level === '入门' && '切点的高度来自原函数，斜率来自差商的极限。',
      detail &&
        '**换一种算法核对**\n对这个二次函数，对称点的割线斜率等于中点横坐标处的切线斜率。$[f(' +
          at +
          '+1)-f(' +
          at +
          '-1)]/2$ 等于 $(' +
          up +
          '-' +
          simple(down) +
          ')/2=' +
          m +
          '$。这条等式不适用于所有函数。',
    ]
      .filter(Boolean)
      .join('\n\n')
      .replace(/(\$\$)\n\n/, '$1\n');
  }
  const { total, nonempty, unique } = countExample(q);
  const name = q.column;
  if (hint || p.style === '启发')
    return '先给每一行编号，再划掉值为 NULL 的格子。剩余的值里，哪些会因为 DISTINCT 合并？\n\n注意：划掉一格和删掉整行是两回事。';
  const lead = {
    推导: '按同一组输入依次检查三个条件：有这行吗？列值非空吗？这个非空值已出现过吗？',
    案例: '试着在这组记录末尾再加一行 NULL。只有按行计数的结果会增加 1。',
    类比: '把每行想成一次签到。先数签到单，再数填了学号的单，最后数来过的不同学生。',
  }[p.style];
  const lines = [
    '`COUNT(*)` = **' + total + '**，每一行都算。',
    '`COUNT(' + name + ')` = **' + nonempty.length + '**，跳过 ' + (total - nonempty.length) + ' 个 NULL。',
    '`COUNT(DISTINCT ' +
      name +
      ')` = **' +
      unique.length +
      '**，再合并 ' +
      (nonempty.length - unique.length) +
      ' 个重复值。',
  ];
  const display = unique.map(
    (s) => q.tokens?.[q.rows.indexOf(s)] ?? (s.toUpperCase() === 'NULL' ? "'" + s + "'" : s),
  );
  const literal = unique.find((s) => s.toLowerCase() === 'null');
  return [
    !brief && lead,
    lines.join('\n'),
    detail && (display.length ? '留下的不同非空值是：' + display.join('、') + '。' : '这一列没有非空值。'),
    literal && "带引号的 '" + literal + "' 是文本，不是空值。",
    !brief && '这里按同一组记录计算，文本逐字相同才算重复。',
  ]
    .filter(Boolean)
    .join('\n\n');
}
