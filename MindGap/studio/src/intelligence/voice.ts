import type { Lesson, Prefs } from '../core/model.ts';
import { personalized } from '../core/practice.ts';

// The hint switch and a request to withhold the result both beat a
// contradictory "give the answer" on the same turn.
const withhold =
  /(?:不(?:要|用|必|想|需要)?|别)(?:直接|马上|立刻|急着)?(?:给出|说出|给|说|告诉|透露|揭晓|公布|展示|写出|看|知道|把|显示|输出|提供|讲|直说)?(?:我)?(?:(?:这道?题|本题)的?)?(?:直接|最终|完整|正确|标准|具体)?的?(?:答案|结论|结果|解答)/;
const requestHint =
  /(?<!不要|别|不|只|仅)(?:(?:[只仅](?:给|要|提供|讲|说|想要)?|[给求来]|需要|想要)我?(?:一?[点个些])?(?:小?提示|思路|线索)|提示(?:一下|即可|就行|就好|模式|我)|引导我|启发)/;
const standaloneHint = /(?:^|[，。？！：,!?])请?提示(?:[，。？！：,!?]|$)/;
const direct =
  /直接(?:给(?:出)?|告诉)(?:我)?(?:最终)?(?:答案|结论|结果)|只(?:要|给|说)(?:我)?(?:答案|结论|结果)/;
export function asksForHint(question: string, onlyHint = false) {
  const q = question.replace(/\s/g, '');
  return onlyHint || withhold.test(q) || requestHint.test(q) || standaloneHint.test(q);
}

// Separate instructions about presentation from the subject of a question.
// Avoid losing terms like 类比推理 or 模型推导 just because they contain a style.
const opening =
  /^(?:请你?|能不能|麻烦你?|帮我|给我)?(?:(?:不要|不用|别|无需|不需要)(?:再)?(?:使?用)?(?:类比|打个?比方|比喻)|(?:用|换成)(?:一个?)?(?:生活中的?)?(?:类比|比喻|例子|案例|公式)(?!推理|法|的定义)|打个?比方|按步骤|一步一步|详细推导|用一句话)(?:的方式|来)?(?:讲解|说明|解释|说说|讲讲|讲|说|推导)?(?:一遍|一下)?[，,。：:\s]*/;
export function subject(question: string) {
  let s = question.trim();
  for (let n = 0; n < 3; n++) {
    const next = s.replace(opening, '');
    if (!next || next === s) break;
    s = next;
  }
  const tail = s.match(/[，,。？?]\s*([^，,。？！!?]+)[。？！!?]?$/);
  if (tail?.index && !tail[1].replace(opening, '').trim()) s = s.slice(0, tail.index);
  return s;
}
export function voice(adapted: { profile: Prefs; why: string }, question: string, onlyHint = false) {
  const q = question.replace(/\s/g, '');
  const protectedHint = asksForHint(q, onlyHint);
  const profile = { ...adapted.profile };
  let style: Prefs['style'] | undefined;
  if (protectedHint) style = '启发';
  else if (
    /(?:不要|不用|别|无需|不需要)(?:再)?(?:使?用)?(?:类比|打个?比方|比喻)|按步骤|逐步推|列式|帮我推导|详细推导|如何推导|从定义|给出过程|用公式|写出推导|一步一步/.test(
      q,
    )
  )
    style = '推导';
  else if (/案例|举(一|个|一[个道]|[个道]反)?(反例|例子|例)|再举|换个例子|具体例子|生活中的?例子/.test(q))
    style = '案例';
  else if (/生活中|打个?比方|类比讲|比喻|用类比(?!推理)/.test(q)) style = '类比';
  let depth: Prefs['depth'] | undefined;
  if (/简短|简明|简洁|一句话/.test(q) || (!protectedHint && direct.test(q))) depth = '简短';
  else if (/详细|不要跳|不跳步|逐步|每一步|给出过程|展开讲|完整推导/.test(q)) depth = '详细';
  if (style) profile.style = style;
  if (depth) profile.depth = depth;
  if (!protectedHint && profile.style === '启发' && (direct.test(q) || /告诉我答案|不要提示/.test(q)))
    profile.style = '推导';
  const hint = profile.style === '启发';
  const changed = profile.style !== adapted.profile.style || profile.depth !== adapted.profile.depth;
  return { profile, hint, why: changed ? '按这次提问调整，不改变默认画像' : adapted.why };
}

export type OneTurn = Pick<Prefs, 'level' | 'style' | 'depth'>;
export function turnVoice(
  prefs: Prefs,
  l: Lesson,
  page: number,
  question: string,
  hint?: boolean,
  once?: OneTurn,
) {
  if (once) {
    const locked = asksForHint(question, hint);
    const style = locked ? '启发' : once.style;
    return {
      profile: { ...prefs, level: once.level, style, depth: once.depth },
      hint: style === '启发',
      why: locked ? '仅本次 · 按要求只给提示' : '仅本次 · 回答后恢复学习画像',
    };
  }
  const adapted = personalized(prefs, l, page);
  // Feedback can change depth, but should not override a preference for hints.
  if (prefs.style === '启发') adapted.profile.style = '启发';
  return voice(adapted, question, hint);
}
