import { produce } from 'immer';
import { findLesson, uid, type Lesson, type Note, type Turn, type Workspace } from '../core/model.ts';
import { today } from '../core/time.ts';
import { pageOf } from '../core/timeline.ts';

export type Target = { lesson: Lesson; turn: Turn };
export type Addition = { type: 'note'; text: string } | { type: 'question' };

export function questionFor(l: Lesson, h: Turn) {
  const linked = l.notes.find((n) => n.type === 'question' && n.id === h.note);
  if (linked) return linked;
  const text = h.question.trim();
  const same = l.notes.filter(
    (n) => n.type === 'question' && n.text.trim() === text && pageOf(l, n) === h.page,
  );
  return same.find((n) => n.time === h.time) ?? (same.length === 1 ? same[0] : undefined);
}

export function personalAtTurn(l: Lesson, h: Turn, n: Note) {
  return n.type === 'note' && !n.sample && n.time === h.time && pageOf(l, n) === h.page;
}

// Stage a new record, without putting the draft in the searchable lesson.
export function prepareGap(w: Workspace, { lesson, turn: h }: Target, addition: Addition) {
  const l = findLesson(w, lesson.id);
  const index = l.history.indexOf(h);
  if (index < 0 || !l.slides[h.page] || l.slides[h.page] !== lesson.slides[h.page] || h.time > l.duration)
    throw Error('原问题或课件位置已变化，请先复制内容，再重新打开问题。');
  const text = (addition.type === 'question' ? h.question : addition.text).trim();
  if (!text || (addition.type === 'note' && text === h.question.trim()))
    throw Error('请补充能回答问题的原话或数据。');
  const existing =
    addition.type === 'question'
      ? questionFor(l, h)
      : l.notes.find((n) => n.text === text && personalAtTurn(l, h, n));
  if (existing) return { next: w, note: existing };
  const note: Note = {
    type: addition.type,
    id: uid(),
    text,
    created: today(),
    updated: Date.now(),
    time: h.time,
    pinnedPage: h.page,
    star: false,
  };
  const next = produce(w, (draft) => {
    const row = findLesson(draft, l.id);
    row.notes.push(note);
    row.updated = note.updated;
    // Only an explicit question belongs in the tracking link. Citation IDs
    // for a future answer must come from retrieval, never this editor.
    if (note.type === 'question' && !l.notes.some((n) => n.id === h.note)) row.history[index].note = note.id;
  });
  return { next, note };
}
