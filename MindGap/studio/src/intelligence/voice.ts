import type { Lesson, Prefs } from '../core/model.ts';
import { personalized, type Focus } from './boundary.ts';
import { asksForHint, voice } from './instructions.ts';
export { asksForHint, subject, voice } from './instructions.ts';

export type OneTurn = Pick<Prefs, 'level' | 'style' | 'depth'>;
export function turnVoice(
  prefs: Prefs,
  l: Lesson,
  page: number,
  question: string,
  hint?: boolean,
  once?: OneTurn,
  focus?: Focus,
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
  const adapted = personalized(prefs, l, page, question, focus);
  // A current request for help outweighs an earlier streak, without turning
  // a draft into a permanent negative assessment.
  if (
    prefs.adaptive &&
    /(?:^|[，。！？,!?])\s*我(?:还是|还|一直|完全)?(?:没[听看]?懂|没[弄搞]?明白|不理解|不太懂|不会做)/.test(
      question,
    )
  ) {
    adapted.profile.level = '入门';
    adapted.profile.depth = '详细';
    adapted.why = '这一步还不清楚，先补上中间过程';
  }
  return voice(adapted, question, hint);
}
