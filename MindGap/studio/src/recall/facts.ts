/** Match the same named slot on both sides. No bag of numbers: exchanging two
 * labels must matter, exchanging the order of the sentences must not. */
export type Fact = {
  key: string;
  label: string;
  shown: string;
  value: string;
  op?: string;
  amount?: number[];
};
export type Difference = { kind: '数值' | '方向'; title: string; detail: string };

export function fold(s: string) {
  return s
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\\(?:geq?|leq?|neq?)\b/g, (q) => compareWords.get(q) ?? q)
    .replace(/\b(distinct)\s+(?=\w)/gi, '$1\u00b7')
    .replace(/[\s$\x60]/g, '')
    .replace(/\b(distinct)·(?=\w)/gi, '$1 ')
    .replace(/\*\*(?=\D|$)/g, '')
    .replace(/−/g, '-')
    .replace(/℃/g, '°C')
    .replace(/μ/g, 'µ')
    .replace(/(\d)[×*]10\^(?:\{([+-]?\d+)\}|([+-]?\d+))/g, '$1e$2$3')
    .replace(/(\d),(?=\d{3}(?![\d\])]))/g, '$1')
    .replace(
      /(?:[<>!]=|==|不(?:得)?(?:低于|小于|少于|超过|高于|大于|多于)|[大小]于(?:或)?等于|至少为?|至多为?|最多为?|不(?:能)?等于|不为(?=[+-]?\d)|等于|大于|小于|高于|低于|超过)/g,
      (q) => compareWords.get(q) ?? q,
    );
}
const compareWords = new Map<string, string>();
for (const [sign, words] of [
  ['≥', '>= \\ge \\geq 大于等于 大于或等于 不低于 不得低于 不小于 不得小于 不少于 不得少于 至少 至少为'],
  [
    '≤',
    '<= \\le \\leq 小于等于 小于或等于 不超过 不得超过 不高于 不得高于 不大于 不得大于 不多于 不得多于 至多 至多为 最多 最多为',
  ],
  ['≠', '!= \\ne \\neq 不等于 不能等于 不为'],
  ['=', '== 等于'],
  ['>', '大于 高于 超过'],
  ['<', '小于 低于'],
])
  for (const word of words.split(' ')) compareWords.set(word, sign);

const units = new Map<string, [string, number]>();
function unit(names: string, axis: string, factor = 1) {
  for (const name of names.split(' ')) units.set(name, [axis, factor]);
}
unit('Hz 赫兹', '频率');
unit('kHz KHz 千赫 千赫兹', '频率', 1e3);
unit('MHz 兆赫 兆赫兹', '频率', 1e6);
unit('GHz 吉赫兹', '频率', 1e9);
unit('s 秒', '时长');
unit('ms 毫秒', '时长', 1e-3);
unit('µs 微秒', '时长', 1e-6);
unit('ns 纳秒', '时长', 1e-9);
unit('min 分钟', '时长', 60);
unit('h 小时', '时长', 3600);
unit('m 米', '长度');
unit('km 千米 公里', '长度', 1e3);
unit('cm 厘米', '长度', 1e-2);
unit('mm 毫米', '长度', 1e-3);
unit('µm 微米', '长度', 1e-6);
unit('nm 纳米', '长度', 1e-9);
unit('kg 千克 公斤', '质量');
unit('g 克', '质量', 1e-3);
unit('mg 毫克', '质量', 1e-6);
unit('L 升', '容量');
unit('mL ml 毫升', '容量', 1e-3);
unit('m/s 米每秒', '速度');
unit('km/h 千米每小时', '速度', 1 / 3.6);
unit('km/s 千米每秒', '速度', 1e3);
unit('°C 摄氏度', '温度');
unit('° 度', '角度');
unit('B 字节', '字节');
unit('KiB', '字节', 1024);
unit('MiB', '字节', 1048576);
unit('KB kB', '字节', 1e3);
unit('MB', '字节', 1e6);
unit('V 伏', '电压');
unit('mV 毫伏', '电压', 1e-3);
unit('A 安', '电流');
unit('mA 毫安', '电流', 1e-3);
unit('Ω 欧姆', '电阻');
unit('kΩ 千欧', '电阻', 1e3);
unit('Pa 帕', '压强');
unit('kPa 千帕', '压强', 1e3);
unit('', '纯数');
unit('%', '纯数', 1e-2);
unit('‰', '纯数', 1e-3);
for (const name of ['次', '个', '行', '条', '倍', '人', '种', '本', '位', '门', '页', '分', '元'])
  unit(name, name);
const bases: Record<string, string> = {
  频率: 'Hz',
  时长: '秒',
  长度: '米',
  质量: 'kg',
  容量: 'L',
  速度: 'm/s',
  字节: 'B',
  电压: 'V',
  电流: 'A',
  电阻: 'Ω',
  压强: 'Pa',
};

