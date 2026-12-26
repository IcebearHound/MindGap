import type { Draft } from './prompts.ts';
import type { Rule } from './rules.ts';

const list = (values: (string | number)[]) => values.join('、');
const pair = (x: number, y: number) => list([x, y]);
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);

/** Only fixed units or a single unambiguous order/interval per exercise.
 * Never fill a missing distractor with a duplicate answer. */
export function exercise(
  topic: string,
  seed: number,
  question: string,
  result: string,
  wrong: string[],
  steps: string,
  hint: string,
): Draft | undefined {
  const options = Array.from(new Set(wrong))
    .filter((s) => s !== result)
    .slice(0, 2);
  const key = seed % 3;
  if (
    !Number.isInteger(key) ||
    key < 0 ||
    options.length !== 2 ||
    !result ||
    !steps ||
    !hint ||
    [question, result, ...options].some((s) => !s || /NaN|Infinity|undefined/.test(s))
  )
    return;
  options.splice(key, 0, result);
  return {
    topic,
    quality: 11,
    kind: '迁移练习',
    question,
    answer: result + '。' + steps,
    options,
    key,
    hint,
  };
}

function trace(stack: boolean, n: number, round: number, key: number) {
  const [scene, insert, take, direction] = stack
    ? [['绘图软件的撤销栈', '仓库机器人的指令栈', '程序的调用栈'][round % 3], '压入', '弹出', '栈底到栈顶']
    : [['候车区的叫号队列', '展馆的取票队列', '客服的工单队列'][round % 3], '入队', '出队', '队首到队尾'];
  const codes = Array.from({ length: 5 }, (_, i) => 10 + ((n * 17 + i * (13 + (n % 10))) % 89));
  const order = ['+++−++−', '++−++−+', '++++−−+', '+++−+−+'][round % 4];
  const state: number[] = [],
    log: string[] = [],
    removed: number[] = [];
  let p = 0;
  for (const action of order) {
    if (action === '+') {
      const value = codes[p++];
      state.push(value);
      log.push(insert + ' ' + value);
    } else {
      if (!state.length) return;
      removed.push((stack ? state.pop() : state.shift())!);
      log.push(take + '一次');
    }
  }
  if (state.length !== 3 || p !== codes.length || new Set(codes).size !== p) return;
  const [a, b, c] = stack ? [...state].reverse() : state;
  return exercise(
    stack ? '栈' : '队列',
    key,
    scene + '最初为空。依次执行：' + list(log) + '。随后连续' + take + '两次，取出的编号依次是什么？',
    pair(a, b),
    [pair(c, b), pair(a, c)],
    '先前两次' +
      take +
      '依次取走 ' +
      list(removed) +
      '。此时从' +
      direction +
      '是 ' +
      list(state) +
      '，接下来应从' +
      (stack ? '栈顶' : '队首') +
      '依次取走 ' +
      pair(a, b) +
      '。',
    '画出容器，每次操作都更新已有编号。题目问的是操作完成后再取走的两项。',
  );
}

function aggregate(rule: 'column' | 'distinct' | 'distinct-nonnull', n: number, round: number, key: number) {
  const distinct = rule !== 'column',
    nulls = rule !== 'distinct-nonnull';
  const [table, field] = [
    ['借阅流水', 'book_id'],
    ['设备日志', 'sensor_id'],
    ['仓库出入记录', 'part_id'],
    ['订单明细', 'store_id'],
  ][round % 4];
  const values = Array.from({ length: 3 + (n % 5) }, (_, i) => String(11 + ((n * 5 + i * 13) % 89)));
  const rows = [...values];
  rows.splice(1 + (n % 3), 0, values.at(-1)!);
  if (n % 2) rows.push(values[1]);
  if (nulls) rows.splice(n % rows.length, 0, 'NULL');
  let event = '';
  const initial = list(rows);
  if (round % 3 === 1) {
    const extra = [values[0], String(11 + ((n * 5 + values.length * 13) % 89))];
    if (nulls && n % 2) extra.reverse();
    rows.push(...extra);
    event = '又在末尾追加两行，值依次为 ' + list(extra) + '。';
  } else if (round % 3 === 2) {
    // The phrase “第 ... 个” refers to the explicitly enumerated list,
    // not to an implicit physical order of rows in a relational table.
    const i = rows.findIndex((v) => v !== 'NULL' && rows.indexOf(v) === rows.lastIndexOf(v));
    if (i < 0) return;
    rows.splice(i, 1);
    event = '删去上面列出的第 ' + (i + 1) + ' 个值所在的那行。';
  }
  const observed = rows.filter((x) => x !== 'NULL'),
    unique = Array.from(new Set(observed));
  if (observed.length <= unique.length || nulls !== rows.includes('NULL')) return;
  const count = distinct ? unique.length : observed.length;
  const expression = 'COUNT(' + (distinct ? 'DISTINCT ' : '') + field + ')';
  const wrong = [rows.length, distinct ? observed.length : unique.length, count - 1, count + 1];
  return exercise(
    distinct ? '去重计数' : '列计数',
    key,
    table +
      '中，整列 ' +
      field +
      ' 依次为 ' +
      initial +
      '。' +
      event +
      '此时对全表计算 ' +
      expression +
      '，结果是多少？',
    String(count),
    wrong.map(String),
    '当前共有 ' +
      rows.length +
      ' 行。' +
      (nulls ? '跳过 NULL 后剩 ' + observed.length + ' 行。' : '') +
      (distinct
        ? '合并重复值后只剩 ' + list(unique) + '，共 ' + count + ' 种。'
        : '没有 DISTINCT，重复出现的非空值也要逐行计入。'),
    '先按题意更新整列，再看括号中是否要求把相同编号合并。',
  );
}

