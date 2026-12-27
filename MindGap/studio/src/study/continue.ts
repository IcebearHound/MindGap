import { create } from 'zustand';
import type { Lesson, Turn } from '../core/model.ts';
import { change, data, useSpace } from '../core/vault.ts';
import { toast } from '../core/navigation.ts';
import { revisions } from '../core/corrections.ts';

type Question = {
  lesson: string;
  question: string;
  page: number;
  time: number;
  note?: string;
  parentId?: string;
  material?: string;
};
type Job = {
  origin: Lesson;
  ask: Question;
  start: number;
  engine: string;
  controller: AbortController;
  guide: AbortController;
  result: Promise<{ turn: Turn; warning?: string }>;
};
type Running = {
  state: 'running';
  id: AbortController;
  ask: Question;
  guide: AbortController;
  start: number;
  engine: string;
  stage: string;
};
type Receipt = { id: AbortController; ask: Question } & (
  { state: 'ready'; turn: string } | { state: 'failed' | 'stopped'; message: string }
);
export type Continuation = Running | Receipt;
export const useContinuation = create<{ job?: Continuation }>(() => ({}));
export const generating = () => useContinuation.getState().job?.state === 'running';

function set(job?: Continuation) {
  useContinuation.setState({ job });
}
function current(id: AbortController) {
  const j = useContinuation.getState().job;
  return j?.id === id ? j : undefined;
}
export function settleQuestion(lesson: string, turn: Turn) {
  change(lesson, (l) => {
    if (turn.parentId && !l.history.some((t) => t.id === turn.parentId))
      throw Error('上一个问题已删除，请重新提问。');
    l.history.push(turn);
  });
}

// Capturing a new note, moving to a different slide or practising a card
// is fine. Replacing the lecture, editing earlier evidence or removing the
// question this reply belongs to must not write to the new version.
function unchanged(before: Lesson, after: Lesson, parentId?: string, original = before) {
  if (before === after) return true;
  if (
    before.slides !== after.slides ||
    before.cues !== after.cues ||
    before.anchors !== after.anchors ||
    before.projection !== after.projection ||
    before.duration !== after.duration ||
    before.audio !== after.audio ||
    before.terms !== after.terms
  )
    return false;
  if (parentId && before.history !== after.history) {
    const parent = before.history.find((h) => h.id === parentId);
    if (!parent || !after.history.includes(parent)) return false;
  }
  if (before.notes !== after.notes || before.history !== after.history) {
    const kept = new Map(after.notes.map((n) => [n.id, n]));
    const old = revisions(original).current,
      revised = revisions(after).current;
    // Editing a new note does not change what the question was based on.
    for (const n of original.notes) {
      const other = kept.get(n.id);
      if (
        !other ||
        (n !== other &&
          (n.text !== other.text ||
            n.time !== other.time ||
            n.pinnedPage !== other.pinnedPage ||
            n.type !== other.type ||
            n.ocr !== other.ocr)) ||
        old.has(n.id) !== revised.has(n.id)
      )
        return false;
    }
  }
  return true;
}

export function stageUpdate(id: AbortController, stage: string) {
  const j = current(id);
  if (j?.state === 'running' && stage !== j.stage) set({ ...j, stage });
}
export function switchGuide(j: Running) {
  if (current(j.id)?.state !== 'running' || j.guide.signal.aborted) return;
  j.guide.abort();
  set({ ...j, engine: '课堂导学', stage: '整理课内依据…' });
}
export function stopReading(job: Continuation) {
  if (current(job.id)?.state !== 'running') return;
  job.id.abort();
  set({ state: 'stopped', id: job.id, ask: job.ask, message: '已停止，未保存这次讲解。' });
}
export function clearReading(job: Continuation) {
  if (current(job.id) && job.state !== 'running') set();
}

let unsubscribe: (() => void) | undefined;
// Explicit hand-off of an existing promise. No second inference, cache or
// timer queue; the composer relinquishes its controller before unmounting.
export function continueReading(
  { origin, ask, start, engine, controller: id, guide, result }: Job,
  stage: string,
) {
  if (generating() || id.signal.aborted || guide.signal.aborted) return false;
  const initial = data().lessons.find((l) => l.id === origin.id);
  if (!initial || !unchanged(origin, initial, ask.parentId)) {
    toast('课堂内容有变化，请停止后重新提问。', 'info');
    return false;
  }
  const model = data().prefs.model;
  unsubscribe?.();
  set({ state: 'running', id, ask, start, engine, guide, stage });
  let prior = initial;
  const watch = () => {
    const j = current(id);
    if (!j) return;
    const w = data(),
      l = w.lessons.find((x) => x.id === ask.lesson);
    if (
      !l ||
      !l.slides[ask.page] ||
      l.slides[ask.page] !== initial.slides[ask.page] ||
      (j.state === 'ready' && !l.history.some((h) => h.id === j.turn)) ||
      (j.ask.parentId && !l.history.some((h) => h.id === j.ask.parentId))
    ) {
      dismiss();
      if (j.state === 'running') toast('原课堂或提问已变，已停止生成。', 'info');
    } else if (j.state === 'running') {
      if (w.prefs.model !== model || !unchanged(prior, l, ask.parentId, origin)) {
        id.abort();
        set({ id, ask, state: 'failed', message: '原材料或引擎有变化，已停止。请对照后重新提问。' });
      } else prior = l;
    }
  };
  function dismiss() {
    const j = current(id);
    if (!j) return;
    if (j.state === 'running') id.abort();
    set();
  }
  const offSpace = useSpace.subscribe((w, prev) => {
    if (w.data !== prev.data) watch();
  });
  const offSelf = useContinuation.subscribe(({ job }) => {
    if (!job || job.id !== id) dispose();
  });
  function dispose() {
    offSpace();
    offSelf();
    window.removeEventListener('pagehide', dismiss);
    if (unsubscribe === dispose) unsubscribe = undefined;
  }
  window.addEventListener('pagehide', dismiss, { once: true });
  unsubscribe = dispose;
  void result
    .then(({ turn, warning }) => {
      watch();
      if (current(id)?.state !== 'running' || id.signal.aborted) return;
      settleQuestion(ask.lesson, turn);
      if (current(id)?.state !== 'running' || id.signal.aborted) return;
      set({ id, ask, state: 'ready', turn: turn.id });
      if (warning) toast(warning, 'info');
    })
    .catch((error) => {
      if (current(id)?.state === 'running' && !id.signal.aborted)
        set({
          id,
          ask,
          state: 'failed',
          message: error instanceof Error ? error.message : '讲解未完成，请重新提问。',
        });
    });
  return true;
}
export type { Job as TransferJob };