const lead =
  /^(?:我记得|我认为|我的理解是|应该是|那么|此时|这时|则|同时|分别令|令|只有当?|若|如果|只要|当|仅当)/;
function trim(s: string) {
  const value = s.replace(lead, '').replace(/(?:的时候|(?<!小)时|的情况下)$/, '');
  // A condition can be followed by its consequence without a comma.
  const clause = /^(?:[^,]{1,18}在)?(.{1,30}[<>=≠≤≥].{1,30}?)(?:(?<!小)时|就|才|则)/.exec(value);
  return clause?.[1] ?? value;
}
const chinese = (s: string) =>
  /^[零一二两三四五六七八九十]$/.test(s)
    ? '零一二三四五六七八九十'.indexOf(s.replace('两', '二'))
    : Number(s);
const identifier = /^(?:[a-z_]\w{0,24}\([\w* ]{1,38}\)|[a-z_]\w{0,24}|[\p{Script=Han}a-z_]{2,26})$/iu;

function quantity(s: string): Fact | undefined {
  const match =
    /(?:([+-]?(?:\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?|[一二两三四五六七八九十零]))(?:(?:~|至|到|–|—|-)([+-]?\d+(?:\.\d+)?))?)([a-zA-Z°µΩ%‰/\p{Script=Han}]{0,7})$/u.exec(
      s,
    );
  if (!match) return;
  const [, a, b, measure] = match;
  const scale = units.get(measure);
  if (!scale) return;
  const rest = s.slice(0, match.index);
  const relation =
    /(?:的)?(?:结果|数值|范围)?(?:应当|应该|必须|应|会|要|约|大约)?([≥≤≠=<>]|为|是|在|得到|得|只算|算|设为|设置为|保持在|返回|取值为)?$/.exec(
      rest,
    )!;
  const label = rest.slice(0, relation.index);
  if (
    !identifier.test(label) ||
    (!measure && !relation[1]) ||
    /^(?:第|图|题|表|步骤|日期|例|编号|第几个)$/.test(label) ||
    /[不非]$/.test(label)
  )
    return;
  const amount = [a, ...(b ? [b] : [])].map((n) => chinese(n) * scale[1]);
  if (amount.some((v) => !Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER)) return;
  const op = /^[≥≤≠=<>]$/.test(relation[1]) ? relation[1] : '=';
  return {
    key: '量:' + (label.includes('(') ? label.toLowerCase() : label),
    label,
    shown: label + op + match[0],
    value: scale[0],
    op,
    amount,
  };
}

const inverse: Record<string, string> = { '>': '<', '<': '>', '≥': '≤', '≤': '≥', '=': '=', '≠': '≠' };
function boundary(s: string): Fact | undefined {
  const pair = /^([^<>=≤≥≠]+)([<>≤≥≠=])([^<>=≤≥≠]+)$/.exec(s);
  if (!pair || !identifier.test(pair[1]) || !identifier.test(pair[3])) return;
  const operand = (v: string) =>
    v.replace(/^(?:左端点|左边界|左指针)$/, 'left').replace(/^(?:右端点|右边界|右指针)$/, 'right');
  const a = operand(pair[1]),
    b = operand(pair[3]),
    op = pair[2];
  return {
    key: '界:' + [a, b].sort().join(':'),
    label: pair[1] + '、' + pair[3],
    shown: s,
    value: a <= b ? op : inverse[op],
  };
}

const flips = [
  ['上升|升高|增加|增大|提高|扩大|增多|变大|变高|上调', '下降|降低|减少|减小|缩小|变少|变小|变低|下调'],
  ['正比', '反比'],
  ['正相关', '负相关'],
  ['顺时针', '逆时针'],
  ['向左', '向右'],
  ['向上', '向下'],
  ['升序', '降序'],
  ['先进先出|先入先出', '后进先出|后入先出'],
].map(([a, b]) => new RegExp('(' + a + ')|(' + b + ')'));
const negative =
  /并不|并非|不会|不能|不得|不可|无需|禁止|不(?!变量|动点|定积分|等式)|未(?=能|曾|被|达到|满足|使用)/;
