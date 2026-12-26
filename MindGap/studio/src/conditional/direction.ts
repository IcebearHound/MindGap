import { compact, type Example } from './frequencies.ts';

export type Direction = { givenGroup: boolean; absent: boolean };

export function pageRequest(raw: string, title: string) {
  return (
    raw === '请讲解这页：' + title ||
    raw === '没跟上：' + title ||
    raw === '请按步骤推导这页，说明每一步的条件。' ||
    raw === '用生活中的例子讲解这页。'
  );
}

export function negated(event: string) {
  if (/^(?:会|是|喜欢)/.test(event)) return '不' + event;
  if (event.startsWith('已')) return '未' + event.slice(1);
  return '没' + event;
}
export function reversed(d: Direction): Direction {
  return { ...d, givenGroup: !d.givenGroup };
}

export function selection(x: Example, d: Direction) {
  const { first, second, actor, event, target, a, b } = x;
  const column = d.absent ? negated(event) : event;
  const both = d.absent ? first.total - first.hits : first.hits;
  const extra = d.absent ? second.total - second.hits : second.hits;
  const total = d.givenGroup ? first.total : both + extra;
  const symbol = d.absent ? '\\overline{' + b + '}' : b;
  return {
    both,
    extra,
    total,
    column,
    given: d.givenGroup ? target : actor + column,
    goal: d.givenGroup ? actor + column : target,
    formula: 'P(' + (d.givenGroup ? symbol : a) + '\\mid ' + (d.givenGroup ? a : symbol) + ')',
  };
}

export function percentage(n: number, total: number) {
  const hundredths = n * 10000;
  return (hundredths % total ? '≈ ' : '= ') + Math.round(hundredths / total) / 100 + '%';
}

// User numbers, names and previous questions locate a direction only.
// Never copy new counts into the lesson table.
const preamble =
  /^(?:请问|请|帮我|能不能|可以|给我|用类比|用一个例子|打个比方|用案例|用公式|按步骤|一步一步|详细|简单|具体|简短|讲解|推导|讲讲|解释|一下|为什么|为何|怎么|只给提示|只给思路|不要给出答案|不要告诉我答案|那|如果|若|当|在|看到|已知|观察到|假如|现在|根据|这页|课件上|课件|例题|[,。:])+/;
const continuation =
  /^(?:反过来|倒过来|换个方向|条件反过来|交换条件|再讲一遍|没看懂|为什么|分母为什么变|分母怎么选|换个例子讲|再举个例子|给个提示)(?:呢|吗)?$/;
const problem = /分[子母]|概率|为什么|为何|推断|P\(|怎么(?:算|选)|比例|多少|反过来|条件/;

export function direction(x: Example, raw: string, previous = ''): Direction | 'uncertain' | undefined {
  const full = compact(raw).replace(/[?。!]+$/, '');
  const q = full
    .replace(
      /(?:别|不要)(?:直接)?(?:告诉我|给我|给出|透露)?(?:答案|结果)|只(?:给|要)(?:我)?(?:一点|一个)?(?:思路|提示)/g,
      '',
    )
    .replace(preamble, '');
  const { first, second, a, b, actor, target, event } = x;
  const forward = 'P(' + b + '|' + a + ')',
    inverse = 'P(' + a + '|' + b + ')';
  const direct = first.hits + '/' + first.total;
  const reverse = first.hits + '/(' + first.hits + '+' + second.hits + ')';
  const sum = first.hits + second.hits;
  const generic = full === '分母为什么变' || full === '条件换方向,分母为什么变' || full === '分母怎么选';
  if (previous && continuation.test(full.replace(/^那/, ''))) {
    const before = direction(x, previous);
    if (before && before !== 'uncertain')
      return /反过来|倒过来|换个方向|交换条件/.test(full) ? reversed(before) : before;
  }
  if (generic) return { givenGroup: false, absent: false };
  if (!problem.test(full) && !(/呢$/.test(q) && previous)) return;
  if (![event, target, first.name, forward, inverse, reverse, direct].some((term) => q.includes(term)))
    return /P\(.+\|/.test(q) ? 'uncertain' : undefined;
  if (
    /改成|改为|增加|减少|去掉|额外|新增|换成\d|变成|更正|明天|明日|下次|明年|或者|独立|因果|导致|一定|至少|至多|连续|两次|两天|每次|每天|反例|[\d０-９]\s+[\d０-９]/.test(
      raw,
    )
  )
    return 'uncertain';

  // Require the entire surrounding text to be accounted for. In particular
  // “小王带伞” cannot match a question about someone else by its suffix.
  const statement = q
    .replaceAll(forward, '')
    .replaceAll(inverse, '')
    .replaceAll(reverse, '')
    .replaceAll(direct, '')
    .replaceAll(first.hits + '/' + sum, '')
    .replaceAll(first.hits + '+' + second.hits, '');
  if (statement.match(/\d+/g)?.some((s) => ![String(first.total), String(sum)].includes(s)))
    return 'uncertain';
  const rest = statement
    .replace(/\d+/g, '')
    .replaceAll(target, '')
    .replaceAll(first.name, '')
    .replaceAll(actor + event, '')
    .replaceAll(actor + '没' + event, '')
    .replaceAll(actor + '没有' + event, '')
    .replaceAll(actor + '不' + event, '')
    .replaceAll('没有' + event, '')
    .replaceAll('没' + event, '')
    .replaceAll('不' + event, '')
    .replaceAll(event, '')
    .replace(
      /(?:能否|可不可以|为什么|为啥|为何|怎么|怎样|是多少|多少|应该|而不是|不是|不能|不用|而非|还是|可以|算出|用的|分子|分母|不同|一样|有何|有什么|区分|区别|分别|计算|条件|概率|方向|比较|比例|推断|判断|反推|根据|代表|表示|含义|意思|选择|这里|只有|已知|看到|是|为|的|变|用|取|选|求|算|时|呢|吗|了|和|与|来|要|加|都|又|在|这|那|对|[,。:、?=])/g,
      '',
    );
  if (rest) return 'uncertain';
  const absent = ['没', '没有', '不'].some((s) => q.includes(s + event));
  if (absent && (!x.population || sum === first.total + second.total || /\d|P\(/.test(q))) return 'uncertain';
  const order = (one: string, two: string) =>
    one && q.includes(one) && (!q.includes(two) || q.indexOf(one) < q.indexOf(two));
  const symbol = q.includes(forward) || q.includes(inverse) ? !!order(forward, inverse) : undefined;
  const plain = q.replaceAll(first.name, target);
  const groupAt = plain.indexOf(target),
    eventAt = plain.indexOf(event);
  const named = groupAt >= 0 && eventAt >= 0 ? groupAt < eventAt : undefined;
  if (named === undefined && (groupAt >= 0 || eventAt >= 0)) {
    if (!/已知|看到|观察到|分母|时|如果/.test(full) && !(previous && q.endsWith('呢'))) return 'uncertain';
    const groupKnown = groupAt >= 0;
    if (symbol !== undefined && symbol !== groupKnown) return 'uncertain';
  }
  if (symbol !== undefined && named !== undefined && symbol !== named) return 'uncertain';
  const givenGroup =
    symbol ?? named ?? (eventAt >= 0 ? false : groupAt >= 0 ? true : !!order(direct, reverse));
  return { givenGroup, absent };
}