function slope(n: number, round: number, key: number) {
  const [name, unit] = [
    ['蓄水量', 'L'],
    ['仓库的库存量', '件'],
    ['气球高度', 'm'],
    ['容器温度', '℃'],
  ][round % 4];
  const start = 1 + (n % 13),
    duration = 2 + (n % 7),
    end = start + duration;
  const before = 70 + (n % 29),
    after = before + (round % 2 ? 1 : -1) * duration * (2 + (n % 6));
  const delta = after - before,
    rate = delta / duration;
  const format = (x: number) => x + ' ' + unit + '/min';
  if (!Number.isInteger(rate) || rate === 0 || end <= start) return;
  return exercise(
    '平均变化率',
    key,
    name +
      '在第 ' +
      start +
      ' 分钟为 ' +
      before +
      ' ' +
      unit +
      '，第 ' +
      end +
      ' 分钟为 ' +
      after +
      ' ' +
      unit +
      '。这段时间内，' +
      name +
      '关于时间的平均变化率是多少？',
    format(rate),
    [-rate, delta].map(format),
    name +
      '的变化量是 ' +
      after +
      ' − ' +
      before +
      ' = ' +
      delta +
      ' ' +
      unit +
      '，用时 ' +
      end +
      ' − ' +
      start +
      ' = ' +
      duration +
      ' 分钟。相除得到 ' +
      format(rate) +
      '，' +
      (rate > 0 ? '正号表示净增加。' : '负号表示净减少。'),
    '起点不在零时刻。先分别求两个变化量，再确定变化的方向。',
  );
}

function search(upper: boolean, n: number, round: number, key: number) {
  const name = ['仓库货位号', '观测站编号', '展品编号'][round % 3];
  const left = 2 + (n % 53),
    mid = left + 2 + (n % 7),
    right = mid + (mid - left);
  const value = 126 + (n % 203),
    target = value + (upper ? -1 : 1) * (8 + (n % 21));
  if (!(left < mid && mid < right) || upper !== value > target) return;
  const interval = (a: number, b: number) => '[' + a + ', ' + b + ']';
  const keep = upper ? interval(left, mid - 1) : interval(mid + 1, right);
  return exercise(
    upper ? '升序二分上界' : '升序二分',
    key,
    name +
      '已按升序排列。二分查找当前的闭区间下标为 ' +
      interval(left, right) +
      '，正中间的编号为 ' +
      value +
      '，目标编号为 ' +
      target +
      '。仅依据本次比较，下一轮应保留哪个闭区间？',
    keep,
    [
      upper ? interval(left, mid) : interval(mid, right),
      upper ? interval(mid + 1, right) : interval(left, mid - 1),
    ],
    '中点下标是 (' +
      left +
      ' + ' +
      right +
      ') ÷ 2 = ' +
      mid +
      '。中点的编号 ' +
      value +
      (upper ? ' 大于 ' : ' 小于 ') +
      target +
      '，中点及其' +
      (upper ? '右' : '左') +
      '侧都应排除，保留 ' +
      keep +
      '。',
    '比较编号，更新下标。注意两个端点都在闭区间内。',
  );
}

