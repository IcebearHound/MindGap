import type { Source } from '../core/model.ts';
import { clock } from '../core/time.ts';
import { facts, fold } from '../recall/facts.ts';
import { ask, key, type Guide, type GuideInput, type Request } from './ask.ts';
import { collect, type Passage } from './collect.ts';
import { choose, type Plan } from './pick.ts';
import { numberOf, readings, type Definition, type Reading } from './relations.ts';
import { conditionalReply } from './conditional.ts';
import { situation } from './goals.ts';

export type { Guide, GuideInput } from './ask.ts';

const say = (s: string) => '「' + s.trim() + '」';
const end = (s: string) => (/[。！？.!?]$/.test(s) ? s : s + '。');
export const place = (ref: Source) =>
  ref.kind + (ref.kind === '转写' || ref.note ? ' ' + clock(ref.time) : ' P' + (ref.page + 1));

function ratio(d: Definition) {
  if (!/^(?:为|是|指|定义为|是指|指的是|等于|:|：)$/.test(d.verb)) return;
  if (/^(?:不|非|并非|仅|只|若|当|只有|有时|可能|并不|无)/.test(d.description)) return;
  const m =
    /^([^，,；;与]{1,22})与([^，,；;与]{1,22})(?:的比值|之比)$/.exec(d.description) ??
    /^([^，,；;与和]{1,22})和([^，,；;与和]{1,22})(?:的比值|之比)$/.exec(d.description) ??
    /^([^，,；;]{1,22}?)除以([^，,；;]{1,22})$/.exec(d.description);
  return m ? { numerator: m[1], denominator: m[2] } : undefined;
}

function compare([a, b]: [Definition, Definition], q: Request) {
  const u = ratio(a),
    v = ratio(b);
  if (u && v && u.denominator === v.denominator && u.numerator !== v.numerator) {
    const core =
      '两者都除以' +
      say(u.denominator) +
      '，区别在分子：' +
      say(a.name) +
      '用' +
      say(u.numerator) +
      '，' +
      say(b.name) +
      '用' +
      say(v.numerator) +
      '。';
    if (q.depth === '简短') return core;
    return (
      core +
      '\n' +
      (q.style === '类比'
        ? '把分母想成固定的底座。只替换上面那一格，就能看出这两条定义差在哪里。'
        : q.level === '入门'
          ? '先把分母遮住，只用两个分子认出对应的名称。'
          : '检查题目给的是' + say(u.numerator) + '还是' + say(v.numerator) + '，不能只看分母。')
    );
  }
  const both = [a, b].map((d) => '**' + d.name + '**' + d.verb + end(d.description)).join('\n');
  if (q.depth === '简短') return both;
  const split = (v: Definition) => /^([^，,；;]{2,42})的([\p{Script=Han}]{2,8})$/u.exec(v.description);
  const first = split(a),
    second = split(b);
  if (first && second && first[2] === second[2] && first[1] !== second[1] && a.verb === b.verb) {
    return '两句都说到' + say(first[2]) + '，不同的是前面的限定：\n' + both;
  }
  const verb =
    a.verb === b.verb &&
    /^(?:衡量|表示|遵循|统计|用于|采用|要求|保留|允许|描述|发生在|反映|负责|包含)/.test(a.verb)
      ? a.verb
      : '';
  const lens = verb
    ? '把两句都读到“' + verb + '”这个位置，再对照后面的内容。'
    : q.style === '类比'
      ? '像做两张标签卡，先遮住名称，只看说明能否把两张卡归位。'
      : '只按这里的两条说法区分，别把一边没提到的特点当成另一边的反面。';
  return both + '\n' + lens;
}

