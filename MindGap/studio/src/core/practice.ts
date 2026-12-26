import type { Lesson, Card, Attempt, Prefs, Activity, Note } from './model.ts';
import { uid } from './model.ts';
import { reviewTime, shift, today, excerpt } from './time.ts';
import { freshVariant } from '../questions/index.ts';

// Each variant tests the same condition under different surface wording.
// Explanations and worked examples are not part of the prompt.
type Exercise = [string, string[], number, string, string];
const bank: Record<string, Exercise[]> = {
  count: [
    [
      '读者续借同一本书，每次续借都增加一行。按读者分组后，用哪个表达式统计借过的不同书目数？',
      ['COUNT(*)', 'COUNT(book_id)', 'COUNT(DISTINCT book_id)'],
      2,
      '书目号相同，应该只算一次。COUNT(book_id) 只去掉空值，不会合并重复值。',
      '想清楚要数的是借阅行为，还是不同的书。',
    ],
    [
      '访客日志中 user_id 依次为 A、A、B、NULL。COUNT(user_id) 和 COUNT(DISTINCT user_id) 分别是多少？',
      ['3 和 2', '4 和 3', '4 和 2'],
      0,
      '两者都跳过 NULL，只有后者把两次出现的 A 合并。',
      '先处理空值，再考虑重复。',
    ],
    [
      '一次购物订单可分多包发货。每行代表一个包裹，订单号非空。怎样统计实际订单数？',
      ['COUNT(parcel_id)', 'COUNT(DISTINCT order_id)', 'COUNT(order_id)'],
      1,
      '同一个订单号可以出现在多个包裹上，按订单号去重才能得到订单数。',
      '一行数据的粒度和要统计的粒度相同吗？',
    ],
    [
      '两条记录的课程号都是 DB01，新增一条课程号为空的记录。哪一个统计值会增加？',
      ['COUNT(*)', 'COUNT(course_id)', 'COUNT(DISTINCT course_id)'],
      0,
      '空的课程号仍然占一行，但不参与按列计数。',
      '判断每个表达式是否依赖这一列有值。',
    ],
  ],
  join: [
    [
      '顾客表左连接订单表。小林没有下单，他这一组的 COUNT(*) 和 COUNT(order_id) 是多少？',
      ['0 和 0', '1 和 0', '1 和 1'],
      1,
      '左连接保留顾客行，没有订单，订单号为 NULL。',
      '找出没有订单时仍然存在的那条记录。',
    ],
    [
      '要列出所有班级和人数，包括暂时没有学生的班级。应该怎样统计？',
      ['班级左连接学生，数非空学生编号', '学生内连接班级，数班级编号', '班级左连接学生，使用 COUNT(*)'],
      0,
      '先保留所有班级，再只数匹配的非空学生编号。',
      '考虑空班级的连接结果。',
    ],
    [
      '作者 A 有两本书，作者 B 没有书。作者左连接图书，未分组。COUNT(*) 是多少？',
      ['1', '2', '3'],
      2,
      'A 贡献两行，B 仍留下一行，合计三行。',
      '先分别写出两个作者的行数。',
    ],
  ],
  slope: [
    [
      '抛物线 y = x² 在 x = 3 处的切线斜率是多少？',
      ['3', '6', '9'],
      1,
      '导数是 2x，代入 3 得到 6。函数值 9 是高度，不是斜率。',
      '导数公式与曲线的函数值不是同一个量。',
    ],
    [
      '对 f(x)=x²，从 x=1 到 1+h 的割线斜率是 2+h。当 h 趋近 0 时，切线斜率是什么？',
      ['2', '1', '0'],
      0,
      '取差商的极限，2+h 趋于 2。',
      '不能在分母里直接代入 0，先看化简后的差商。',
    ],
    [
      '切线经过点 (2,4)，斜率是 4。哪一条是它的方程？',
      ['y = 4x', 'y = 2x', 'y = 4x − 4'],
      2,
      '点斜式为 y−4=4(x−2)，整理得到 y=4x−4。',
      '斜率正确还不够，要经过切点。',
    ],
  ],
  mid: [
    [
      '升序数组采用闭区间 [left,right]。已知 a[mid] 小于目标，如何更新？',
      ['left = mid', 'right = mid − 1', 'left = mid + 1'],
      2,
      '中点及其左侧都不可能是目标，需要一并排除。',
      '更新时还应该保留中点吗？',
    ],
    [
      '闭区间 [4,4] 在二分查找中表示什么？',
      ['已经为空', '还有一个元素', '有两个元素'],
      1,
      '左右端点都包含在内，还剩下标为 4 的元素。',
      '闭区间的长度如何计算？',
    ],
    [
      '若查找区间是升序闭区间，a[mid] 大于目标。哪个更新既不漏解又能严格缩小范围？',
      ['right = mid − 1', 'right = mid', 'left = mid + 1'],
      0,
      '中间元素太大，排除中点及其右侧。',
      '写出仍可能等于目标的最右下标。',
    ],
  ],
};
export type Challenge = {
  question: string;
  options?: string[];
  key?: number;
  explanation: string;
  hint: string;
  label: string;
};
// A legacy topic string alone doesn't mean we have a graded question.
export function isObjective(c: Card) {
  if (c.figure) return false;
  if (c.derived) return !!c.derived.options;
  return !!c.topic && Object.hasOwn(bank, c.topic);
}
export function challenge(l: Lesson, c: Card): Challenge {
  if (c.figure)
    return {
      question: c.question,
      explanation: c.answer,
      hint: '先留意选区周围的文字和图形，再推一推原图在这里说明了什么。',
      label: '原页挖空',
    };
  if (c.derived) {
    const variant = freshVariant(
      c,
      l.attempts.filter((a) => a.card === c.id),
    );
    if (variant) return variant;
    const { options, key, hint, kind } = c.derived;
    return { question: c.question, options, key, explanation: c.answer, hint, label: kind };
  }
  const set = c.topic && Object.hasOwn(bank, c.topic) ? bank[c.topic] : null;
  if (set) {
    const [question, options, key, explanation, hint] =
      set[l.attempts.filter((a) => a.card === c.id).length % set.length];
    return { question, options, key, explanation, hint, label: '变式练习' };
  }
  return {
    question: c.question,
    explanation: c.answer,
    hint: '先说出适用的前提，再构造一个自己的例子。试着想一想，去掉哪个条件会使结论失效？',
    label: '闭卷回忆',
  };
}
const intervals = [0, 1, 3, 7, 14, 30, 60];
export const pendingCards = (l: Lesson) => l.cards.filter((c) => !c.archived);
export const allCards = (ls: Lesson[]) =>
  ls.flatMap((l) => pendingCards(l).map((c) => ({ c, l }))).sort((a, b) => a.c.due.localeCompare(b.c.due));
