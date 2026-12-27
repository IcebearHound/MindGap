import { styles, type Lesson, type Prefs, type Turn } from '../core/model.ts';
import { turnVoice } from './voice.ts';
import { parseExample } from './checked.ts';

export type Reteach = Pick<Prefs, 'style' | 'depth'>;

export const isReteach = (t: Turn) => t.mode.includes(' · 同题重讲 · ');
export const wasHint = (t: Turn) => t.mode.startsWith('条件提示') || t.mode.split(' · ').includes('启发');

// Read back the actual turn, not the current defaults: the learner may have
// asked for an analogy just once, or set the hint switch without typing it.
export function reteachPlan(l: Lesson, t: Turn, prefs: Prefs, choice?: Reteach) {
  const { profile, hint } = turnVoice(prefs, l, t.page, t.question, wasHint(t), undefined, t);
  const previous = t.mode.split(' · ').at(-2) ?? prefs.style;
  const available = styles.filter((s) => s !== '启发' && !(s === '类比' && /不要类比/.test(t.question)));
  const suggested = previous === '类比' ? '推导' : available.find((s) => s !== previous)!;
  // Recheck protection on submit, even if a stale preview requests a full answer.
  profile.style =
    hint || choice?.style === '启发' ? '启发' : (available.find((s) => s === choice?.style) ?? suggested);
  if (choice) profile.depth = choice.depth;
  else if (hint && isReteach(t) && t.mode.endsWith(' · 详细')) profile.depth = '简短';
  else if (profile.depth === '简短' && t.mode.endsWith(' · 简短')) profile.depth = '标准';
  if (profile.style === '启发') profile.model = '';
  return { profile, available, hint: profile.style === '启发' };
}

export function retryMaterial(l: Lesson, t: Turn) {
  const note = l.notes.find((n) => n.id === t.note);
  if (
    note &&
    ((note.type !== 'question' && t.question === note.text) ||
      t.question === '解释这条课堂笔记：' + note.text)
  )
    return (note.ocr || note.text).slice(0, 600);
  return /^这里的“([^”]+)”怎么理解？$/.exec(t.question)?.[1];
}

function hintSteps(t: Turn, depth: Prefs['depth']) {
  const task = parseExample(t.question);
  if (!task && !t.refs.length) return t.answer;
  if (depth === '简短') return t.answer.split('\n\n')[0];
  if (depth !== '详细') return t.answer;
  const exercise =
    task?.kind === 'count'
      ? '画一张表，每行留两个空格：“有没有值”和“这个值第一次出现吗”。先打勾，不急着计数。'
      : task?.kind === 'slope'
        ? '画一条割线，标出横向、纵向两段变化量。哪一段要放在分母？'
        : /区别|比较|区分|对比|差别|异同/.test(t.question)
          ? '把要比较的两项写成两列。遮住相同的词，只读剩下的部分，还能把名称和说明配对吗？'
          : '把你已经确定的条件写在左边，把还缺的那一步留空。哪一句原文能帮你填上它？';
  return t.answer + '\n\n**动手试试**\n' + exercise;
}

// Give two directly stated ratios a different representation. Do not infer
// arithmetic from arbitrary “A 是 B” sentences or invent numerical examples.
function ratioLesson(quotes: string[], profile: Prefs) {
  const ratio =
    /^(\p{Script=Han}{1,10}?)(?:是指|是|指|为|定义为)(\p{Script=Han}{1,12}?)(?:与|和)(\p{Script=Han}{1,10})(?:的比值|之比)[。.]?$/u;
  const [a, b] = quotes.map((s) => ratio.exec(s));
  if (!a || !b || a[3] !== b[3] || a[2] === b[2] || a[1] === b[1]) return;
  const [, left, x, denominator] = a;
  const [, right, y] = b;
  const formulas = [a, b]
    .map(([, name, n, d]) => '\\text{' + name + '}&=\\frac{\\text{' + n + '}}{\\text{' + d + '}}')
    .join('\\\\[4pt]');
  const lead =
    profile.style === '案例'
      ? '假设题目只给了「' + y + '」和「' + denominator + '」，能直接代入哪个式子？'
      : profile.style === '类比'
        ? '把两个式子看成同一张填空卡。下面固定写着「' +
          denominator +
          '」，上面填入不同的量，卡片的名称也会变。'
        : '**先对照原句，写成两个分式**';
  const step =
    profile.style === '案例'
      ? '可以直接算「' + right + '」。要算「' + left + '」，还得知道「' + x + '」。'
      : '先遮住相同的分母「' +
        denominator +
        '」。现在看分子：「' +
        x +
        '」对应「' +
        left +
        '」，「' +
        y +
        '」对应「' +
        right +
        '」。';
  const quiz =
    profile.depth === '详细'
      ? '\n\n**自测**\n如果只知道「' + x + '」和「' + denominator + '」，哪条式子还缺一个量？'
      : '';
  return lead + '\n$$\\begin{aligned}' + formulas + '\\end{aligned}$$\n' + step + quiz;
}

function outline(t: Turn, profile: Prefs) {
  if (profile.style === '启发') return hintSteps(t, profile.depth);
  if (!t.mode.startsWith('原文精讲') || profile.depth === '简短') return t.answer;
  const quotes = t.refs.map((r) => r.quote.trim());
  if (
    quotes.length !== 2 ||
    !/区别|比较|区分|对比|差别|异同/.test(t.question) ||
    !quotes.every((s) => s && s.length <= 90 && !t.answer.includes(s))
  )
    return t.answer;
  if (t.answer.startsWith('两者都除以')) {
    const ratio = ratioLesson(quotes, profile);
    if (ratio) return ratio;
  }
  if (profile.style !== '推导') return t.answer;
  return (
    '**先对照原句**\n' + quotes.map((s, i) => i + 1 + '. ' + s).join('\n') + '\n\n**再看区别**\n' + t.answer
  );
}

export function finishReteach(l: Lesson, parent: Turn, turn: Turn, profile: Prefs): Turn {
  const answer = outline(turn, profile);
  const compact = (s: string) => s.replace(/\s+/g, '');
  const text = compact(answer);
  if (
    !text ||
    l.history.some(
      (h) =>
        (h.id === parent.id || (h.parentId === parent.id && h.question === parent.question)) &&
        compact(h.answer) === text,
    )
  )
    throw Error('没有得到不同的讲解，未新增分支。试试另一种讲法或详略，也可以直接追问卡住的地方。');
  const engine = turn.mode.split(' · ').slice(0, -2).join(' · ');
  return {
    ...turn,
    parentId: parent.id,
    page: parent.page,
    time: parent.time,
    note: parent.note,
    question: parent.question,
    mode: [engine, '同题重讲', profile.style, profile.depth].join(' · '),
    answer,
  };
}
