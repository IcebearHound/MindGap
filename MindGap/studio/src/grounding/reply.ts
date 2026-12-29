import { citation } from '../intelligence/search/passages.ts';
import { ask, type Request, type GuideInput, type Guide } from './ask.ts';
import { variants, highlight } from './versions.ts';
import type { Passage } from './collect.ts';
import { interpret, render, citations, place } from './index.ts';
import { requirement } from './requirement.ts';
import { type Focus, focus, type Similarity } from './focus.ts';
import { activities, questions, timedSpeech } from './goals.ts';
import { relatedLimits } from './limits.ts';
import { decide } from './decision.ts';
import { dependent, timing } from './continuation.ts';
import { wording } from './wording.ts';
import { rubric } from './rubric.ts';
import { conditionalReply } from './conditional.ts';
import { ringReply } from '../ring/reply.ts';
import { crossRead, noteRequest } from './crossRead.ts';

type Reply = Guide & {
  mode: '原文精讲' | '原句答疑' | '出处对照' | '资料不足' | '条件推演' | '队列推演' | '课堂对读' | '笔记核对';
};

// A short handout fits in the sentence budget. Do not first encode every
// paragraph and then encode it again, or discard all but one hit per page.
// These internal references must never be displayed as evidence themselves.
export function shortHandout(input: GuideInput) {
  const { lesson: l } = input;
  if (
    l.sample ||
    input.hint ||
    input.material ||
    input.context ||
    l.cues.length ||
    l.notes.length ||
    l.slides.length > 8 ||
    !l.slides.some((s) => s.text.trim()) ||
    l.slides.reduce((sum, s) => sum + s.text.length, 0) > 1500
  )
    return;
  const q = ask(input);
  if (!q.name || q.hint) return;
  return l.slides.map(({ title, text }, page) => citation({ lesson: l, page, title, text }, text));
}

function missing(label: string): Reply {
  const advice = label.includes('同一时间')
    ? '可查「同时」或「同一时刻」，再和每天的累计数区分开。'
    : /上限|下限/.test(label)
      ? (label.includes('上限') ? '可查「最多」「不超过」' : '可查「至少」「不低于」') +
        '，再核对限制的对象和单位。'
      : '请补充相关原文或老师的说明，再核对这道题。';
  return {
    mode: '资料不足',
    refs: [],
    answer: '在这节课的可读材料里，没有找到' + label + '。' + advice,
  };
}

function line(s: string) {
  return /[.。！!]$/.test(s) ? s : s + '。';
}
function format(p: Focus, q: Request) {
  const { main, basis, used, compare } = p;
  const short = q.depth === '简短';
  const example = /^(?:例如|比如|举例|例[:：])/;
  const lines = used.map((c) => {
    const body = line(c.body);
    if (short) return body;
    if (basis) {
      if (c === basis) return '**判断依据**\n' + body;
      if (c === main) return '**对照结果**\n' + body;
    }
    if (compare && q.pair) {
      const name = q.pair.find((s) => c.body.includes(s));
      if (name && !/[*$]/.test(body)) return body.replace(name, '**' + name + '**');
    }
    if (q.style === '推导') {
      const clause = /^((?:如果|若|只有|只要|遇到|当).{2,45}?[，,])(.+)$/.exec(body);
      if (clause) return '**条件**　' + clause[1].slice(0, -1) + '\n**原文说明**　' + clause[2];
    }
    if (q.style === '案例' && example.test(body)) return '**原文例子**\n' + body;
    if (!/[*$]/.test(body))
      return body.replace(
        /(?:并不|不一定|未必|不能|不计入|不得|必须|只有|才可|只能|仅限|至少|至多|仍可能|而不是|不等于)/,
        '**$&**',
      );
    return body;
  });
  if (q.depth === '详细') {
    const limit = /(?:并不|不一定|未必|不能|不得|必须|只有|只能|仅限|至少|至多|仍可能|而不是|不等于)/.exec(
      main.body,
    );
    if (limit) lines.push('自测：删去「' + limit[0] + '」，这句话的意思会怎样改变？');
    else if (compare && used.length > 1)
      lines.push('自测：分别遮住两种情况的结论，你能用原文里的条件把它们配回来吗？');
    else if (/[,，]/.test(main.body)) {
      const first = main.body.split(/[，,]/)[0];
      if (first.length >= 4 && first.length <= 35)
        lines.push('自测：读到「' + first + '」就停下，能接出后面的要点吗？');
    }
  }
  return lines.join('\n\n');
}

