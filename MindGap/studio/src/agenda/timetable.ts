import type { Activity } from '../core/model.ts';
import { onDay, pad, shift, week } from '../core/time.ts';

export const dayLength = 24 * 60;
const clockMinute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const minuteLabel = (t: number) => pad(Math.floor(t / 60)) + ':' + pad(t % 60);

type Interval = { start: number; end: number };
export type ClassBlock = Interval & {
  event: Activity;
  conflict: boolean;
  top: number;
  bottom: number;
  lane: number;
  lanes: number;
};
export type Opening = Interval & { until: number };

function clip(event: Activity, date: string): ClassBlock {
  const start = date > event.date ? 0 : clockMinute(event.time);
  const end = date < (event.endDate || event.date) ? dayLength : clockMinute(event.end);
  // Leave a usable target for very short reviews, even at midnight. This
  // affects only drawing, never the real duration or the conflict check.
  const top = Math.min(start, dayLength - 30);
  return { event, start, end, top, bottom: Math.max(top + 30, end), lane: 0, lanes: 1, conflict: false };
}

// The date drawer should describe the same slice as the grid, not display
// yesterday's start time as if it were a new event tonight.
export function dayTimes(event: Activity, date: string) {
  const { start, end } = clip(event, date);
  return start === 0 && end === dayLength ? ['全天', ''] : [minuteLabel(start), minuteLabel(end)];
}

function assignLanes(items: ClassBlock[]) {
  // A connected run of overlaps shares a width. A later isolated class
  // returns to the whole column. Adjacent short reviews may need distinct
  // visual lanes even though their real intervals do not overlap.
  let run = 0,
    bottom = 0,
    maxLanes = 1;
  const ends: number[] = [];
  function finish(index: number) {
    for (let i = run; i < index; i++) items[i].lanes = ends.length;
    maxLanes = Math.max(maxLanes, ends.length);
    ends.length = 0;
    run = index;
  }
  for (const [i, block] of items.entries()) {
    if (block.top >= bottom) finish(i);
    const free = ends.findIndex((end) => end <= block.top);
    block.lane = free < 0 ? ends.length : free;
    ends[block.lane] = block.bottom;
    bottom = Math.max(bottom, block.bottom);
  }
  finish(items.length);
  return maxLanes;
}

function flagConflicts(items: ClassBlock[]) {
  let furthest: ClassBlock | undefined;
  for (const item of items) {
    if (item.event.completed) continue;
    if (furthest && item.start < furthest.end) item.conflict = furthest.conflict = true;
    if (!furthest || item.end > furthest.end) furthest = item;
  }
}

// The button occupies the visible half-hour (or the remaining fraction).
// The proposed end is an hour later, clipped at the very next commitment.
function openings(items: ClassBlock[]) {
  const result: Opening[] = [];
  let start = 0;
  function gap(end: number) {
    while (start < end) {
      const edge = 30 * (Math.floor(start / 30) + 1);
      const until = Math.min(end, start + 60);
      const next = edge + 8 > end ? end : edge;
      result.push({ start, end: next, until });
      start = next;
    }
  }
  for (const { top, bottom } of items) {
    gap(top);
    start = Math.max(start, bottom);
  }
  gap(dayLength);
  return result;
}

export function openingDraft(date: string, slot: Opening): Partial<Activity> {
  return {
    date,
    time: minuteLabel(slot.start),
    ...(slot.until === dayLength
      ? { endDate: shift(date, 1), end: '00:00' }
      : { end: minuteLabel(slot.until) }),
  };
}

export function timetable(day: string, events: Activity[]) {
  return week(day).map((date) => {
    const items = onDay(events, date)
      .map((event) => clip(event, date))
      .filter((b) => b.start < b.end)
      .sort((a, b) => a.start - b.start || b.end - a.end);
    flagConflicts(items);
    const allDay = items.filter((b) => b.start === 0 && b.end === dayLength);
    const blocks = items.filter((b) => b.start !== 0 || b.end !== dayLength);
    const lanes = assignLanes(blocks);
    return {
      date,
      allDay,
      blocks,
      lanes,
      conflicts: items.filter((b) => b.conflict).length,
      free: allDay.some((b) => !b.event.completed) ? [] : openings(blocks),
    };
  });
}
export type TableDay = ReturnType<typeof timetable>[number];

export function nearestOpening(free: Opening[], minute: number) {
  return free.reduce(
    (best, slot) => (!best || Math.abs(slot.start - minute) < Math.abs(best.start - minute) ? slot : best),
    free[0] as Opening | undefined,
  );
}
