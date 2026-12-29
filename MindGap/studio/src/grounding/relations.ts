import { key } from './ask.ts';
import type { Passage } from './collect.ts';

export type Definition = { name: string; verb: string; description: string };
type Relation =
  | { kind: 'definition'; def: Definition }
  | { kind: 'rule'; mode: 'need' | 'enough' | 'iff' | 'scope'; when: string; then: string }
  | { kind: 'cause'; why: string; effect: string }
  | { kind: 'steps'; steps: string[] }
  | { kind: 'compare'; pair: [Definition, Definition] }
  | { kind: 'example' | 'counter' | 'analogy' | 'point' };
export type Reading = { passages: Passage[]; text: string; relation: Relation };

export function definition(s: string): Definition | undefined {
  const rev = /^(?:把|将)?([^，,；;]{4,95}?)(?:称为|叫作|叫做)([^，,；;]{1,26})$/.exec(s);
  if (rev && !/[不非未]$/.test(rev[1])) return { name: rev[2], verb: '指', description: rev[1] };
  const match =
    /^(?:所谓的?)?([^，,;；:：]{1,32}?)(?:则)?(是指|指的是|定义为|就是|指(?!针|向|数|标|令|定)|是|代表|表示|描述|衡量|反映|特点是|适用于|用于|要求|允许|遵循|采用|负责|发生在|保留|统计|包含|包括|分为|等于|为|[:：]|\s+(?:is defined as|refers to|is)\s+)\s*(.{2,155})$/i.exec(
      s,
    );
  if (!match) return;
  const [, name, verb, description] = match;
  if (
    /(?:[不非无未也则就都仅又更才只或]|\d+\s*\.)$/.test(name) ||
    /^(?:它|这|其|该|由|若|故|所以|当|因为|现在|注意|说明|即|例如|例子|对于|假设|如果|只有|任何)/.test(
      name,
    ) ||
    /^(?:证明|例|结论|定义|问题|结果|步骤|内容|原理|原因|条件|练习)$/.test(name) ||
    /^(?:否|不是说|因为|第\d|由此)/.test(description)
  )
    return;
  if (verb === '为' && /(?:认|作|因|成|视|称|名|记|即|改|写|转|分)$/.test(name)) return;
  return { name: name.trim(), verb: verb.trim() === verb ? verb : ' ' + verb.trim() + ' ', description };
}

function conditional(s: string): Relation | undefined {
  if (/否则|除非|反之|然而|但是|不意味着|并不是|并非/.test(s)) return;
  const explicit = /^(.{2,48}?)的(前提|必要条件|充分条件|充要条件)是(.{2,64})$/.exec(s);
  const reverse = /^(.{2,46}?)是(.{2,54}?)的(必要条件|充分条件|充要条件)$/.exec(s);
  if (explicit || reverse) {
    const [then, mode, when] = explicit ? explicit.slice(1) : [reverse![2], reverse![3], reverse![1]];
    if (/[不非]$/.test(when) || /并不|[，,；;]|不一定是|未必是|可能是/.test(s)) return;
    return {
      kind: 'rule',
      when,
      then,
      mode: mode === '充要条件' ? 'iff' : mode === '充分条件' ? 'enough' : 'need',
    };
  }
  const iff = /^([^，,；;]{2,48}?)当且仅当([^，,；;]{2,72})$/.exec(s);
  if (iff && !/[不非]$/.test(iff[1])) return { kind: 'rule', when: iff[2], then: iff[1], mode: 'iff' };
  const r =
    /^(只有(?:当)?|仅当|只要|假如|如果|若|当且仅当|当|在|假设|(?=[^，,]+时[，,]))(.{2,72}?)[，,]\s*(.+)$/.exec(
      s,
    ) ?? /^(只有(?:当)?|只要|若|如果)([^，,]{2,48}?)(才.{2,64}|则.{2,64}|就.{2,64})$/.exec(s);
  if (!r) return;
  const [, word, when, then] = r;
  // Never promote the first of several clauses to a sufficient condition.
  if (/[，,；;]/.test(then) || /^(?:和|或|并且|且|才是说|其|此时|还要|同时满足)/.test(then)) return;
  if (word === '在' && !/(?:下|时|中|内|上|期间)$/.test(when)) return;
  const need = /^(?:只有|仅当)/.test(word);
  if (need && !then.includes('才')) return;
  const mode = need
    ? 'need'
    : word === '当且仅当'
      ? 'iff'
      : /只要|如果|若|假如/.test(word) && !/可能|或许|通常|大概|建议|有时|一般|才/.test(then)
        ? 'enough'
        : 'scope';
  return { kind: 'rule', mode, when: when.trim(), then: then.trim() };
}

