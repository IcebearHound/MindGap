import { compact, conditional, exampleQuote, readExample } from '../conditional/frequencies.ts';

/** The only place allowed to infer a generator from a passage. A keyword
 * alone ("stack", "mean", "COUNT") is not a rule. Keep the distinction
 * between a formula supplied in the lesson and numbers invented for practice. */
export type Rule =
  | 'stack'
  | 'queue'
  | 'column'
  | 'distinct'
  | 'distinct-nonnull'
  | 'rate'
  | 'binary'
  | 'binary-upper'
  | 'mean'
  | 'weighted'
  | 'sequence'
  | 'density'
  | { kind: 'conditional'; counts: number[] }
  | 'ohm'
  | 'speed';

function linear(rule: string): Rule | undefined {
  const stack = /^(?:栈|堆栈|stack)(?:[（(]stack[)）])?/.exec(rule);
  const queue = /^(?:队列|queue)(?:[（(]queue[)）])?/.exec(rule);
  if (
    !(stack || queue) ||
    /#|不|非|无序|除外|但|特殊|以外|违反|可以|有时/.test(rule) ||
    (stack && /队列|先进先出|fifo/.test(rule)) ||
    (queue && /栈|后进先出|lifo/.test(rule))
  )
    return;
  const description = rule
    .slice((stack ?? queue)![0].length)
    .replace(/^(?:只允许|只能|只在)[^，,]{3,32}[，,]/, '')
    .replace(
      /(?:先进后出|后进先出|先进先出|lifo|fifo)(?:[（(](?:先进后出|后进先出|先进先出|lifo|fifo)[)）])?/g,
      '#',
    );
  if (
    /^(?:的(?:特点|特性|原则)是|是|具有|遵循|采用|按|满足|：|:|指)(?:一种|一个)?(?:满足|遵循|具有|采用)?#(?:的|原则的|特性的|特点的)?(?:原则|特点|特性|结构|线性表|线性结构|数据结构|规则|顺序|策略)?$/.test(
      description,
    )
  )
    return stack ? 'stack' : 'queue';
}

function sql(rule: string): Rule | undefined {
  const distinct =
    /(?:^|[，,；;])count\(distinct:[a-z_\p{Script=Han}][a-z0-9_\p{Script=Han}]*\)[：:]?([^，。；,;]{1,48})$/u.exec(
      rule,
    );
  const column =
    /(?:^|[，,；;])count\([a-z_\p{Script=Han}][a-z0-9_\p{Script=Han}]*\)[：:]?([^，。；,;]{1,48})$/u.exec(
      rule,
    );
  if (!distinct && !column) return;
  const desc = (distinct ?? column)![1];
  if (
    /不(?!同|计入|参与)|无需|无须|错误|包括空|包含空|也统计空|并非|误解|注意|可能|有时|没有|未去重|仅当|但|假如|(?:跳过|排除|忽略|过滤|除去|排斥).{0,8}非空/.test(
      rule,
    ) ||
    /(?:和|与|包含|包括|保留|计入|统计|加上)(?:空值|null)|(?:空值|null)(?:也|参与|计入|算作)|(?:去重|统计|过滤|忽略|跳过)(?:失败|无效)/.test(
      desc,
    )
  )
    return;
  if (/(?:跳过|排除|忽略|过滤|除去|排斥).{0,8}非null/.test(desc)) return;
  const skipsNull =
    /非空|非null|(?:跳过|排除|忽略|过滤)[^，。；,;]{0,18}(?:null|为空|空值)|(?:null|空值)(?:不计入|不参与)/.test(
      desc,
    );
  const uniqueRule = /去重|(?:计数|统计|计算).{0,8}不同|唯一值/.test(desc);
  if (distinct && uniqueRule) return skipsNull ? 'distinct' : 'distinct-nonnull';
  if (!distinct && skipsNull && !uniqueRule && /统计|计算|计数|跳过|排除|忽略|过滤|不计入|不参与/.test(desc))
    return 'column';
}