function* verbal(s: string): Generator<Fact> {
  if (s.length < 4 || s.length > 72 || /[<>≤≥≠]/.test(s)) return;
  const call = /^([a-z_]\w*\([\w* ]+\))(.+)$/i.exec(s);
  if (call) {
    const [, label, predicate] = call;
    const key = label.toLowerCase();
    if (/去重/.test(predicate)) {
      yield {
        key: '去重:' + key,
        label,
        shown: s,
        value: /不(?:会|需要)?去重|无需去重/.test(predicate) ? '否' : '是',
      };
      return;
    }
    if (
      /(?:null|空值|为空|非空|所有行|全部行)/i.test(predicate) &&
      !/以外|之外|除非|除了|不一定/.test(predicate)
    ) {
      const excludes = /跳过|忽略|排除/.test(predicate);
      if (excludes || /统计|计入|计算|包括|包含|数/.test(predicate)) {
        const skip = excludes !== /不(?:会)?(?:跳过|忽略|排除|统计|计入|计算|包括|包含|数)/.test(predicate);
        yield { key: '空值:' + key, label, shown: s, value: skip !== /非空/.test(predicate) ? '略' : '计' };
        return;
      }
    }
  }
  const neg = negative.test(s);
  const base = s
    .replace(/无需/, '不需要')
    .replace(negative, '')
    .replace(/仍然|也|仍|应该|允许|可以|一定|会|能|的|都|才/g, '');
  if (base.length < 4) return;
  if (!/^(?:如果|若|并且|或者|但是|因此|所以)/.test(base))
    yield { key: '否:' + base.toLowerCase(), label: base, shown: s, value: neg ? '否' : '是' };
  if (neg) return;
  for (const [i, re] of flips.entries()) {
    const m = re.exec(base);
    if (!m) continue;
    const topic = base.replace(re, '');
    if (topic.length >= 2 && !re.test(topic))
      yield { key: '向:' + i + ':' + topic, label: topic, shown: s, value: m[1] ? '+' : '-' };
  }
}

export function* facts(line: string): Generator<Fact> {
  for (const interval of line.matchAll(/(?:^|区间|范围|为|是|:)([[(])(\w+),(\w+)([\])])/g)) {
    const [, lo, a, b, hi] = interval;
    yield { key: '域:' + a + ',' + b, label: a + '、' + b, shown: lo + a + ',' + b + hi, value: lo + hi };
  }
  for (const part of line.split(/[,;]|或(?=[A-Za-z_]\w*=[A-Za-z_]\w*[+-]\d+)/)) {
    const s = trim(part);
    const step = /^([a-z_]\w*)=([a-z_]\w*)([+-])(\d+)$/i.exec(s);
    if (step) {
      yield {
        key: '步:' + step[1] + '=' + step[2] + ':' + step[4],
        label: step[1],
        shown: s,
        value: step[3],
      };
      continue;
    }
    const amount = quantity(s) ?? boundary(s);
    if (amount) yield amount;
    else yield* verbal(s);
  }
}

export function contrast(a: Fact, b: Fact): Difference | undefined {
  const both = '对照「' + a.shown + '」和「' + b.shown + '」。';
  if (a.amount && b.amount) {
    if (a.amount.length !== b.amount.length) return;
    const same =
      a.value === b.value &&
      a.amount.every(
        (v, i) => Math.abs(v - b.amount![i]) <= 1e-9 * Math.max(Math.abs(v), Math.abs(b.amount![i])),
      );
    if (!same) {
      if (a.op !== b.op) return;
      const measure = a.value !== b.value || (a.value !== '纯数' && a.value.length > 1);
      let detail = measure ? '请核对大小和取值范围。' : '按原句的条件重新计算，会得到哪个结果？';
      if (a.value !== b.value) detail = '两处的单位是否写全，表示的是同一种量吗？';
      else if (bases[a.value] && a.shown.replace(/^.*\d/, '') !== b.shown.replace(/^.*\d/, '')) {
        const units = bases[a.value];
        const show = (numbers: number[]) =>
          numbers.map((x) => Number(x.toPrecision(12))).join(' 至 ') + ' ' + units;
        detail = '统一单位后，分别为 ' + show(a.amount) + ' 和 ' + show(b.amount) + '。';
      }
      return {
        kind: '数值',
        title: measure ? '核对「' + a.label + '」的数值和单位' : '核对「' + a.label + '」的结果',
        detail: both + detail,
      };
    }
    if (a.op === b.op) return;
    if ((a.op === '=' || b.op === '=') && /[≤≥]/.test(a.op! + b.op!)) return;
  } else if (a.value === b.value) return;
  const edge = a.amount || /^(?:界|域):/.test(a.key);
  const title = edge
    ? '核对边界与等号'
    : a.key.startsWith('否:')
      ? '核对否定词'
      : a.key.startsWith('步:')
        ? '核对「' + a.label + '」的加减方向'
        : a.key.startsWith('空值:')
          ? '「' + a.label + '」计入空值吗？'
          : '核对「' + a.label + '」的含义';
  return {
    kind: '方向',
    title,
    detail: both + (edge ? '取到边界时，两种说法有什么区别？' : '两处说的是同一种情形吗？'),
  };
}
