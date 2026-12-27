import { defaults, styles, type Attempt, type Lesson, type Prefs, type Turn } from '../core/model.ts';
import { pageOf } from '../core/timeline.ts';
import { key, topic } from '../grounding/ask.ts';
import { termsIn, termKey } from '../grounding/definitions.ts';

export type Focus = { note?: string; parentId?: string | null };
type Point = {
  page: number;
  title: string;
  at: number;
  open?: boolean;
  feedback?: Turn;
  last?: Attempt;
  prior?: Attempt;
};
type Plan = Pick<Prefs, 'level' | 'depth' | 'style'> & { why: string };

const feedbackAt = (h: Turn) => h.feedbackAt ?? (Date.parse(h.createdAt) || 0);
const passed = (a: Attempt) => a.correct && !a.self && !a.hint && !a.support;

// Only a named concept can travel between slides. Otherwise keep the exact
// subject on this page, or the linked question note, never a course-wide score.
function subjectOf(l: Lesson, page: number, question: string, parts?: string[]) {
  const name = topic(question.slice(0, 1800), l.slides[page]?.title ?? '');
  if (!name) return '';
  const terms = new Set(Array.from(termsIn(l, name, true), ({ term }) => 'term:' + termKey(term)));
  if (terms.size === 1) return [...terms][0];
  if (parts) parts.push(...terms);
  return page + ':' + key(name);
}

function collect(l: Lesson) {
  const points = new Map<string, Point>();
  const turns = new Map<string, string>();
  // A typed question can also find a linked note, provided it's unambiguous.
  const links = new Map<string, string | null>();
  function linked(note: string, subject: string) {
    const id = 'note:' + note;
    if (subject) links.set(subject, !links.has(subject) || links.get(subject) === id ? id : null);
    return id;
  }
  function point(id: string, page: number, title: string, at: number) {
    const p = points.get(id) ?? { page, title, at };
    if (at >= p.at) {
      p.page = page;
      p.at = at;
    }
    points.set(id, p);
    return p;
  }
  for (const n of l.notes) {
    if (n.sample || n.solved || n.type !== 'question') continue;
    const page = pageOf(l, n);
    point(linked(n.id, subjectOf(l, page, n.text)), page, n.text, n.updated).open = true;
  }
  const cards = new Map(l.cards.map((c) => [c.id, c]));
  const cardSubjects = new Map<string, string>();
  for (const a of l.attempts) {
    const card = cards.get(a.card);
    if (card?.sample || (a.self && a.correct && !a.hint && !a.support)) continue;
    const title = card?.derived?.term || card?.question || a.question;
    const name = cardSubjects.get(a.card) ?? subjectOf(l, a.page, title);
    if (card) cardSubjects.set(a.card, name);
    const id = card?.note ? linked(card.note, name) : name || 'card:' + a.card;
    const p = point(id, a.page, title, a.answerAt);
    // A sync can interleave records. Keep the two latest by answer time.
    if (!p.last || a.answerAt >= p.last.answerAt) {
      p.prior = p.last;
      p.last = a;
    } else if (!p.prior || a.answerAt >= p.prior.answerAt) p.prior = a;
  }
  if (!points.size && !l.history.some((h) => !h.sample && h.help)) return { points, turns, links };
  for (const h of l.history) {
    if (h.sample) continue;
    const name = subjectOf(l, h.page, h.question);
    const id = h.note
      ? linked(h.note, name)
      : links.get(name) || name || (h.parentId && turns.get(h.parentId)) || 'page:' + h.page;
    turns.set(h.id, id);
    if (!h.help || /^(资料不足|出处对照)/.test(h.mode)) continue;
    const p = point(id, h.page, h.question, feedbackAt(h));
    if (!p.feedback || feedbackAt(h) >= feedbackAt(p.feedback)) p.feedback = h;
  }
  return { points, turns, links };
}

