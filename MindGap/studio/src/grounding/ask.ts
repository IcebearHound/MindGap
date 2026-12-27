import type { Lesson, Prefs, Source } from '../core/model.ts';
import { queryOf } from '../intelligence/search/rank.ts';
import { asksForHint, subject, voice } from '../intelligence/instructions.ts';

export type GuideInput = {
  lesson: Lesson;
  page: number;
  question: string;
  profile: Prefs;
  refs: Source[];
  hint: boolean;
  // The chat has already applied feedback, the one-turn controls and hint policy.
  resolved?: boolean;
  context?: string;
  previous?: Source;
  // Addresses only. A new answer must recover the text from the current lesson.
  previousRefs?: Source[];
  note?: string;
  checkNote?: boolean;
  material?: string;
};
export type Guide = { answer: string; refs: Source[] };
export type Request = ReturnType<typeof ask>;
export const key = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\*\*|[\s\x60$“”「」]/gu, '');
export function contains(text: string, term: string) {
  if (!term) return false;
  const letter = /[a-z0-9_]/i;
  for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + 1)) {
    if (letter.test(term[0]) && letter.test(text[at - 1] ?? '')) continue;
    if (letter.test(term.at(-1)!) && letter.test(text[at + term.length] ?? '')) continue;
    return true;
  }
  return false;
}

function purpose(q: string) {
  if (
    /区别|差别|区分|辨析|比较|对比|异同|有(?:什么|哪些|何)不同|哪里不同|(?:哪里|有什么|有何|怎么|哪儿|哪些地方|有啥)不一样|(?:和|与|跟|、).+不一样[？?。]?$|(?:和|与|跟|、).+(?:一样吗|相同吗|有何差异|分别)|\bvs\.?/i.test(
      q,
    )
  )
    return 'compare';
  if (/为什么|为何|原因|导致|因果|怎么会|怎么回事|怎么就/.test(q)) return 'cause';
  if (/步骤|先后|顺序|流程|第.{1,3}步|怎么做|如何进行|怎么操作|先做|然后呢/.test(q)) return 'steps';
  if (/条件|前提|什么情况|什么时候|何时|满足什么|能否|是否|反过来|倒推|一定|只要|只有|反例|适用|边界/.test(q))
    return 'rule';
  if (/举.{0,3}例|例子|案例|举例/.test(q)) return 'example';
  if (/是什么|什么是|什么叫|什么意思|含义|定义|概念|指什么|怎么理解|如何理解/.test(q)) return 'define';
  return 'overview';
}

// Peel off discourse and question words, not the subject being asked about.
// A nonempty but unrecognised topic is NOT a request for the current page.
const lead =
  /^(?:你好|请问|麻烦你?|请你?|帮我|想问|我想知道|告诉我|那[么]?|能不能|能否|能给我|可不可以|可以|再|继续|给我|用生活中的|用一个|用具体的|结合|依据|根据|上面|前面|刚才|这里的?|这个|这(?:一)?页(?:课件)?的?|本页的?|这条(?:课堂)?笔记|我的笔记(?:里|中)?的?|课件(?:里|中)?的?|老师(?:讲的|说的|提到的)|讲解|解释|讲讲|讲一讲|说说|说明|介绍|详细|简单|具体|重新|一下|一遍|换个说法|换一种方式|一个|什么是|什么叫(?:做)?|为何|为什么|怎么理解|如何理解|怎样理解|怎么|如何|比较|区分|对比|辨析|关于|什么时候|什么情况下?|何时|[，,:：\s])/;
const tail =
  /(?:的|有|吗|呢|啊|吧|呀|是否|怎么理解|如何理解|是什么意思|什么意思|是什么|是指什么|指什么|是为什么|为什么|为何|说的什么|讲的什么|讲了什么|有哪些|什么|哪[些里]|怎么做|怎么操作|怎么办|怎么回事|的?过程|有何|有啥|方法|含义|定义|概念|区别|区分|差别|不同|不一样|异同|原因|前提|关键|适用|成立|条件|结论|要点|重点|步骤|流程|顺序|先后|举(?:一|一?个)?[反]?例(?:子)?|再来个例子|举例说明|例子|案例|简短|详细|说明|讲解|一下|一遍|讲|说|是?怎么|如何|需要满足|需要|反例|[,，：:\s])$/;
