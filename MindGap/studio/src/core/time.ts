import type { Activity } from './model.ts';
export const pad = (n: number) => String(n).padStart(2, '0');
export const isDay = (v: string) => /^\d{4}-\d\d-\d\d$/.test(v);
export const asDate = (day: string) => new Date(day + 'T12:00:00');
export const dayOf = (d: Date) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export function shift(day: string, days: number) {
  const d = asDate(day);
  d.setDate(d.getDate() + days);
  return dayOf(d);
}
export const today = (delta = 0) => shift(dayOf(new Date()), delta);
export const dayDiff = (a: string, b: string) => Math.round((+asDate(a) - +asDate(b)) / 86400000);
export const week = (day: string) => {
  const monday = -(asDate(day).getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => shift(day, monday + i));
};
export const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
export const dateLabel = (day: string, weekday = false) => {
  const d = asDate(day);
  return (
    d.getMonth() + 1 + '月' + d.getDate() + '日' + (weekday ? '  周' + weekdays[(d.getDay() + 6) % 7] : '')
  );
};
export const relativeDay = (d: string, base = today()) =>
  ({ [-1]: '昨天', [0]: '今天', [1]: '明天', [2]: '后天' })[dayDiff(d, base)] ?? dateLabel(d);
export const atTime = (day: string, time: string) => new Date(day + 'T' + time + ':00').getTime();
export const hour = (d: Date) => pad(d.getHours()) + ':' + pad(d.getMinutes());
export const clock = (n: number) => {
  n = Math.max(0, Math.floor(Number.isFinite(n) ? n : 0));
  return (n >= 3600 ? Math.floor(n / 3600) + ':' : '') + pad(Math.floor(n / 60) % 60) + ':' + pad(n % 60);
};
export function precise(t: number) {
  const ms = Math.floor(t * 1000 + 1e-5);
  const remainder = String(ms % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return clock(ms / 1000) + (remainder ? '.' + remainder : '');
}
export function parseTime(v: string) {
  const s = v.trim().replace(/：/g, ':');
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (!/^(?:\d+:)?\d+:[0-5]?\d(?:\.\d+)?$/.test(s))
    throw new Error('请输入分钟:秒，例如 03:26，或直接输入秒数。');
  return s.split(':').reduce((a, t) => a * 60 + Number(t), 0);
}
export const sortEvents = (events: Activity[]) =>
  events.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
export const onDay = (events: Activity[], d: string) =>
  sortEvents(
    events.filter(
      (e) => e.date <= d && ((e.endDate || e.date) > d || ((e.endDate || e.date) === d && e.end !== '00:00')),
    ),
  );
export const eventStart = (e: Activity) => atTime(e.date, e.time);
export const eventEnd = (e: Activity) => atTime(e.endDate || e.date, e.end);
export function overlaps(e: Activity, f: Activity) {
  return (
    e.id !== f.id &&
    !e.completed &&
    !f.completed &&
    eventStart(e) < eventEnd(f) &&
    eventStart(f) < eventEnd(e)
  );
}
export function reviewTime(events: Activity[], day: string) {
  for (let min = 19 * 60; min <= 22 * 60; min += 20) {
    const time = pad(Math.floor(min / 60)) + ':' + pad(min % 60);
    const at = atTime(day, time);
    if (events.every((e) => e.completed || eventStart(e) >= at + 20 * 60000 || eventEnd(e) <= at))
      return { date: day, time, end: hour(new Date(at + 20 * 60000)) };
  }
  return { date: day, time: '19:00', end: '19:20' };
}
export const sizeOf = (b: number) =>
  b >= 1073741824
    ? (b / 1073741824).toFixed(2) + ' GiB'
    : b >= 1048576
      ? (b / 1048576).toFixed(1) + ' MiB'
      : b >= 1024
        ? (b / 1024).toFixed(1) + ' KiB'
        : b + ' B';
export const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
export function excerpt(s: string, n = 64) {
  const text = s.replace(/\s+/g, ' ').trim();
  return text.length > n ? text.slice(0, n - 1) + '…' : text;
}