function formula(text: string): Rule | undefined {
  // Keep the exact relation: in particular, a weight sum is not a sample
  // count, distance is not displacement, and U / I is not I / U.
  const f = text
    .normalize('NFKC')
    .replace(/\\(?:times|cdot)|·|\*/g, '×')
    .replace(/\\div|÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\\(?:d?frac)\{([a-z])\}\{([a-z])\}/g, '$1/$2')
    .replace(/\\rho/g, 'ρ');
  const mean =
    /^(?:算术)?平均(?:数|值)(?:\(mean\))?(?:是指|指|定义为|是|等于|为|=|:)(?:(?:各|各个|全部|所有|一组|这组)?(?:数据|数值|观测值|数)(?:的总和|的?和|之和|总和|相加后再)|总和|总量)(除以|\/|与)(?:数据|数值|观测值|这些数|数)?的?(?:个数|总个数|数量|项数)(之比|的比值)?$/.exec(
      f,
    );
  if (mean && (mean[1] === '与') === !!mean[2]) return 'mean';
  const weighted =
    /^加权平均(?:数|值)(?:是指|指|定义为|是|等于|为|=|:)(?:各(?:个|项)?|所有)?(?:数据|数值|观测值)(?:与|乘以|分别乘以)(?:其|各自|对应|相应)?的?权重(?:的?乘积之和|的?乘积的和|后求和|后相加|后的总和),?(?:再)?(除以|\/|与)(?:各|所有|全部)?权重(?:之和|的和|总和)(之比|的比值)?$/.exec(
      f,
    );
  if (weighted && (weighted[1] === '与') === !!weighted[2]) return 'weighted';
  if (
    /^等差数列(?:的)?通项(?:公式)?(?:是|为|=|:|为:)?a_?(?:n|\{n\})=a_?(?:1|\{1\})\+(?:\(n-1\)×?d|d×?\(n-1\))$/.test(
      f,
    )
  )
    return 'sequence';
  if (
    /^(?:物体的|物质的)?密度(?:的?公式)?(?:是指|指|定义为|是|等于|为|=|:)(?:(?:物体的|物质的)?质量(?:(?:除以|\/)(?:其|物体的|物质的)?体积|与(?:其|物体的|物质的)?体积(?:的比值|之比))|ρ=m\/v)$/.test(
      f,
    )
  )
    return 'density';
  if (
    /^(?:在?温度(?:保持)?不变时,)?(?:部分电路的?)?欧姆定律(?:的?公式)?(?:是|为|=|:|为:)(?:i=u\/r|u=i×?r|u=r×?i|r=u\/i)$/.test(
      f,
    )
  )
    return 'ohm';
  if (
    /^平均速率(?:的?公式)?(?:是指|指|定义为|是|等于|为|=|:)(?:总路程(?:(?:除以|\/)总时间|与总时间(?:的比值|之比))|v=s\/t)$/.test(
      f,
    )
  )
    return 'speed';
}

function identify(rule: string): Rule | undefined {
  if (/反例|错误|不成立|不适用|误区|假设|只有|不一定|未必|例外|不能|不要/.test(rule)) return;
  if (
    /^平均变化率(?:[:：=]|是(?:指)?|定义为|指)(?:函数值的?变化量(?:(?:与|和)自变量的?变化量(?:之比|的比值)|(?:除以|\/)自变量的?变化量)|δy\/δx)$/.test(
      rule,
    )
  )
    return 'rate';
  if (
    /^(?:在)?(?:升序数组|升序序列|递增数组|递增序列)(?:中|上)?[，,](?:若|当|如果)?(?:中间值|中间元素|a\[mid\])(?:小于目标|<target)(?:值)?(?:时)?[，,](?:则|那么)?(?:(?:它左边的值也一定|左侧(?:的)?元素(?:也)?(?:都|均))小于目标值?|(?:令|更新)?left=mid\+1)$/.test(
      rule,
    )
  )
    return 'binary';
  if (
    /^(?:在)?(?:升序数组|升序序列|递增数组|递增序列)(?:中|上)?[，,](?:若|当|如果)?(?:中间值|中间元素|a\[mid\])(?:大于目标|>target)(?:值)?(?:时)?[，,](?:则|那么)?(?:(?:它右边的值也一定|右侧(?:的)?元素(?:也)?(?:都|均))大于目标值?|(?:令|更新)?right=mid[-−]1)$/.test(
      rule,
    )
  )
    return 'binary-upper';
  return linear(rule) ?? sql(rule) ?? formula(rule);
}

export function sourceRule(body: string, term?: string) {
  if (!term && conditional.test(body)) {
    const example = readExample([{ title: '', text: body }], 0, true);
    if (example && exampleQuote(body, example) === body)
      return {
        rule: { kind: 'conditional' as const, counts: compact(body).match(/\d+/g)!.map(Number) },
        length: body.replace(/\s/g, '').length,
      };
  }
  const raw = (term && !body.startsWith(term) ? term + '：' : '') + body;
  if (/count\s*\(\s*distinct\s*[:：]/i.test(raw)) return;
  const text = raw
    .replace(/count\s*\(\s*distinct\s+/gi, 'count(distinct:')
    .replace(/[\s$]/g, '')
    .toLowerCase();
  const rule = identify(text);
  return rule ? { rule, length: text.length } : undefined;
}