function explainDefinition(d: Definition, q: Request) {
  const { name, verb, description } = d;
  const fraction = ratio(d);
  if (fraction) {
    const { numerator: n, denominator: m } = fraction;
    const main = '求' + say(name) + '，用' + say(n) + '除以' + say(m) + '。';
    if (q.depth === '简短') return main;
    return (
      main +
      '\n' +
      (q.style === '类比'
        ? '把这两个量放进分数的上下两格：上面是' + say(n) + '，下面是' + say(m) + '。'
        : q.level === '入门'
          ? '原文的先后顺序有用：前一项是分子，后一项是分母。'
          : '分母是' + say(m) + '。把它跟分子对调，还是原来的定义吗？')
    );
  }
  const basic = '**' + name + '**' + verb + end(description);
  if (q.depth === '简短') return basic;
  const category =
    /^([^，,、；;]{3,55})的(现象|性质|方法|过程|关系|规则|能力|行为|系统|状态|属性|策略|指标|特性|结构|技术|操作|集合|协议|变化|物理量|量|数据结构|线性表|算法|次数|数量|距离|时间|方式|图|无向图|有向图|特征|程度|工具)$/.exec(
      description,
    );
  if (category && /^(?:为|是|指|定义为|是指|指的是|:|：)$/.test(verb)) {
    const [, limit, group] = category;
    const topic = limit.replace(/^(?:一类|一种|一个)/, '');
    if (q.style === '类比')
      return (
        basic + '\n像给资料归档：' + say(group) + '是大类，' + say(topic) + '才是把这一项单独标出来的标签。'
      );
    return (
      basic + '\n只说“' + group + '”还太宽。认出' + say(name) + '，关键是保留' + say(topic) + '这个限定。'
    );
  }
  const parts = description.split(/、|以及|和|与/).map((s) => s.trim());
  if (
    /包含|包括|分为/.test(verb) &&
    parts.length > 1 &&
    parts.length <= 6 &&
    parts.every((s) => s.length > 0 && s.length < 18)
  ) {
    return (
      basic +
      '\n' +
      (verb === '分为' ? '这里按类别读' : '这里列的是组成项') +
      '，不要把列举顺序当成操作步骤。'
    );
  }
  const limit = /仅当|只有|至少|至多|不能|必须|无需|并非|不一定|通常|只允许|并不|可能/.exec(description);
  if (limit) return basic + '\n留意“' + limit[0] + '”。把它删掉，句子的范围或语气会发生什么变化？';
  if (/^(?:衡量|负责|要求|用于|适用于|发生在|允许|遵循|采用|保留|统计)$/.test(verb)) {
    const role: Record<string, string> = {
      衡量: '衡量的指标',
      负责: '承担的任务',
      要求: '必须满足的要求',
      用于: '用途',
      适用于: '适用范围',
      发生在: '发生的情境',
      允许: '允许做的事',
      遵循: '遵循的规则',
      采用: '采用的办法',
      保留: '保留的内容',
      统计: '统计的对象',
    };
    if (role[verb]) return basic + '\n这里的“' + verb + '”说的是' + role[verb] + '，不要把它扩成完整定义。';
  }
  return basic;
}

function boundary(when: string) {
  const m =
    /^[^<>≤≥≠，,]{1,20}?(不超过|至少|至多|不低于|不小于|不大于|不高于|大于等于|小于等于|大于|小于|低于|高于|超过|>=|<=|≥|≤|>|<)\s*([+-]?\d+(?:\.\d+)?\s*[\p{Script=Han}A-Za-z℃°%‰]{0,6}?)\s*(?:时|的情况下)?$/u.exec(
      when,
    );
  if (!m || /不是|不能|不会|不一定|并非|且|或|分别|[，,]/.test(when)) return;
  const fact = Array.from(facts(fold(when))).find((f) => f.amount && f.op && /^[<>≤≥]$/.test(f.op));
  if (!fact) return;
  const inclusive = /[≤≥]/.test(fact.op!);
  return (
    '看清' + say(m[1]) + '：恰好等于' + say(m[2]) + '时，' + (inclusive ? '满足' : '不满足') + '这条条件。'
  );
}

function explainRule(r: Extract<Reading['relation'], { kind: 'rule' }>, body: string, q: Request) {
  const key = say(r.when);
  const lead = end(body);
  const short = q.depth === '简短';
  const edge = boundary(r.when);
  if (edge)
    return (
      lead +
      '\n' +
      edge +
      (short || r.mode === 'iff'
        ? ''
        : r.mode === 'need'
          ? '这条条件是必要的，不等于有它就够了。'
          : '原句未必说明条件不满足时的结果。')
    );
  switch (r.mode) {
    case 'need':
      return (
        lead +
        '\n' +
        (q.style === '类比' && !short
          ? '把' +
            key +
            '看成入场时要过的一道门：过不了就进不去，过了这道门却未必一路畅通。这里只比条件的方向。'
          : key +
            '是必要条件。' +
            (short
              ? ''
              : q.level === '熟练'
                ? '从结果可以倒推这条必要条件；要证充分性，还需给出正向推理。'
                : '单凭这句，不能把“少不了它”改成“有它就够了”。'))
      );
    case 'enough':
      return (
        lead +
        '\n' +
        (q.style === '类比' && !short
          ? '像拿到一条明确可走的路线：' + key + '对应这条路线的起点。原文没有说它是唯一的路。'
          : key +
            '是这里给出的充分条件。' +
            (short
              ? ''
              : q.level === '熟练'
                ? '这个方向成立，不等于逆命题成立。'
                : '不能仅凭这句话倒推：出现了这个结果，就一定满足这个条件。'))
      );
    case 'iff':
      return (
        lead +
        '\n这里同时给出必要和充分两个方向。' +
        (short ? '' : '从' + key + '出发能推到结论，反向也成立。')
      );
    case 'scope':
      return q.depth === '详细' ? lead + '\n这条结论的前提是' + key + '。' : lead;
  }
}

