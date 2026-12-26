import type { Workspace, Journal } from './model.ts';

export const relatedJournal = (j: Journal, ids: Set<string>) => j.items.some((i) => ids.has(i.lesson));
/** Journal prose may contain the student's own reflections and excerpts of
 * multiple other classes. Deleting its source is not consent to erase it. */
export function removeCourses(w: Workspace, ids: Set<string>, removeReports: boolean) {
  w.lessons = w.lessons.filter((l) => !ids.has(l.id));
  if (ids.has(w.active)) w.active = w.lessons[0]?.id || '';
  w.events = w.events.filter((e) => !e.lesson || !ids.has(e.lesson) || !e.sample);
  for (const e of w.events) {
    if (e.lesson && ids.has(e.lesson)) {
      delete e.lesson;
      delete e.page;
      delete e.card;
    }
  }
  if (removeReports) w.journals = w.journals.filter((j) => !relatedJournal(j, ids));
  else
    for (const j of w.journals)
      if (relatedJournal(j, ids)) j.items = j.items.filter((i) => !ids.has(i.lesson));
  for (const l of w.lessons) {
    for (const n of l.notes)
      if (n.refs?.some((i) => ids.has(i.lesson))) n.refs = n.refs.filter((i) => !ids.has(i.lesson));
    for (const h of l.history)
      if (h.refs.some((i) => ids.has(i.lesson))) h.refs = h.refs.filter((i) => !ids.has(i.lesson));
    for (const c of l.cards)
      if (c.basis?.refs.some((i) => ids.has(i.lesson)))
        c.basis.refs = c.basis.refs.filter((i) => !ids.has(i.lesson));
  }
}