function mean(n: number, round: number, key: number) {
  const [scene, unit] = [
    ['打印店每日印量', '份'],
    ['每场入场人数', '人'],
    ['每天收件量', '件'],
  ][round % 3];
  const avg = 25 + (n % 88),
    k = 2 + (n % 7);
  const values = [avg + k, avg - 2 * k, avg - 1, avg + 1 + k];
  if (n % 2) values.splice(1, 0, avg);
  const total = sum(values),
    size = values.length;
  if (total !== avg * size) return;
  if (round % 3 === 1) {
    const last = values.pop()!,
      part = sum(values);
    return exercise(
      '算术平均数',
      key,
      '展览馆办了 ' +
        size +
        ' 场展览，平均每场有 ' +
        avg +
        ' 人入场。前 ' +
        (size - 1) +
        ' 场依次有 ' +
        list(values) +
        ' 人入场。最后一场有多少人入场？',
      last + ' ' + unit,
      [avg, avg - k].map((v) => v + ' ' + unit),
      '总量为 ' +
        avg +
        ' × ' +
        size +
        ' = ' +
        total +
        ' ' +
        unit +
        '。前几次合计 ' +
        part +
        ' ' +
        unit +
        '，最后一次为 ' +
        total +
        ' − ' +
        part +
        ' = ' +
        last +
        ' ' +
        unit +
        '。',
      '已知平均数和总次数，可以先恢复总量。',
    );
  }
  let extra = '';
  if (round % 3 === 2) {
    const fixed = values[1];
    values[1] += size * (1 + (n % 5));
    extra = '其中第二项应更正为 ' + fixed + ' ' + unit + '。更正后，';
  }
  return exercise(
    '算术平均数',
    key,
    scene + '依次为 ' + list(values) + ' ' + unit + '。' + extra + '这些数的算术平均数是多少？',
    avg + ' ' + unit,
    [extra ? sum(values) / size : avg + k, avg - k].map((x) => x + ' ' + unit),
    (extra ? '替换错录的值，记录数不变。' : '') +
      '共 ' +
      size +
      ' 项，总量为 ' +
      total +
      ' ' +
      unit +
      '。用 ' +
      total +
      ' 除以 ' +
      size +
      ' 得到 ' +
      avg +
      ' ' +
      unit +
      '。',
    '先核对有效记录及总数。算术平均数要让每条记录贡献相同的权重。',
  );
}

function weighted(n: number, round: number, key: number) {
  const tag = ['作品评审', '课堂展示', '实验考核'][round % 3];
  const center = 45 + (n % 37),
    d = 6 * (1 + (n % 3));
  const values = [center - 2 * d, center, center + d];
  const weights = [1, 2, 3].map((w) => w * (1 + (n % 4)));
  if (n % 2) values.reverse();
  // Include non-normalized weights. The correct result, the plain mean and
  // the reversed-weight result must all be distinct exact values.
  const total = sum(weights),
    products = values.map((v, i) => v * weights[i]);
  const exact = sum(products) / total;
  const reverse = sum(values.map((v, i) => v * weights[2 - i])) / total;
  const plain = sum(values) / 3;
  if (![exact, plain, reverse].every(Number.isInteger)) return;
  return exercise(
    '加权平均数',
    key,
    tag +
      '的三项得分依次为 ' +
      list(values) +
      '，对应权重依次为 ' +
      list(weights) +
      '。按加权平均数计算，最终得分是多少？',
    String(exact),
    [plain, reverse].map(String),
    '按顺序相乘得到 ' +
      list(products) +
      '，加起来为 ' +
      sum(products) +
      '。权重合计 ' +
      total +
      '，用 ' +
      sum(products) +
      ' 除以 ' +
      total +
      ' 得到 ' +
      exact +
      ' 分。',
    '先将每个分数和对应的权重配成一对，再检查分母。',
  );
}

function sequence(n: number, round: number, key: number) {
  const [unit, item] = [
    ['个', '展架上的样品'],
    ['本', '书架上的书'],
    ['盆', '花架上的花'],
  ][round % 3];
  const first = 38 + (n % 57),
    step = 2 + (n % 4),
    index = 3 + (n % 6);
  const d = round % 2 ? -step : step;
  const answer = first + (index - 1) * d;
  if (answer <= 0) return;
  const fmt = (v: number) => v + ' ' + unit;
  return exercise(
    '等差数列',
    key,
    item +
      '按层计数。第一层有 ' +
      fmt(first) +
      '，从第二层起每层比上一层' +
      (d > 0 ? '多' : '少') +
      ' ' +
      fmt(step) +
      '。第 ' +
      index +
      ' 层有多少？',
    fmt(answer),
    [answer + d, answer - d].map(fmt),
    '第一层是首项，到第 ' +
      index +
      ' 层共变化 ' +
      (index - 1) +
      ' 次。公差为 ' +
      d +
      '，因此这一层有 ' +
      first +
      (d > 0 ? ' + ' : ' − ') +
      (index - 1) +
      ' × ' +
      step +
      ' = ' +
      fmt(answer) +
      '。',
    '先标出首项的位置，再数清从第一层到指定层跨了几步。',
  );
}

