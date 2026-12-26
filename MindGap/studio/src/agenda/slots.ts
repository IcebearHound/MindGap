import type { Activity } from '../core/model.ts';
import {
  atTime,
  dateLabel,
  dayOf,
  dayDiff,
  eventEnd,
  eventStart,
  excerpt,
  hour,
  shift,
} from '../core/time.ts';

export type Slot = { date: string; time: string; minutes: number };
type Range = { start: number; end: number };
const minute = 60_000;
const examMargin = 15 * minute;
const open = '08:00',
  close = '21:30';
const daytime = (day: string) => ({ start: atTime(day, open), end: atTime(day, close) });
export const slotEnd = (s: Slot) => hour(new Date(atTime(s.date, s.time) + s.minutes * minute));
export const firstPrepDay = (exam: Activity, now: Date) => [dayOf(now), shift(exam.date, -13)].sort()[1];
const range = (e: Activity): Range => ({ start: eventStart(e), end: eventEnd(e) });
const overlaps = (a: Range, b: Range) => a.start < b.end && a.end > b.start;

export function validateTime(s: Slot, exam: Activity, events: Activity[], others: Slot[], now: Date) {
  const start = atTime(s.date, s.time),
    end = start + s.minutes * minute;
  if (!Number.isFinite(start) || dayOf(new Date(start)) !== s.date || hour(new Date(start)) !== s.time)
    return '请填写有效的日期和时间。';
  if (![10, 15, 20, 25].includes(s.minutes)) return '请选择每段的复习时长。';
  if (start < now.getTime()) return '这段时间已经过去，请另选时间。';
  if (end > eventStart(exam) - examMargin)
    return '请在' + exam.date + ' ' + exam.time + ' 的' + exam.kind + '开始前留出 15 分钟。';
  if (start < daytime(s.date).start || end > daytime(s.date).end) return '请将复习安排在 08:00–21:30 之间。';
  const busy = events.find((e) => !e.completed && overlaps(range(e), { start, end }));
  if (busy) {
    const endLabel = (busy.endDate ? dateLabel(busy.endDate) + ' ' : '') + busy.end;
    return '与「' + excerpt(busy.title, 36) + '」重叠，' + endLabel + ' 结束。';
  }
  const conflict = others.find((e) => {
    const at = atTime(e.date, e.time);
    return overlaps({ start: at, end: at + e.minutes * minute }, { start, end });
  });
  if (conflict) return '与另一段复习（' + conflict.time + '–' + slotEnd(conflict) + '）重叠，请换个时间。';
}

// Busy ranges may straddle midnight, be nested, or be expanded occurrences
// from different calendars. Cut them from each local day, not from UTC days.
function freeRanges(exam: Activity, events: Activity[], now: Date) {
  const first = firstPrepDay(exam, now);
  const from = Math.ceil(+now / minute) * minute;
  const until = eventStart(exam) - examMargin;
  const busy = events
    .filter((e) => !e.completed && e.date <= exam.date && (e.endDate || e.date) >= first)
    .map(range)
    .filter((e) => e.end > from && e.start < until)
    .sort((a, b) => a.start - b.start);
  const days = [];
  for (let date = first; date <= exam.date && days.length < 14; date = shift(date, 1)) {
    const window = daytime(date);
    const end = Math.min(window.end, until);
    let cursor = Math.max(from, window.start);
    const gaps: Range[] = [];
    for (const e of busy) {
      if (e.start >= end) break;
      if (e.end <= cursor) continue;
      if (e.start > cursor) gaps.push({ start: cursor, end: e.start });
      cursor = Math.max(cursor, e.end);
    }
    if (cursor < end) gaps.push({ start: cursor, end });
    days.push({ date, gaps, booked: 0 });
  }
  return days;
}

// Prefer a full twenty minutes, then a shorter usable gap. Begin at 19:00
// when possible; move to another part of the day rather than lose a slot.
function bestWindow(gaps: Range[], date: string, preferred: number, ready: number) {
  let best: { start: number; minutes: number; gap: Range; distance: number } | undefined;
  for (const gap of gaps) {
    const minutes = Math.min(preferred, Math.floor((gap.end - gap.start) / (5 * minute)) * 5);
    if (minutes < 10) continue;
    const latest = gap.end - minutes * minute;
    for (const [order, time] of ['19:00', '16:30', '10:00', '12:30'].entries()) {
      const at = atTime(date, time);
      const start = Math.min(latest, Math.max(ready, gap.start, at));
      const distance = Math.abs(start - at) + order * 10 * minute;
      if (!best || minutes > best.minutes || (minutes === best.minutes && distance < best.distance))
        best = { start, minutes, gap, distance };
    }
  }
  return best;
}

export function fitSessions(
  exam: Activity,
  events: Activity[],
  topics: { due: string; rank: number }[],
  now: Date,
) {
  const days = freeRanges(exam, events, now);
  const slots: Slot[] = [];
  const ready = Math.ceil((+now + 5 * minute) / (5 * minute)) * 5 * minute;
  for (const { due, rank } of topics) {
    // For cards already passed independently, ten minutes are usually enough
    // for this suggested check. These are editable durations, not grade claims.
    const desired = rank === 6 ? 10 : rank === 3 ? 15 : 20;
    const choices = days.flatMap((day) => {
      const choice = bestWindow(day.gaps, day.date, desired, ready);
      return choice ? [{ day, choice }] : [];
    });
    const cost = (date: string) => Math.abs(dayDiff(date, due)) + (date === exam.date ? 15 : 0);
    choices.sort(
      (a, b) =>
        a.day.booked - b.day.booked ||
        b.choice.minutes - a.choice.minutes ||
        cost(a.day.date) - cost(b.day.date) ||
        a.choice.start - b.choice.start,
    );
    if (!choices.length) break;
    const {
      day,
      choice: { start, minutes, gap },
    } = choices[0];
    day.booked++;
    slots.push({ date: day.date, time: hour(new Date(start)), minutes });
    day.gaps = day.gaps.filter((g) => g !== gap);
    day.gaps.push(
      { start: gap.start, end: start - 5 * minute },
      { start: start + (minutes + 5) * minute, end: gap.end },
    );
  }
  return slots;
}
