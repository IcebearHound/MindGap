import { type GuideInput, type Request } from './ask.ts';
import type { Passage } from './collect.ts';
import { nextSentence, reread, instruction, inForce } from './continuation.ts';

// Two labelled checks in a worksheet are not mutually exclusive choices.
// Only use explicit sufficient conditions and violations of necessary ones.
// A missing statement is neither a positive nor a negative observation.
const label = /^[“「]([\p{L}]{2,14})[”」](?:看[^，,；;]{1,22}[，,]|[：:])/u;
const passed =
  /^(?:只要)?([\p{L}]{2,10})(?:就|即)(?:算|记为|判为|视为|算作)(?:是|对|达成|合格|正确|通过|有效|成功)(?:[，,][^，,]{1,10}(?:也|仍)(?:照记|算对|算数|有效))?$/u;
const necessary =
  /(?:^|且|并且|而且)((?:没有|未曾|未)(?:接受|获得|用|得到|收到|使用|借用)?过?(?:任何)?([\p{L}、]{2,20}))才(?:算|能|算作|视为|判为)(?:达成|合格|有效|正确|成功|通过|是)$/u;
const request =
  /(?:这|那)?(?:两|2)(?:栏|项|个(?:结果|指标|项目|选项|格子))(?:各自?|分别)?(?:该|应该|要)?(?:怎么|如何|怎样)(?:填|判|记|算|勾|选)(?:写|断|录|定)?[呢啊]?[?？]?$/;

// Interpret a demonstrative only when exactly one instruction in the last
// cited text names a spoken phrase AND records a positive event beside it.
function heard(input: GuideInput) {
  const prior = reread(input);
  const words = prior.flatMap((p) =>
    [...p.body.matchAll(new RegExp(instruction.source, 'gu'))].map((m) => ({ p, m })),
  );
  if (words.length !== 1) return;
  const { p, m } = words[0];
  const tail = p.body.slice(m.index + m[0].length);
  if (
    /未|不|没|别|禁|如|若|才|除|后|再|另|则|只|无须|建议|选择|分别/.test(tail) ||
    /拒|未|不|没|别|禁|会|打算/.test(m[1])
  )
    return;
  const record =
    /^[，,]?(?:并且|同时|并)(?:(?:由|请|让)[\p{L}]{1,6})?(?:在[\p{L}]{1,9}[上里中])?(?:勾选|记作|标为|填上|写上|记为|标记为)[“「]已([\p{L}]{2,6})[”」]$/u.exec(
      tail,
    );
  if (record) return { p, word: m[2], event: record[1] };
}

// Only parse a single subject directly performing the action. Never infer
// the subject of a distant clause or treat “refused to X” as “X”.
function observation(input: GuideInput, facts: string, trigger: string) {
  const parts = facts.split(/[，,；;。]/).filter(Boolean);
  if (!parts.length || parts.length > 2 || /[未没无不或且才并而再拒]/.test(trigger)) return;
  const actor =
    /^(?:那|那么|如果|假如|若|已知)?(?:他|她|我|该生|当事人|参加者|参赛者|选手|同学|小\p{Script=Han}|[甲乙丙丁AB])?(?:第一次|起初|先|直接|已经|已)?/u;
  const clause = parts[0].replace(actor, '');
  const hearing = /^(?:听完|听到|听了)了?这一?句话(?:后|以后)?(?:就|便|直接)?/;
  const action = clause.replace(hearing, '');
  const verb = action.replace(/^([选走填交投写取拿按答])了/, '$1').replace(/了$/, '');
  if (verb !== trigger) {
    // A colour or direction may include a classifier, but a second
    // direction changes the value (north and northeast are not the same).
    if (
      !/^(?:[选填按投][红橙黄绿青蓝紫黑白灰粉棕]色|[选走按][上下左右前后东西南北][侧边面路道门梯口方线端])$/.test(
        verb,
      ) ||
      verb.slice(0, -1) !== trigger
    )
      return;
  }
  if (hearing.test(clause)) {
    if (
      parts[1] &&
      !/^(?:并|最后|终于|最终|随后|也)?(?:成功)?(?:到|抵达|走到|完成)[\p{L}]{1,12}$/u.test(parts[1])
    )
      return;
    const prior = heard(input);
    if (prior) return { action, event: prior.event, prior };
  } else if (parts[1]) {
    const direct =
      /^(?:同时|并且|而且|且|也|又|还|并|但|已经|已){0,2}(?:接受|获得|得到|使用|收到|借用)[了过]?([\p{L}]{2,6})$/u.exec(
        parts[1],
      );
    if (direct) return { action, event: direct[1] };
  }
}