function steps(r: Extract<Reading['relation'], { kind: 'steps' }>, q: Request) {
  const i = q.step ? numberOf(q.step) - 1 : -1;
  if (i >= r.steps.length) return;
  const listed = r.steps.map((step, j) => (i === j ? '**第' + (j + 1) + '步**：' : j + 1 + '. ') + end(step));
  const text = i >= 0 && q.depth === '简短' ? listed[i] : listed.join('\n');
  if (q.depth === '简短') return text;
  for (let j = 1; j < r.steps.length; j++) {
    const previous = r.steps[j - 1],
      current = r.steps[j];
    const phrase =
      /(?:求出|得到|确定|算出|计算|选取|记下|找出|记录|画出|选择|写出)([\p{Script=Han}A-Za-z_]{2,18})$/u.exec(
        previous,
      )?.[1];
    if (phrase && current.includes(phrase))
      return text + '\n第' + j + '步和第' + (j + 1) + '步的衔接点是' + say(phrase) + '。';
  }
  return q.depth === '详细'
    ? text + '\n原文给出了次序。能否互换，还要看后一步是否用到了前一步的结果。'
    : text;
}

function discuss(item: Reading, q: Request) {
  const { relation: r, text } = item;
  switch (r.kind) {
    case 'definition':
      return explainDefinition(r.def, q);
    case 'rule':
      return explainRule(r, text, q);
    case 'steps':
      return steps(r, q);
    case 'cause': {
      const reason = say(r.why),
        effect = say(r.effect);
      if (
        q.mode === 'cause' &&
        q.name &&
        key(r.why).includes(key(q.name)) &&
        !key(r.effect).includes(key(q.name))
      )
        return (
          '这段把' +
          reason +
          '当作已知原因，解释的是' +
          effect +
          '。至于这个原因本身是怎么来的，原文没有说明。'
        );
      if (q.depth === '简短') return '原文用' + reason + '解释' + effect + '。';
      if (q.style === '类比')
        return (
          '把这段读成一支有方向的箭头：\n' +
          reason +
          ' → ' +
          effect +
          '。\n箭尾是这里给出的原因，箭头指向它解释的结果。'
        );
      return (
        '**原因**：' +
        end(r.why) +
        '\n**结果**：' +
        end(r.effect) +
        (q.level === '入门' ? '\n问“为什么”时，先说原因，再接上要解释的现象。' : '')
      );
    }
    default:
      return end(text);
  }
}

function hint(plan: Plan, q: Request): Guide {
  const { main, pair } = plan;
  const {
    relation: r,
    passages: [p],
  } = main;
  const clue = pair
    ? '把两个名称并排写下。原文是从同一个角度说明它们，还是分别说了不同特点？'
    : r.kind === 'rule'
      ? '把前提和结论分两行写。哪一行能推出另一行？先别把箭头画成双向。'
      : r.kind === 'cause'
        ? '先圈出要解释的现象。回到原句，哪个短语是在回答“为什么”，而不是重复现象？'
        : r.kind === 'steps'
          ? '先遮住后面的步骤。完成第一步后，手上多了什么，下一步要用它做什么？'
          : r.kind === 'definition' && ratio(r.def)
            ? '只画一条分数线。题目要找的两个量，谁在上面，谁在下面？'
            : r.kind === 'definition'
              ? '先认出它属于哪一类，再找限定词：少了哪几个字，定义就会过宽？'
              : '把要找的内容遮住，原句的哪个限定词能帮你缩小范围？';
  // Even the compact citation's hover text and the exported label must not
  // give away the solution before the learner opens the material.
  const word = r.kind === 'definition' && q.name === r.def.name && q.name.length <= 24 ? q.name : '';
  const refs = [p, ...(plan.other ? [plan.other.passages[0]] : [])].map(({ ref }) => ({
    ...ref,
    label: place(ref),
    quote: word && ref.quote.includes(word) ? word : '',
  }));
  return { refs, answer: word ? '围绕' + say(word) + '想一想：' + clue : clue };
}