export type ReviewDeck = '我的卡' | '示例卡';
export const deckOf = (c: Card): ReviewDeck => (c.sample ? '示例卡' : '我的卡');
// Switching depends on what the student has added, not on what is due.
// Completing or archiving the last personal card must not revive the demo.
export function defaultDeck(ls: Lesson[]): ReviewDeck {
  return ls.length && ls.every((l) => l.sample && l.cards.every((c) => c.sample)) ? '示例卡' : '我的卡';
}
export const sampleCardIds = (ls: Lesson[]) =>
  new Set(ls.flatMap((l) => l.cards.filter((c) => c.sample).map((c) => c.id)));
export const dueCards = (ls: Lesson[], date = today(), deck = defaultDeck(ls)) =>
  allCards(ls).filter(({ c }) => c.due <= date && deckOf(c) === deck);
export function pageCard(l: Lesson, page: number) {
  const cards = l.cards.filter((c) => c.page === page && !c.archived);
  return cards.find((c) => !c.sample) ?? cards[0];
}
export function fromSource(page: number, time: number, title: string, answer: string, note?: Note): Card {
  return {
    id: uid(),
    page,
    time,
    question: excerpt(title, 450),
    answer,
    created: today(),
    step: 0,
    due: today(),
    archived: false,
    note: note?.id,
  };
}
export function assess(
  c: Card,
  exercise: Challenge,
  answer: string,
  correct: boolean,
  hint: boolean,
  day = today(),
) {
  const self = !exercise.options;
  hint = hint || !!c.support;
  const passed = correct && !hint;
  // A successful extra round is still an attempt (and can complete an
  // existing calendar task), not another elapsed spacing interval.
  const early = passed && day < c.due;
  const step = early ? c.step : passed ? Math.min(intervals.length - 1, c.step + 1) : 0;
  const due = early ? c.due : shift(day, correct ? intervals[step] || 1 : 0);
  const attempt: Attempt = {
    id: uid(),
    card: c.id,
    page: c.page,
    day,
    correct,
    hint,
    self,
    question: exercise.question,
    prompt: answer.trim().slice(0, 1900),
    answer: exercise.explanation,
    error: correct ? '' : excerpt(exercise.explanation, 320),
    answerAt: Date.now(),
    correctChoice: exercise.options?.[exercise.key ?? -1],
    support: c.support ?? (hint ? 'hint' : undefined),
  };
  return { step, due, attempt, passed, early };
}
export function nextEvent(l: Lesson, c: Card, events: Activity[], day: string): Activity {
  return {
    id: uid(),
    title: (c.sample ? '示例卡复测 · ' : '复测 · ') + excerpt(c.question, 50),
    lesson: l.id,
    course: l.course,
    kind: '复习',
    ...reviewTime(events, day),
    detail: isObjective(c) ? '先独立作答，再看解析。' : '先闭卷回忆，再核对卡背和课堂资料，自己评价。',
    location: '',
    page: c.page,
    card: c.id,
  };
}
export function evidence(l: Lesson, card: Card) {
  const history = l.attempts.filter((a) => a.card === card.id);
  const last = history.at(-1);
  if (!last) return '尚未自测';
  if (!last.correct) return '仍需回看';
  if (last.hint) return last.support === 'solution' ? '对照答案完成' : '借助提示完成';
  if (last.self) return '已自评';
  return proofLabel(history, last);
}
export const independent = (a: Attempt) => a.correct && !a.hint && !a.self;
export function proofLabel(log: Attempt[], attempt: Attempt) {
  if (!attempt.correct) return '需要再练';
  if (attempt.hint) return attempt.support === 'solution' ? '对照答案完成' : '借助提示完成';
  if (attempt.self) return '自评通过';
  const prior = log.filter((a) => a.card === attempt.card && !a.self && a.answerAt < attempt.answerAt);
  if (!prior.length) return '已独立答对';
  if (prior.some((a) => a.question.trim() === attempt.question.trim())) return '原题独立答对';
  return prior.some((a) => a.day < attempt.day) ? '跨日变式答对' : '变式独立答对';
}
export function nextVariant(l: Lesson, c: Card, current: Challenge) {
  const next = challenge(l, c);
  return (
    !!next.options &&
    next.question !== current.question &&
    !l.attempts.some((a) => a.card === c.id && a.question === next.question)
  );
}
// Adapt to evidence for this page, not to a student's single global score.
export function personalized(prefs: Prefs, l: Lesson, page: number) {
  const attempts = l.attempts.filter((x) => x.page === page);
  const last = attempts.at(-1);
  // A student can revisit an older answer after today's practice. Neither
  // its creation date nor its position in a merged thread dates that feedback.
  let response: Lesson['history'][number] | undefined;
  let latest = -Infinity;
  for (const turn of l.history) {
    if (turn.page !== page || !turn.help) continue;
    const time = turn.feedbackAt ?? Date.parse(turn.createdAt);
    const at = Number.isFinite(time) ? time : -Infinity;
    if (at >= latest) {
      response = turn;
      latest = at;
    }
  }
  const need = Boolean(last && (!last.correct || last.hint));
  const explicit = response?.help === '没看懂' && (!last || latest > last.answerAt);
  const profile = { ...prefs };
  let why = '按你的学习画像讲解';
  if (prefs.adaptive && (need || explicit)) {
    profile.level = '入门';
    profile.depth = '详细';
    why = explicit
      ? '你反馈上次没看懂，换一种方式拆解'
      : last?.support === 'solution'
        ? '上次对照过答案，这次拆开讲'
        : last?.hint && last.correct
          ? '上次借助了提示，补全中间步骤'
          : '这页上次有遗漏，先从基础开始';
    if (explicit) profile.style = prefs.style === '类比' ? '案例' : '类比';
  } else if (
    prefs.adaptive &&
    attempts.length >= 2 &&
    attempts.slice(-2).every((x) => x.correct && !x.hint && !x.self)
  ) {
    profile.level = '熟练';
    profile.depth = '简短';
    why = '这页连续两次独立答对，先讲关键条件';
  }
  return { profile, why };
}