async function single(
  input: GuideInput,
  similarity?: Similarity,
  activity?: string,
): Promise<Reply | undefined> {
  const { q, passages, rows, plan, scope } = interpret(input);
  if (scope?.size === 0) return missing('这个操作阶段的规定');
  const probability = !activity && conditionalReply(input, q);
  if (probability) return probability;
  const need = q.hint ? undefined : requirement(input.question, q);
  const timingRequest = !q.hint && !input.material && !activity && timedSpeech.test(input.question);
  function contrast(sources: Passage[], intro: string): Reply {
    const marked = highlight(sources.map((p) => p.body));
    const lines = sources.map((p, i) => '**' + place(p.ref) + '**\n' + line(marked[i]));
    return { mode: '出处对照', answer: [intro, ...lines].join('\n\n'), refs: citations(sources) };
  }
  function parallel(main: Passage): Reply | undefined {
    const sources = variants(main, need ? passages.filter((p) => need.supports(p.body)) : passages, rows, q);
    if (!sources) return;
    const intro = (sources.length === 2 && plan?.check) || '几处记录不一致。请核对是否说的是同一件事。';
    return contrast(sources, intro);
  }
  function supported(used: Passage[], answer?: string, gap = false): Reply {
    for (const p of used) {
      const check = parallel(p);
      if (check) return check;
    }
    return {
      mode: gap ? '资料不足' : '原句答疑',
      answer: answer ?? format({ main: used[0], used, compare: false }, q),
      refs: citations(used),
    };
  }
  function limits(main: Passage) {
    if (
      q.hint ||
      input.material ||
      activity ||
      need ||
      q.counter ||
      q.step ||
      (q.mode !== 'overview' && q.mode !== 'rule')
    )
      return;
    const set = relatedLimits(input.question, main, passages);
    if (!set) return;
    if (!set.gap.length) return supported(set.used);
    const lines = set.used.map((p) => line(p.body));
    lines.push('还没有找到同一条件下关于「' + set.gap.join('」「') + '」的规定。请核对相关原文。');
    return supported(set.used, lines.join('\n\n'), true);
  }
  if (!q.hint && !input.material && !activity && !need && !q.counter && !q.step) {
    const judgement = rubric(input, q, passages);
    if (judgement) {
      if (judgement.compare)
        return contrast(judgement.used, '同一项有不同写法。先核对哪条规则适用于这次记录。');
      const show = q.depth !== '简短' || judgement.gap;
      const answer = [
        judgement.answer,
        ...(show ? judgement.used.slice(0, 2).map((p) => line(p.body)) : []),
      ].join('\n\n');
      return supported(judgement.used, answer, judgement.gap);
    }
    const policy = wording(input.question, q, passages);
    if (policy?.compare) return contrast(policy.used, '找到几条相关的编辑规定。请先核对各自适用的范围。');
    if (policy) return policy.used.length ? supported(policy.used) : missing('是否可以改动这段文字的规定');
  }
  if (
    plan &&
    !activity &&
    !timingRequest &&
    !need?.namedOrder &&
    (!need || need.supports(plan.main.text) || plan.check)
  ) {
    if (!plan.pair && (!plan.other || plan.check) && plan.main.passages.length === 1) {
      const check = parallel(plan.main.passages[0]);
      if (check) return check;
    }
    if (!plan.pair && !plan.check && !plan.other && !plan.extra && plan.main.passages.length === 1) {
      const related = limits(plan.main.passages[0]);
      if (related) return related;
    }
    const primary = render(plan, q);
    if (primary) return { ...primary, mode: '原文精讲' };
  }
  if (q.hint || (!q.name && !need)) return;
  if (q.step) return missing('对应的第' + q.step + '步');
  if (q.counter) return missing('能证实这一点的反例');
  const target = await focus(input, q, passages, need, similarity, activity, scope);
  if (!target)
    return missing(
      need?.label ?? (q.mode === 'compare' ? '可同时说明两者的依据' : '能直接回答这个问题的原句'),
    );
  if (need?.namedOrder && target.used.length > 1)
    return contrast(target.used, '有几处直接比较了这两项，请先核对各自的条件。');
  if (timingRequest) {
    const { used, gap } = timing(target.main, passages, input.question);
    if (!gap) return supported(used);
    const answer = [
      ...used.map((p) => line(p.body)),
      missing('同时说明开口时机和具体说法的原句').answer,
    ].join('\n\n');
    return supported(used, answer, true);
  }
  if (target.used.length === 1) {
    const related = limits(target.main);
    if (related) return related;
    const check = parallel(target.main);
    if (check) return check;
  }
  const choice = decide(input.question, target.main, passages);
  if (choice) {
    const answer = [choice.answer];
    if (q.depth !== '简短' && choice.used.length > 1)
      answer.push(...choice.used.slice(0, -1).map((p) => line(p.body)));
    if (q.depth === '详细') answer.push('自测：如果两者刚好相等，这段原文还给出了结论吗？');
    return { mode: '原句答疑', answer: answer.join('\n\n'), refs: citations(choice.used) };
  }
  if (q.mode === 'steps') {
    const process = rows.find((r) => r.relation.kind === 'steps' && r.passages.includes(target.main));
    if (process) {
      const primary = render({ main: process }, q);
      if (primary) return { ...primary, mode: '原文精讲' };
    }
  }
  return { mode: '原句答疑', answer: format(target, q), refs: citations(target.used) };
}