function check(item: Reading) {
  const r = item.relation;
  switch (r.kind) {
    case 'rule':
      return '如果去掉' + say(r.when) + '这个限定，你还需要哪条新依据？';
    case 'cause':
      return '把' + say(r.why) + '遮住，剩下的文字能单独解释这个结果吗？';
    case 'steps':
      return '先遮住中间的步骤，你能只看开头和结尾把顺序复原吗？';
    case 'definition':
      return '遮住' + say(r.def.name) + '，只读剩下的部分，能把这个名称填回来吗？';
  }
}

export function citations(used: Passage[]) {
  const refs: Source[] = [];
  let start = 0;
  for (const [i, p] of used.entries()) {
    if (p.raw && p.at != null && i && used[i - 1].next === p && p.at + p.ref.quote.length - start <= 1990) {
      refs.at(-1)!.quote = p.raw.slice(start, p.at + p.ref.quote.length);
    } else {
      refs.push({ ...p.ref });
      start = p.at ?? 0;
    }
  }
  return refs;
}

export function render(plan: Plan, q: Request): Guide | undefined {
  if (q.hint) return hint(plan, q);
  const { main, other, extra, pair } = plan;
  const {
    relation: r,
    passages: [p],
  } = main;
  const used: Passage[] = [...main.passages, ...(other?.passages ?? []), ...(extra?.passages ?? [])];
  const refs = citations(used);
  if (plan.check && other) {
    return {
      refs,
      answer: [plan.check, ...[main, other].map((x) => place(x.passages[0].ref) + '：' + end(x.text))].join(
        '\n',
      ),
    };
  }
  const center = p.warnings.length ? end(main.text) : pair ? compare(pair, q) : discuss(main, q);
  if (!center) return;
  const lines = [center];
  if (q.mode === 'define' && q.name && !q.selected && r.kind !== 'definition' && r.kind !== 'compare')
    lines.unshift('这里没有给出单独的定义，只提到下列用法。');
  if (q.mode === 'cause' && r.kind !== 'cause')
    lines.push(
      /(?:可能|也许|或许|未必).{0,6}(?:导致|引起|造成)/.test(main.text)
        ? '这里说的是可能的联系，不能认定为确定的原因。'
        : '这段给出了' + (r.kind === 'rule' ? '适用条件' : '相关说法') + '，但没有直接解释原因。',
    );
  if (q.mode === 'rule' && r.kind !== 'rule' && !pair) lines.push('这里没有把必要条件和充分条件分开说明。');
  if (q.mode === 'steps' && r.kind !== 'steps') lines.push('这段没有给出完整的操作顺序。');
  if (extra) {
    const example = extra.relation.kind === 'example',
      analogy = extra.relation.kind === 'analogy';
    const line =
      example || analogy || extra.relation.kind === 'counter'
        ? end(extra.text)
        : '对照' + place(extra.passages[0].ref) + '：' + end(extra.text);
    if (example && q.style === '案例') lines.unshift(line);
    else lines.push(line);
  } else if (q.counter && r.kind !== 'counter') {
    const seek =
      r.kind !== 'rule'
        ? ''
        : r.mode === 'need'
          ? '要反驳“少不了这个条件”，得找到条件不满足、结果却出现的情形。'
          : r.mode === 'iff'
            ? '只要找出前提和结论中只有一个成立的情形，就能质疑双向关系。'
            : '要反驳这条推论，得找到条件满足、结论却不成立的情形。';
    lines.push('这几句没有列出反例。' + seek);
  } else if (q.example && r.kind !== 'example') lines.push('这段没有现成的例子。');
  if (q.depth === '详细' && !p.warnings.length && !pair) {
    const question = check(main);
    if (question) lines.push('自测：' + question);
  }
  if (p.warnings.length)
    lines.unshift(
      place(p.ref) + ' · ' + p.warnings.join('；') + (p.ref.kind === '转写' ? '，请回听核对。' : '。'),
    );
  return { refs, answer: lines.join('\n\n') };
}

export function interpret(input: GuideInput) {
  const q = ask(input);
  const passages = collect(input, q);
  const rows = readings(passages);
  const scope = situation(input.question, passages, q);
  const candidates = scope ? rows.filter((r) => r.passages.some((p) => scope.has(p))) : rows;
  const plan = choose(candidates, input, q);
  return { q, passages, rows, plan, scope };
}

export function guide(input: GuideInput): Guide | undefined {
  if (!input.lesson.slides[input.page]) return;
  const { plan, q } = interpret(input);
  const probability = conditionalReply(input, q);
  if (probability) return { answer: probability.answer, refs: probability.refs };
  return plan && render(plan, q);
}
