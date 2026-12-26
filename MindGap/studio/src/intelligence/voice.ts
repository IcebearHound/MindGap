import type { Prefs } from '../core/model.ts';

// The hint switch and a request to withhold the result both beat a
// contradictory "give the answer" on the same turn.
const withhold =
  /(?:不|别)(?:要|用|必)?(?:直接|马上|立刻|急着)?(?:给出|说出|给|说|告诉|透露|揭晓|公布|展示|写出)?(?:我)?(?:直接的?|最终的?|完整的?)?(?:答案|结论|结果|解答)/;
const requestHint =
  /(?<!不要|别|不|只)(?:(?:只(?:给|要|提供|讲|说|想要)?|给)(?:我)?(?:一点|一个|一些|个|些)?(?:提示|思路)|提示一下|提示即可|提示模式|引导我|启发)/;
const direct =
  /直接(?:给(?:出)?|告诉)(?:我)?(?:最终)?(?:答案|结论|结果)|只(?:要|给|说)(?:我)?(?:答案|结论|结果)/;
export function voice(adapted: { profile: Prefs; why: string }, question: string, onlyHint = false) {
  const q = question.replace(/\s/g, '');
  const protectedHint = onlyHint || withhold.test(q) || requestHint.test(q);
  const profile = { ...adapted.profile };
  let style: Prefs['style'] | undefined;
  if (protectedHint) style = '启发';
  else if (
    /不要类比|按步骤|逐步推|列式|帮我推导|详细推导|如何推导|从定义|给出过程|用公式|写出推导|一步一步/.test(q)
  )
    style = '推导';
  else if (/生活中|打比方|类比讲|比喻|用类比/.test(q)) style = '类比';
  else if (/案例|举(一|个|一[个道]|[个道]反)?(反例|例子|例)|再举|换个例子|具体例子/.test(q)) style = '案例';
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