export async function reply(input: GuideInput, similarity?: Similarity): Promise<Reply | undefined> {
  const checking = !input.material && (input.checkNote || noteRequest.test(input.question));
  const computed = !checking && ringReply(input);
  if (computed) return computed;
  const paired = await crossRead(input, similarity);
  if (paired) return paired;
  if (checking && !ask(input).hint) return missing('足以核对这条笔记的课件或已校对的转写');
  const tasks = activities(input.question);
  const parts = questions(input.question, tasks);
  if (input.material || ask(input).hint || (!parts && !input.previous)) return single(input, similarity);
  const results: Reply[] = [];
  for (const [i, question] of (parts ?? [input.question]).entries()) {
    const first = results.at(-1);
    const previous = !first
      ? input.previous
      : first.refs.length === 1 && /^(?:原文精讲|原句答疑)$/.test(first.mode)
        ? first.refs[0]
        : undefined;
    const context = { ...input, question, previous };
    const more = dependent(context);
    if (more) {
      if (more.covered && first) continue;
      const used = more.covered ?? (more.extra ? [more.extra] : []);
      results.push(
        used.length
          ? {
              mode: '原句答疑',
              refs: citations(used),
              answer: format({ main: used[0], used, compare: false }, ask(context)),
            }
          : missing(more.label),
      );
      continue;
    }
    const r = await single(context, similarity, tasks?.[i].label);
    if (!parts) return r;
    results.push(r ?? missing('能直接回答这个问题的原句'));
  }
  if (results.every((r) => r.answer === results[0].answer)) return results[0];
  const refs = results
    .flatMap((r) => r.refs)
    .filter(
      (r, i, all) =>
        i ===
        all.findIndex(
          (s) =>
            s.kind === r.kind &&
            s.page === r.page &&
            s.time === r.time &&
            s.note === r.note &&
            s.quote === r.quote,
        ),
    );
  return {
    mode: results.some((r) => r.mode === '资料不足')
      ? '资料不足'
      : results.some((r) => r.mode === '出处对照')
        ? '出处对照'
        : '原句答疑',
    refs,
    answer: results
      .map(
        (r, i) =>
          (tasks ? '**' + tasks[i].label + '**\n\n' : '**' + ['第一问', '第二问', '第三问'][i] + '**\n') +
          r.answer,
      )
      .join('\n\n'),
  };
}
