import type { Lesson, Note, Workspace, Attempt } from './model.ts';
import { pageAt, pageOf } from './timeline.ts';
import { isObjective, proofLabel } from './practice.ts';

export type Gap = ReturnType<typeof gapFor>;
type Links = { cards: Lesson['cards']; asked: Lesson['history']; attempts: Attempt[]; self: Attempt[] };
function index(l: Lesson) {
  const links = new Map<string, Links>();
  const at = (id: string) => {
    let slot = links.get(id);
    if (!slot) {
      slot = { cards: [], attempts: [], asked: [], self: [] };
      links.set(id, slot);
    }
    return slot;
  };
  const refs = new Map<string, Links>();
  for (const c of l.cards)
    if (c.note) {
      const item = at(c.note);
      item.cards.push(c);
      refs.set(c.id, item);
    }
  for (const h of l.history) if (h.note) at(h.note).asked.push(h);
  for (const a of l.attempts) refs.get(a.card)?.[a.self ? 'self' : 'attempts'].push(a);
  return at;
}
export function gapFor(l: Lesson, n: Note, linked = index(l)(n.id)) {
  const page = pageOf(l, n);
  const { cards, attempts, self, asked } = linked;
  const last = attempts.at(-1);
  const tested = last && last.correct && !last.hint;
  const current = cards.filter((c) => !c.archived);
  // Older results remain visible after a card is edited or archived. Route
  // the next action according to what that card can actually test now.
  const available = current.filter(isObjective);
  const objective = available.find((c) => last?.card === c.id) ?? available.at(0);
  const best = objective ?? current.at(0);
  const action = !best ? '关联验证题' : objective ? '验证一下' : self.length ? '再回忆' : '闭卷回忆';
  const status = last
    ? proofLabel(attempts, last)
    : self.length
      ? '仅有自评'
      : n.solved
        ? '手动解决'
        : asked.length
          ? '已问过，待验证'
          : '待解惑';
  return {
    l,
    n,
    page,
    cards,
    asked,
    attempts,
    last,
    self,
    best,
    objective,
    action,
    status,
    tested: !!tested,
  };
}
// A shared page alone does not show that an exercise tests this question.
export function gaps(w: Workspace) {
  return w.lessons
    .flatMap((l) => {
      const at = index(l);
      return l.notes.filter((n) => n.type === 'question').map((n) => gapFor(l, n, at(n.id)));
    })
    .sort(
      (a, b) =>
        Number(!!a.n.sample) - Number(!!b.n.sample) ||
        Number(!!a.n.solved) - Number(!!b.n.solved) ||
        b.n.updated - a.n.updated,
    );
}

// One open question from the active lecture. The note, not its parent
// course, distinguishes a learner's own marker from the bundled examples.
export function resumeQuestion(l: Lesson) {
  let note: Note | undefined;
  for (const n of l.notes) {
    if (n.type !== 'question' || n.solved || n.sample) continue;
    if (!note || n.updated >= note.updated) note = n;
  }
  return note && { note, page: pageOf(l, note) };
}

export function questionContext(l: Lesson, { note, page }: { note: Note; page: number }) {
  const marker = '没跟上：' + l.slides[page].title;
  const time = note.time;
  // A manually pinned question can legitimately be on a different page
  // after the timeline changes. Never start replay on a conflicting page.
  const aligned = time < l.duration && (l.audio || l.cues.length > 0) && pageAt(l, time) === page;
  const listen = Boolean(aligned && l.audio);
  if (note.text.startsWith(marker + '\n')) {
    const line = note.text.slice(marker.length).trim();
    if (line) return { listen, preview: line };
  }
  if (aligned && note.text === marker) {
    // Show a caption instead of repeating the title. Don't attribute a
    // preceding slide's voice or two overlapping speakers to this marker.
    let seen: string | undefined;
    for (const cue of l.cues) {
      if (cue.start > time) break;
      if (time >= cue.end) continue;
      if (seen != null || pageAt(l, cue.start) !== page) return { listen, preview: note.text };
      seen = cue.text.trim();
    }
    if (seen) return { listen, preview: '转写：' + seen };
  }
  return { listen, preview: note.text };
}

export function latestStumbles<T extends { a: Attempt }>(newest: T[]) {
  const seen = new Set<string>();
  return newest.filter(({ a }) => {
    if (seen.has(a.card)) return false;
    seen.add(a.card);
    return !a.correct || a.hint;
  });
}
/** Only count a recovery once per card for a date, following an earlier
 * wrong or assisted attempt on a previous date, on a new objective item. */
export function recovered(w: Workspace, day: string) {
  return w.lessons.flatMap((l) => {
    const prior = new Map<string, { questions: Set<string>; needsHelp: boolean }>();
    const passed = new Map<string, { l: Lesson; a: Attempt }>();
    for (const a of l.attempts) {
      if (a.self || a.day > day) continue;
      const seen = prior.get(a.card) ?? { questions: new Set<string>(), needsHelp: false };
      if (a.day < day) {
        seen.needsHelp = !a.correct || a.hint;
      } else if (!a.correct || a.hint) passed.delete(a.card);
      else if (seen.needsHelp && !seen.questions.has(a.question.trim())) passed.set(a.card, { l, a });
      seen.questions.add(a.question.trim());
      prior.set(a.card, seen);
    }
    return [...passed.values()];
  });
}