// Vault snapshots are immutable. Typing a question doesn't re-read the log;
// feedback withdrawal, edits and restoring a backup all produce a new snapshot.
const cache = new WeakMap<Lesson, ReturnType<typeof collect>>();
function evidence(l: Lesson) {
  const prior = cache.get(l);
  if (prior) return prior;
  const index = collect(l);
  if (Object.isFrozen(l)) cache.set(l, index);
  return index;
}

function plan(p: Point): Plan {
  const { feedback, last, prior } = p;
  // Read the actual style of the rated answer, including same-question retries.
  // A helpful hint isn't permission to withhold future answers.
  const style = feedback?.mode.split(' · ').at(-2);
  const used = styles.find((s) => s !== '启发' && s === style);
  const helpful = feedback?.help === '有帮助' && used;
  const disliked = feedback?.help === '没看懂' && (!last || feedbackAt(feedback) > last.answerAt);
  if (disliked || (last && !passed(last)) || (!last && !feedback && p.open)) {
    const why = disliked
      ? '上次没看懂，换个讲法拆开讲'
      : last?.support === 'solution'
        ? '上次对照了答案，先补中间步骤'
        : last?.hint || last?.support === 'hint'
          ? '上次用过提示，先补中间步骤'
          : last
            ? '上次没答对，先从基础讲起'
            : '疑问还没解决，先从基础讲起';
    return {
      level: '入门',
      depth: '详细',
      style: helpful || (disliked && used === '案例' ? '推导' : '案例'),
      why,
    };
  }
  if (last) {
    const twice = prior && prior.card === last.card && passed(prior);
    const variant = twice && key(prior.question) !== key(last.question);
    return {
      level: variant ? '熟练' : '进阶',
      depth: twice ? '简短' : '标准',
      style: helpful || '推导',
      why: variant
        ? '连续独立答对两种题，先讲关键条件'
        : twice
          ? '原题连续答对，先讲重点'
          : '已独立答对一次，接着讲关键步骤',
    };
  }
  return {
    level: defaults.level,
    depth: defaults.depth,
    style: helpful || defaults.style,
    why: helpful ? '你觉得' + helpful + '有帮助，沿用这种讲法' : '还没有独立作答记录，先按标准篇幅讲',
  };
}

// In a comparison, knowing one side doesn't imply knowing the other. Only
// carry a need for more support into the joint explanation, not a promotion.
function difficulty(candidates: (Point | undefined)[]) {
  let latest: Point | undefined;
  for (const p of candidates) {
    if (p && (!latest || p.at > latest.at) && plan(p).depth === '详细') latest = p;
  }
  return latest;
}

export function personalized(prefs: Prefs, l: Lesson, page: number, question = '', focus: Focus = {}) {
  const profile = { ...prefs };
  if (!prefs.adaptive) return { profile, why: '按固定讲法回答' };
  const { points, turns, links } = evidence(l);
  const parent = focus.parentId && turns.get(focus.parentId);
  const parts: string[] = [];
  const id = focus.note
    ? 'note:' + focus.note
    : (points.size && subjectOf(l, page, question, parts)) || parent;
  const lookup = (id: string) => points.get(id) ?? points.get(links.get(id) ?? '');
  let target: Point | undefined;
  if (id) target = lookup(id) ?? difficulty(parts.map(lookup));
  else {
    // For an overview, address an outstanding difficulty first. Do not
    // combine independent successes on two unrelated cards into a streak.
    const here = [...points.values()].filter((p) => p.page === page);
    target = here.length === 1 ? here[0] : difficulty(here);
  }
  const { level, depth, style, why } = target
    ? plan(target)
    : { ...defaults, why: '先从基础讲起，随作答和反馈调整' };
  Object.assign(profile, { level, depth, style: prefs.style === '启发' ? '启发' : style });
  return { profile, why };
}

export function recentPoints(lessons: Lesson[]) {
  return lessons
    .flatMap((l) =>
      [...evidence(l).points.values()].map((p) => ({
        title: p.title,
        lesson: l.title,
        page: p.page,
        at: p.at,
        ...plan(p),
      })),
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, 3);
}