function causal(s: string): Relation | undefined {
  if (
    /(?:不|未|没有|并非|可能|通常|有时|或许|未必)(?:会|能|是|足以|一定|就|都|直接)?(?:导致|引起|造成|因为|由于)|不代表|不意味着|但是|而是|不表示|并非|并不/.test(
      s,
    )
  )
    return;
  const reason =
    /^(?:之所以)?(.{2,76}?)[，,]?\s*(?:是因为|是由于|其原因是|原因在于|原因是|因为|这是由于|这是因为)(.{2,92})$/.exec(
      s,
    );
  const trim = (s: string) => s.replace(/^[，,。]\s*|[，,。]$/g, '').trim();
  if (reason) return { kind: 'cause', effect: trim(reason[1]), why: trim(reason[2]) };
  const forward =
    /^(?:因为|由于)(.{2,76}?)[，,]\s*(?:所以|因而|因此)?(.{2,92})$/.exec(s) ??
    /^(.{2,76}?)[，,。]\s*(?:所以|因此|因而|从而|于是)(.{2,92})$/.exec(s) ??
    /^([^，,]{2,44}?)(?:导致|引起|造成)(.{2,84})$/.exec(s);
  if (!forward || /[不非]$|可能|未必|不一定|有时|或许|通常/.test(forward[1])) return;
  return { kind: 'cause', why: trim(forward[1]), effect: trim(forward[2]) };
}

const order =
  /^(?:(?:第([一二三四五六七八九1-9])步|步骤\s*([一二三四五六七八九1-9]))[、:：.．\s]*|([①②③④⑤⑥⑦⑧⑨])|[（(]?([一二三四五六七八九1-9])(?:[、)）]|[.．](?!\d)))\s*(.+)$/;
export function numberOf(s: string) {
  const at = '一二三四五六七八九'.indexOf(s);
  return at >= 0 ? at + 1 : Number(s);
}
function step(s: string) {
  const m = order.exec(s);
  if (!m) return;
  return { n: m[3] ? '①②③④⑤⑥⑦⑧⑨'.indexOf(m[3]) + 1 : numberOf(m[1] || m[2] || m[4]), text: m[5].trim() };
}

function workflow(p: Passage): Reading | undefined {
  const list = [p],
    steps: string[] = [];
  const first = step(p.body);
  if (first?.n === 1) {
    let row: Passage | undefined = p;
    while (row) {
      const info = step(row.body);
      if (!info) break;
      if (info.n !== steps.length + 1) return;
      if (row !== p) list.push(row);
      steps.push(info.text);
      row = row.next;
    }
    // Numbered properties and glossaries are common on slides. An ordinal
    // alone doesn't establish that one bullet must be done after another.
    const explicit = /步骤|流程|操作|顺序|教程/.test(p.heading) || /^第.+步|^步骤/.test(p.body);
    if (
      !explicit &&
      !steps.every((s) =>
        /^(?:将|把|在|用|先|再|按|对|打开|确定|读|记录|写|求|绘|标|画|设|建|选|检查|计算|整理|保存|取|找出|统计|观察|测|调整|导入|点击|关闭|启动|完成|处理|输入|放|比较|代入|验证|生成|连接)/.test(
          s,
        ),
      )
    )
      return;
  } else if (/^(?:[^，,；;]{1,48}[，,]\s*)?(?:先(?!后|进|前|天|验|导|生|例)|首先)/.test(p.body)) {
    const parts = p.body.split(/[，,；;]\s*(?=然后|再|其次|接着|随后|最后|接下来)/);
    steps.push(...parts);
    let row = p.next;
    while (row && /^(?:然后|再|其次|接着|随后|最后|接下来)/.test(row.body)) {
      steps.push(row.body);
      list.push(row);
      row = row.next;
    }
  } else if (/^.{1,24}(?:的流程|的步骤|顺序|步骤|流程)[:：为是]/.test(p.body)) {
    steps.push(...p.body.replace(/^.+?(?:顺序|步骤|流程)[:：为是]/, '').split(/\s*(?:→|->|⇒)\s*/));
  }
  if (steps.length < 2 || steps.length > 6 || steps.some((s) => s.length < 2 || s.length > 75)) return;
  return { passages: list, text: list.map((x) => x.body).join('。'), relation: { kind: 'steps', steps } };
}

