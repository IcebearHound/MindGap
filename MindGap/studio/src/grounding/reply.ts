import { citation } from '../intelligence/search/passages.ts';
import { ask, type Request, type GuideInput, type Guide } from './ask.ts';
import { variants, highlight } from './versions.ts';
import type { Passage } from './collect.ts';
import { interpret, render, citations, place } from './index.ts';
import { requirement } from './requirement.ts';
import { type Focus, focus, type Similarity } from './focus.ts';
import { questions } from './goals.ts';
import { decide } from './decision.ts';

type Reply = Guide & { mode: '原文精讲' | '原句答疑' | '出处对照' | '资料不足' };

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
  return {
    mode: '资料不足',
    refs: [],
    answer: '在这节课的可读材料里，没有找到' + label + '。请补充相关原文或老师的说明，再核对这道题。',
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

async function single(input: GuideInput, similarity?: Similarity): Promise<Reply | undefined> {
  const { q, passages, rows, plan } = interpret(input);
  const need = q.hint ? undefined : requirement(input.question, q);
  function parallel(main: Passage): Reply | undefined {
    const sources = variants(main, need ? passages.filter((p) => need.supports(p.body)) : passages, rows, q);
    if (!sources) return;
    const marked = highlight(sources.map((p) => p.body));
    const lines = sources.map((p, i) => '**' + place(p.ref) + '**\n' + line(marked[i]));
    const intro = (sources.length === 2 && plan?.check) || '几处记录不一致。请核对是否说的是同一件事。';
    return { mode: '出处对照', answer: [intro, ...lines].join('\n\n'), refs: citations(sources) };
  }
  if (plan && (!need || need.supports(plan.main.text) || plan.check)) {
    if (!plan.pair && (!plan.other || plan.check) && plan.main.passages.length === 1) {
      const check = parallel(plan.main.passages[0]);
      if (check) return check;
    }
    const primary = render(plan, q);
    if (primary) return { ...primary, mode: '原文精讲' };
  }
  if (q.hint || (!q.name && !need)) return;
  if (q.step) return missing('对应的第' + q.step + '步');
  if (q.counter) return missing('能证实这一点的反例');
  const target = await focus(input, q, passages, need?.supports, similarity);
  if (!target)
    return missing(
      need?.label ?? (q.mode === 'compare' ? '可同时说明两者的依据' : '能直接回答这个问题的原句'),
    );
  if (target.used.length === 1) {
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
  const parts = questions(input.question);
  if (!parts || input.material || ask(input).hint) return single(input, similarity);
  const results: Reply[] = [];
  for (const question of parts) {
    const r = await single({ ...input, question }, similarity);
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
    answer: results.map((r, i) => '**' + ['第一问', '第二问', '第三问'][i] + '**\n' + r.answer).join('\n\n'),
  };
}