const ratios = {
  density: {
    title: '密度',
    scene: '实验室测量一块均匀的样品',
    names: ['质量', '密度', '体积'],
    units: ['g', 'g/cm³', 'cm³'],
  },
  ohm: {
    title: '欧姆定律',
    scene: '在理想电路中，定值电阻的温度保持不变',
    names: ['两端电压', '电流', '电阻值'],
    units: ['V', 'A', 'Ω'],
  },
  speed: {
    title: '平均速率',
    scene: '巡检车完成了一段行程',
    names: ['总路程', '平均速率', '总时间'],
    units: ['m', 'm/s', 's'],
  },
};
function ratio(rule: keyof typeof ratios, n: number, round: number, key: number) {
  const { title, scene, names, units } = ratios[rule];
  const a = 2 + (n % 7),
    b = 9 + (n % 23);
  const values = [a * b, a, b];
  const unknown = [1, 0, 2][round % 3];
  const [i, j] = [
    [1, 2],
    [0, 2],
    [0, 1],
  ][unknown];
  const fmt = (index: number) => values[index] + ' ' + units[index];
  const operation = unknown === 0 ? ' × ' : ' ÷ ';
  const expected = unknown === 0 ? values[i] * values[j] : values[i] / values[j];
  if (expected !== values[unknown] || !Number.isInteger(expected)) return;
  return exercise(
    title,
    key,
    scene +
      '。已知' +
      names[i] +
      '为 ' +
      fmt(i) +
      '，' +
      names[j] +
      '为 ' +
      fmt(j) +
      '。' +
      names[unknown] +
      '是多少？',
    fmt(unknown),
    [unknown === 0 ? a + b : values[j], expected + 1, expected - 1].map((v) => v + ' ' + units[unknown]),
    '由' +
      title +
      (rule === 'ohm' ? '' : '的定义') +
      '可得：' +
      names[unknown] +
      ' = ' +
      names[i] +
      operation +
      names[j] +
      '。代入得 ' +
      values[i] +
      operation +
      values[j] +
      ' = ' +
      fmt(unknown) +
      '。',
    '把已知量和所求量标在同一个关系式中，确认单位后再移项。',
  );
}

function denominator(n: number, round: number, key: number, original: number[]) {
  const [left, right, trait] = [
    ['绘画组', '摄影组', '戴眼镜'],
    ['上午场', '下午场', '持学生票'],
    ['合唱队', '舞蹈队', '会弹琴'],
  ][round % 3];
  // Keep both the printed parameters and all answer choices distinct from
  // the lecture's numbers. The unknown is a raw count, not a reduced fraction.
  const fresh = (start: number, offset = 0) => {
    while (original.includes(start) || original.includes(offset + start)) start++;
    return start;
  };
  const both = fresh(13 + (n % 23)),
    extra = fresh(16 + ((n * 7) % 27), both);
  const attribute = both + extra;
  const size = fresh(55 + (n % 29));
  const a = size === attribute ? fresh(size + 1) : size;
  const b = fresh(66 + ((n * 11) % 32), a);
  const direct = round % 2 === 1;
  const [given, goal] = direct ? ['在' + left, trait] : [trait, '在' + left];
  const total = direct ? a : attribute,
    other = direct ? attribute : a;
  const reason = direct
    ? '只在' + left + '内统计，不管是否' + trait + '都要计入分母。'
    : '两组中' + trait + '的人都要计入分母：' + both + ' + ' + extra + ' = ' + attribute + ' 人。';
  return exercise(
    '条件概率',
    key,
    '参加活动的每人只在一组。' +
      left +
      ' ' +
      a +
      ' 人，其中 ' +
      both +
      ' 人' +
      trait +
      '；' +
      right +
      ' ' +
      b +
      ' 人，其中 ' +
      extra +
      ' 人' +
      trait +
      '。从这两组的所有人中等可能抽一人，已知此人' +
      given +
      '，求此人' +
      goal +
      '的概率。按人数列式，分母取多少人？',
    total + ' 人',
    [other + ' 人', a + b + ' 人'],
    reason +
      '其中有 ' +
      both +
      ' 人同时满足两项，所求概率为 ' +
      both +
      '/' +
      total +
      '。反过来，已知「' +
      goal +
      '」才用 ' +
      other +
      ' 人作分母。',
    '把已知条件和要判断的目标分开。先圈出所有满足已知条件的人，不急着数同时满足两项的人。',
  );
}

export function scenario(rule: Rule, n: number, round: number, key: number) {
  if (typeof rule === 'object') return denominator(n, round, key, rule.counts);
  switch (rule) {
    case 'stack':
    case 'queue':
      return trace(rule === 'stack', n, round, key);
    case 'distinct':
    case 'distinct-nonnull':
    case 'column':
      return aggregate(rule, n, round, key);
    case 'rate':
      return slope(n, round, key);
    case 'binary':
    case 'binary-upper':
      return search(rule === 'binary-upper', n, round, key);
    case 'mean':
      return mean(n, round, key);
    case 'weighted':
      return weighted(n, round, key);
    case 'sequence':
      return sequence(n, round, key);
    case 'density':
    case 'ohm':
    case 'speed':
      return ratio(rule, n, round, key);
  }
}