function read(p: Passage): Reading | undefined {
  const { body, next } = p;
  const s = step(body)?.text ?? body;
  function single(relation: Relation): Reading {
    return { passages: [p], text: s, relation };
  }
  if (p.ref.kind === '词条') {
    const def = definition(s);
    return single({
      kind: 'definition',
      def: def && key(def.name) === key(p.heading) ? def : { name: p.heading, verb: '指', description: s },
    });
  }
  if (/^反例[：:，,\s]/.test(s)) return single({ kind: 'counter' });
  if (/^(?:例如|比如|举例|例子|例[:：]|举个例子|以.+为例)/.test(s)) return single({ kind: 'example' });
  if (/(?:好比|就像|可以类比|可以比作)/.test(s)) return single({ kind: 'analogy' });
  const steps = workflow(p);
  if (steps) return steps;
  if (
    /^(?:然后|其次|再|接着|随后|最后|此外|因此|从而|所以|因而|于是|这时|其实|上述|它|其|该|可见|进而|但|而|才|除非|否则|这说明)/.test(
      s,
    )
  )
    return;
  const rule = conditional(s);
  if (rule) return single(rule);
  if (/^(?:只有|仅当|只要|假如|如果|若|当且仅当|假设)/.test(s)) return single({ kind: 'point' });
  if (next && /^(?:因此|所以|因而|于是|这是因为)/.test(next.body)) {
    const text = s + '。' + next.body;
    const pair = causal(text);
    if (pair) return { passages: [p, next], text, relation: pair };
  }
  const cause = causal(s);
  if (cause) return single(cause);
  const parts = s.split(/\s*[，,;；]\s*(?:而)?/);
  if (parts.length === 2) {
    const a = definition(parts[0]),
      b = definition(parts[1]);
    if (
      a &&
      b &&
      a.name !== b.name &&
      (a.verb === b.verb || /[，,;；]\s*而/.test(s)) &&
      a.description !== b.description
    )
      return single({ kind: 'compare', pair: [a, b] });
  }
  const def = definition(s);
  if (def) return single({ kind: 'definition', def });
  // A statement with its own predicate still helps with a named topic. A
  // heading, a tag cloud or an isolated equation is not an explanation.
  if (
    s.length >= 5 &&
    /(?:不|必须|不能|禁止|可|应|先|需要|将|能|对|保持|变为|影响|明显|上升|下降|增加|减少|大于|小于|高于|低于|导致|包含|表示|称为|要|供|属于|数据|之间|依赖|[=<>≤≥])/u.test(
      s,
    )
  )
    return single({ kind: 'point' });
}

export function readings(rows: Passage[]) {
  const result: Reading[] = [];
  const used = new Set<Passage>();
  for (const row of rows) {
    // Don't parse the beginning of a rule and the end of its exception
    // as one condition. The extractive path keeps both sentences intact.
    if (row.qualified || used.has(row)) continue;
    const item = read(row);
    if (!item) continue;
    result.push(item);
    for (const x of item.passages) used.add(x);
  }
  return result;
}