type Outcome = { used: Passage[] } & ({ compare: true } | { compare?: false; gap: boolean; answer: string });
export function rubric(input: GuideInput, q: Request, pool: Passage[]): Outcome | undefined {
  const match = request.exec(input.question);
  if (!match || input.material || q.hint || (q.wanted && q.wanted !== '课件')) return;
  const facts = input.question.slice(0, match.index);
  const pairs = pool.filter(
    (p) =>
      p.ref.kind === '课件' &&
      !p.warnings.length &&
      label.test(p.body) &&
      label.test(nextSentence(p)?.body ?? ''),
  );
  if (!pairs.length) return;
  const a = pairs[0],
    b = nextSentence(a)!;
  const names = [a, b].map((p) => label.exec(p.body)![1]);
  if (names[0] === names[1]) return;
  const [yes, no] = [a, b].map((p) => p.body.replace(label, ''));
  const trigger = passed.exec(yes)?.[1];
  const ban = necessary.exec(no);
  if (!trigger || !ban || /(?:或|只要|除非|例如|可能|据说)/.test(no.slice(0, ban.index))) return;
  const actions = ban[2].split(/或者|或|、/);
  if (actions.some((s) => s.length < 2 || s.length > 6 || /且|并|而|无需|不|未|才|没有/.test(s))) return;
  const observed = observation(input, facts, trigger);
  if (
    !observed &&
    !facts.replaceAll('了', '').includes(trigger) &&
    !names.some((n) => facts.includes(n)) &&
    q.lookup.compare(b.body).hits < 2
  )
    return;
  if (!inForce(a) || !inForce(b))
    return { gap: true, used: [], answer: '这两项规则附近有例外、更正或适用范围。请先核对当前采用的规定。' };
  for (const row of [a, b]) {
    const name = label.exec(row.body)![1];
    const other = pool.find(
      (p) =>
        !p.warnings.length &&
        p.ref.kind !== '词条' &&
        p.body !== row.body &&
        (!q.wanted || q.wanted === p.ref.kind) &&
        label.exec(p.body)?.[1] === name &&
        inForce(p),
    );
    if (other) return { compare: true, used: [row, other] };
  }
  const unresolved = {
    gap: true,
    used: [a, b],
    answer:
      '我找到了两条判断规则，还不能确定两项结果。请说明实际做了什么，以及是否发生过「' + ban[2] + '」。',
  };
  if (pairs.length !== 1 || !observed || !actions.includes(observed.event)) return unresolved;
  const { prior: previous, event, action: positive } = observed;
  const premises = [
    positive !== trigger ? '「' + positive + '」指「' + trigger + '」' : '',
    previous ? '「这句话」指上一问的「' + previous.word + '」' : '',
  ].filter(Boolean);
  const condition = premises.length ? '按以下前提判断：' + premises.join('，') + '。' : '';
  const result = '**' + names[0] + '：是**　**' + names[1] + '：否**';
  const reason =
    '「' +
    trigger +
    '」满足第一条；' +
    (previous ? '上一问的原文把这次操作记作「已' + event + '」' : '题中已经发生了「' + event + '」') +
    '，不符合第二条的「' +
    ban[1] +
    '」。';
  const body = [result, condition + reason];
  if (q.depth === '详细') body.push('自测：如果没有「' + event + '」，第二条还有什么条件要检查？');
  return { gap: false, used: [a, b, ...(previous ? [previous.p] : [])], answer: body.join('\n\n') };
}
