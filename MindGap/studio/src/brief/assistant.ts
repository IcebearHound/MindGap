import type { Lesson, Source, Workspace } from '../core/model.ts';
import { findEvidence, searchSession, semantic } from '../intelligence/retrieval.ts';
import { teach } from '../intelligence/coach.ts';
import { settleQuestion } from '../study/continue.ts';
import { data } from '../core/vault.ts';
import { timeline } from '../core/timeline.ts';
import { excerpt } from '../core/time.ts';
import { dataset, requestFor, type Daily, type Request, type Module } from './plan.ts';

export type Reply = {
  query: string;
  request: Request;
  answer?: { lesson: string; turn: string };
  warning?: string;
};
const sourceText = (owner: object, quote: string) => ('note' in owner ? '' : quote);

// Each intent can be expressed without the words used in navigation. Use the
// same local BGE model as classroom search; close calls stay with the tutor.
const examples: [Module, string][] = [
  ['agenda', '下一堂课什么时候开始，今天有什么安排'],
  ['agenda', '明天去哪里上课，几点去教室'],
  ['homework', '有什么任务要交，快到截止日期的作业清单'],
  ['homework', '还有什么没写完，哪些东西快到期了'],
  ['review', '今天要温习什么，打开复习卡片'],
  ['review', '看看我做错过的题，再练一次'],
  ['classes', '回到刚才听到的地方，最近看的课程和课堂笔记'],
  ['classes', '把我上课的录音和讲义找出来'],
  ['mastery', '哪些知识点我还不熟，哪里需要加强'],
  ['mastery', '这几天我学得怎么样，看一看做题表现和进步'],
  ['quiz', '给我一道练习题，考一下我'],
  ['quiz', '让我试试身手，来个小测验'],
];
async function inferPanel(text: string, signal: AbortSignal) {
  const scores = await semantic(
    text,
    examples.map((pair) => pair[1]),
    [signal],
  );
  const ranked = examples
    .map(([panel], i) => ({ panel, score: scores[i] }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const runner = ranked.find((x) => x.panel !== best.panel)!;
  if (best.score >= 0.57 && best.score - runner.score >= 0.055) return best.panel;
}
// The daily suggestion is proactive but local: retrieve a related passage,
// not the learner's question itself. Never submit a daily prompt to a provider.
export function threadFor(d: Daily) {
  const last = d.weak[0];
  if (last)
    return {
      lesson: last.l,
      question: last.a.question,
      label: last.a.correct ? '用过辅助的题' : '再看一道错题',
    };
  const unresolved = d.lessons
    .flatMap((l) =>
      l.notes
        .filter((n) => n.type === 'question' && !n.solved && n.text.trim() && !n.sample)
        .map((n) => ({ l, n })),
    )
    .sort((a, b) => b.n.updated - a.n.updated)[0];
  if (unresolved) return { lesson: unresolved.l, question: unresolved.n.text, label: '还没弄懂的地方' };
  const goal = d.urgent || d.next;
  const lesson = d.lessons.find((l) => goal?.lesson === l.id || (l.course && goal?.course === l.course));
  if (lesson && goal && !goal.sample)
    return { lesson, question: goal.title + ' ' + goal.detail, label: goal.kind + ' · 关联课堂' };
  if (!d.selected) return;
  const l = d.selected;
  const note = l.notes.find((n) => n.type === 'question' && !n.solved && n.text.trim() && n.sample);
  return {
    lesson: l,
    question: note?.text || l.slides[l.page].title || l.title,
    label: note ? '示例课里的问题' : '从上次读到的地方继续',
  };
}
export async function connection(l: Lesson, q: string, signal: AbortSignal) {
  const result = await findEvidence([l], excerpt(q, 180), undefined, 2, sourceText, searchSession(signal));
  return { source: result.choices[0] as Source | undefined, warning: result.warning };
}

export async function answer(
  w: Workspace,
  query: string,
  now: number,
  previous: Reply | undefined,
  signal: AbortSignal,
  stage: (msg: string) => void,
  chosen?: Lesson,
  quoting = false,
): Promise<Reply> {
  const request: Request = chosen
    ? { panels: [], lesson: chosen.id }
    : requestFor(query, w.lessons, previous?.request);
  const follow =
    !chosen &&
    previous?.answer &&
    (quoting || /为什么|接着|换个|再讲|再举|这[个里题页]|上面|刚才|详细|继续/.test(query))
      ? previous.answer
      : undefined;
  if (quoting && follow) {
    request.panels = [];
    request.lesson = follow.lesson;
    delete request.course;
  }
  if (
    !chosen &&
    !request.panels.length &&
    !follow &&
    !/为什么|区别|讲讲|解释|原理|公式|怎么求|如何|计算|举例|题目/.test(query)
  ) {
    stage('正在匹配学习工具…');
    try {
      const panel = await inferPanel(query, signal);
      if (panel) request.panels = [panel];
    } catch {
      signal.throwIfAborted();
      // Explicit commands do not need the model. Course lookup below can still
      // return verbatim matches and the tutor reports its own retrieval mode.
    }
  }
  if (request.panels.length) {
    return { query, request };
  }
  const d = dataset(w, now, request);
  if (!d.selected)
    return { query, request: { panels: ['classes'] }, warning: '还没有可引用的课堂，请先导入课件。' };
  let l = d.selected;
  let page = l.page;
  let parentId: string | undefined;
  const origin = d.lessons.find((x) => x.id === follow?.lesson);
  const parent = origin?.history.find((t) => t.id === follow?.turn);
  if (origin && parent) {
    l = origin;
    page = parent.page;
    parentId = parent.id;
  } else if (!/这一页|这节课|当前页|本页/.test(query)) {
    stage('正在查找相关课件和转写…');
    const personal = d.lessons.filter((x) => !x.sample);
    const pool =
      personal.length && !request.lesson && !request.course && !/示例/.test(query) ? personal : d.lessons;
    const { choices } = await findEvidence(pool, query, undefined, 3, sourceText, searchSession(signal));
    signal.throwIfAborted();
    const source = choices[0];
    if (source) {
      l = pool.find((x) => x.id === source.lesson)!;
      page = source.page;
    } else if (!request.course && !request.lesson && !/举例|讲解|继续|解释这|这道题/.test(query)) {
      return {
        query,
        request: { panels: ['classes'] },
        warning: '资料里没有找到对应的内容。选一节课再问，或试试下方的功能。',
      };
    }
  }
  if (query.startsWith('讲解这一页：') && chosen) page = chosen.page;
  const time = l.page === page ? l.pos : timeline(l)[page].start;
  const { turn, warning } = await teach({
    l,
    page,
    time,
    question: query,
    prefs: w.prefs,
    parentId,
    signal,
    onStage: stage,
  });
  signal.throwIfAborted();
  if (data().lessons.find((x) => x.id === l.id) !== l) throw Error('课堂刚刚有更新，请再问一次。');
  settleQuestion(l.id, turn);
  return { query, request: { panels: [], lesson: l.id }, answer: { lesson: l.id, turn: turn.id }, warning };
}