export function topic(s: string, title: string) {
  if (s === '请按步骤推导这页，说明每一步的条件。') return '';
  const raw = subject(s);
  if (!raw || raw === '请讲解这页：' + title) return '';
  let value = raw
    .replace(/^(?:只给(?:我)?(?:一点)?提示|不要(?:直接)?(?:给出|说出|告诉我)?答案)[，,。：:\s]*/, '')
    .replace(/[，,](?:再?举|请|用.{1,12}讲|只给提示|不要).{0,35}$/, '')
    .replace(/的操作(?=步骤|流程|顺序)/, '的')
    .replace(/(?:是否)?(?:相同|一样)吗[?？。]?$/, '')
    .replace(/[“”「」‘’？?。！!]/g, '')
    .replace(/第[一二三四五六七八九1-9]步/, '');
  for (let i = 0; i < 12; i++) {
    const core = value.replace(lead, '');
    if (/(?:充分|必要|充要|边界|初始|终止|先决|约束)条件$/.test(core)) return core;
    const next = core.replace(/(?:是多少|为多少)$/, '').replace(tail, '');
    if (next === value) break;
    value = next;
  }
  const rest = value.replace(
    /再|继续|换个|换一个|说得|讲得|给个?|能不能|详细|具体|简单|帮我|请|只给|一点|这(?:一)?页|我|那|还|没|看|听|懂|不明白|反过来|呢|吗|可以|行|提示|推导|讲解|讲讲|讲|一遍|说说|说明|例子|案例|反例|举例|一下|然后|如何|推理|条件|有什么|为什么|怎样|怎么|哪一步|先做什么|这两个|两者|二者|主要|知识点|暂时不要给出答案|[，。？！!?\s]/g,
    '',
  );
  return rest && rest !== '操作' ? value.trim() : '';
}

export function askedSource(q: string): Source['kind'] | undefined {
  if (/笔记(?:里|中|上|怎么|是怎么)/.test(q)) return '笔记';
  if (/转写|(?:老师|教授|讲师|课上|录音|课堂)(?:的|在课上|当时的)?原话|老师(?:怎么|是怎么|说过)/.test(q))
    return '转写';
  if (/(?:课件|幻灯片|ppt)(?:里|中|上|原文|怎么|是怎么)/i.test(q)) return '课件';
}

export function ask(input: GuideInput) {
  const { question, context = '', material = '', profile, hint } = input;
  const title = input.lesson.slides[input.page].title;
  const q = question.trim().slice(0, 1800);
  const selected = material.trim().slice(0, 600);
  const literal =
    selected &&
    (q === selected || /^这里的“.+”怎么理解|^解释这条课堂笔记|^依据这一页，核对|^回忆「/.test(q)) &&
    !/[？?]/.test(selected);
  const direct =
    /^(?:请问)?(?:什么是|什么叫(?:作|做)?)\s*[“「]?([^，,？?。！!」”]{1,32})[」”]?[？?。]?$/.exec(subject(q));
  const focus = literal ? selected : direct?.[1]?.trim() || topic(q, title);
  const previous =
    !focus && !selected && context && !/这(?:一)?页|本页/.test(q) ? topic(context.slice(0, 500), title) : '';
  const name = (focus || (selected && !/[？?]/.test(selected) ? selected : '') || previous).slice(0, 360);
  const namedTerm =
    name &&
    /^(?:请问)?(?:什么是|什么叫|.+?(?:是什么|是什么意思)[？?。]?$)/.test(q) &&
    /(?:充分|必要|充要|边界|初始|终止|先决|约束)条件$/.test(name);
  const intent = namedTerm || direct ? 'define' : purpose(q);
  const mode = intent === 'overview' && previous ? purpose(context) : intent;
  const comparing = mode === 'compare' || (!name && mode === 'overview');
  const parts = comparing
    ? (name || title.slice(0, 88))
        .split(/\s*(?:和|与|跟|、|相比|\bvs\.?)\s*/i)
        .map((s) => s.trim().replace(/(?:之间|二者|两者|的区别)$/, ''))
        .filter(Boolean)
    : [];
  const linked = /^(.{1,18}?)(?:与|和|跟)(.{1,18}?)(?:之间)?(?:有什么|有何|的)?关系$/.exec(name);
  const pair = parts.length === 2 && parts.every((s) => s.length <= 32) ? parts : undefined;
  const style = input.resolved ? profile.style : voice({ profile, why: '' }, q, hint).profile.style;
  const wanted = askedSource(q);
  return {
    name,
    mode,
    pair,
    linked: linked?.slice(1).map(key),
    selected: literal || !focus ? selected : '',
    style,
    wanted,
    numeric: /(?:是|为)多少[？?。]?$/.test(q),
    hint: asksForHint(q, hint || profile.style === '启发'),
    counter: /反例/.test(q),
    step: /第([一二三四五六七八九1-9])步/.exec(q)?.[1],
    example: /举.{0,3}例|例子|举例|案例/.test(q),
    lookup: queryOf(name),
    depth: profile.depth,
    level: profile.level,
  };
}
