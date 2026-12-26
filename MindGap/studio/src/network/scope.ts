import type { Activity, Journal, Lesson, Workspace } from '../core/model.ts';
import { parsePackage } from '../core/model.ts';

// A paused lesson isn't a deletion. Compare only the participating rows, then
// put each side's own paused rows back, in their old slots. Never use the
// other side's copy as a substitute, even with “以云端/本机为准”.
function weave<T>(before: T[], selected: T[], held: (x: T) => boolean) {
  const result: T[] = [];
  let index = 0;
  for (const item of before) {
    if (held(item)) result.push(item);
    else if (index < selected.length) result.push(selected[index++]);
  }
  while (index < selected.length) result.push(selected[index++]);
  return result;
}

export function classroomScope(
  device: Workspace,
  cloud: Workspace | undefined,
  previous: Workspace | undefined,
  paused: readonly string[],
) {
  const held = new Set(paused);
  const events = new Set<string>(),
    days = new Set<string>();
  const all = [device, cloud, previous].filter((v): v is Workspace => !!v);
  const stop = (l: Lesson) => held.has(l.id);
  const byEvent = (e: Activity) => events.has(e.id);
  const byDay = (j: Journal) => days.has(j.day);
  if (held.size) {
    // Consider all three versions together, including reassigned events
    // and edited digests. An old link on any side holds the entire row.
    const cards = new Set<string>();
    for (const w of all)
      for (const l of w.lessons) if (stop(l)) for (const card of l.cards) cards.add(card.id);
    for (const w of all) {
      for (const e of w.events)
        if ((e.lesson && held.has(e.lesson)) || (e.card && cards.has(e.card))) events.add(e.id);
      for (const j of w.journals) if (j.items.some((s) => held.has(s.lesson))) days.add(j.day);
    }
  }
  // Preserve each device's current view when it is inside a paused lesson.
  const privateFocus = held.has(device.active) || (cloud && held.has(cloud.active));
  function select(w: Workspace): Workspace {
    if (!held.size) return w;
    return {
      ...w,
      active: privateFocus || held.has(w.active) ? '' : w.active,
      lessons: w.lessons.filter((l) => !stop(l)),
      events: w.events.filter((e) => !byEvent(e)),
      journals: w.journals.filter((j) => !byDay(j)),
    };
  }
  function restore(shared: Workspace, original?: Workspace): Workspace {
    if (!held.size) return shared;
    const lessons = weave(original?.lessons ?? [], shared.lessons, stop);
    const preferred = privateFocus && original ? original.active : shared.active;
    return parsePackage({
      ...shared,
      active: lessons.some((l) => l.id === preferred) ? preferred : lessons[0]?.id || '',
      lessons,
      events: weave(original?.events ?? [], shared.events, byEvent),
      journals: weave(original?.journals ?? [], shared.journals, byDay),
    });
  }
  return {
    local: select(device),
    other: cloud && select(cloud),
    base: previous && select(previous),
    held,
    events,
    days,
    assemble(desired: Workspace) {
      if (
        held.size &&
        (desired.lessons.some(stop) || desired.events.some(byEvent) || desired.journals.some(byDay))
      )
        throw Error('同步范围已变化，请重新核对。');
      const shared = privateFocus ? { ...desired, active: '' } : desired;
      return { shared, device: restore(shared, device), cloud: restore(shared, cloud) };
    },
  };
}

export function attachmentSize(w: Workspace) {
  return w.lessons.reduce((total, l) => total + lessonBytes(l), 0);
}
export function lessonBytes(l?: Lesson) {
  return l?.files.reduce((total, f) => total + f.size, 0) ?? 0;
}
