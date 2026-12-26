import { uid, type Activity, type Lesson } from '../core/model.ts';
import { eventStart, eventEnd } from '../core/time.ts';

// The legacy adapter represents homework as "其他" + taskKind. Keep that
// encoding at the file boundary only; v2 has an actual homework category.
export function toTimeScheduler(events: Activity[]) {
  const local = new Set(events.map((e) => e.id)),
    used = new Set<string>();
  return events.map((item) => {
    const source = item.externalId;
    const id =
      source &&
      source.trim() &&
      source.length <= 200 &&
      !/^(ics|prep):/.test(source) &&
      !used.has(source) &&
      !local.has(source)
        ? source
        : item.id;
    used.add(id);
    return item.kind === '作业' ? { ...item, id, kind: '其他' as const, taskKind: '作业' } : { ...item, id };
  });
}

export function newActivities(raw: Activity[], existing: Activity[], lessons: Lesson[]) {
  const known = new Set(existing.flatMap((e) => (e.externalId ? [e.id, e.externalId] : [e.id])));
  const courses = new Map<string, string | undefined>();
  for (const l of lessons) if (l.course) courses.set(l.course, courses.has(l.course) ? undefined : l.id);
  const fresh: Activity[] = [];
  for (const e of raw) {
    const externalId = e.externalId || e.id;
    if (known.has(externalId)) continue;
    if (!(eventStart(e) < eventEnd(e)))
      throw Error('「' + e.title.slice(0, 45) + '」无法按分钟表示，请检查原始起止时间。');
    if (
      e.title.length > 2000 ||
      e.course.length > 2000 ||
      e.location.length > 2000 ||
      e.detail.length > 500000 ||
      (e.taskKind?.length ?? 0) > 2000
    )
      throw Error('「' + e.title.slice(0, 45) + '」的记录过长，请在来源处核对后再导入。');
    const kind = e.taskKind === '作业' ? '作业' : e.taskKind === '其他' ? '其他' : e.kind;
    fresh.push({ ...e, kind, id: uid(), externalId, lesson: courses.get(e.course) });
    known.add(externalId);
  }
  return fresh;
}
