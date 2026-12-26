import { Clock, DAY, field, raw, type Entry, type Stamp } from './calendar.ts';

const weekdays = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const limit = 512;

function rules(rule: string) {
  const parts = new Map<string, string>();
  for (const pair of rule.toUpperCase().split(';')) {
    const [name, value, extra] = pair.split('=');
    if (
      !/^(?:FREQ|INTERVAL|BYDAY|WKST|COUNT|UNTIL)$/.test(name) ||
      !value ||
      extra != null ||
      parts.has(name)
    )
      throw Error('不支持或重复的 RRULE 字段 ' + name.slice(0, 60));
    parts.set(name, value);
  }
  const frequency = parts.get('FREQ');
  if (frequency !== 'DAILY' && frequency !== 'WEEKLY') throw Error('仅支持按天或按周重复的课表');
  const interval = parts.get('INTERVAL') ?? '1';
  const count = parts.get('COUNT');
  const until = parts.get('UNTIL');
  if (!/^\d+$/.test(interval) || +interval < 1 || +interval > 52) throw Error('INTERVAL 应为 1 到 52');
  if (count && (!/^\d+$/.test(count) || +count < 1 || +count > limit || until))
    throw Error('COUNT 应为 1 到 512，且不能同时有 UNTIL');
  const days = parts
    .get('BYDAY')
    ?.split(',')
    .map((day) => weekdays.indexOf(day));
  const wkst = weekdays.indexOf(parts.get('WKST') ?? 'MO');
  if (wkst < 0 || days?.includes(-1)) throw Error('不支持此 BYDAY 或 WKST 取值');
  return {
    weekly: frequency === 'WEEKLY',
    interval: +interval,
    count: count ? +count : undefined,
    until,
    days,
    wkst,
  };
}

function repeated(source: Entry, start: Stamp, clock: Clock, base: Date) {
  if (!field(source, 'RRULE')) return [start.at];
  const { weekly, interval, count, until, days, wkst } = rules(raw(source, 'RRULE'));
  const weekday = new Date(start.wall).getUTCDay();
  if (days && !days.includes(weekday)) throw Error('DTSTART 与 BYDAY 不符，无法判断首周');
  const offset = (weekday - wkst + 7) % 7;
  let cutoff = Infinity;
  let firstDay = 0;
  let lastDay = 366 * 4;
  if (until) {
    if (/^\d{8}$/.test(until)) {
      // Some course exporters send a date-only cutoff even for timed events.
      if (!start.dateOnly) clock.warn('部分 UNTIL 只写日期，按该课时区的当日结束处理。');
      const boundary = clock.parse({ name: 'UNTIL', args: new Map(), value: until });
      cutoff = clock.instant(boundary.wall + DAY, start.zone) - 1;
    } else {
      cutoff = clock.parse({ name: 'UNTIL', args: new Map(), value: until }, start.zone).at;
    }
    if (cutoff < start.at || cutoff - start.at > lastDay * DAY)
      throw Error('UNTIL 早于首课或课表跨度超过四年');
  } else if (!count) {
    const today = Math.floor(clock.wallAt(+base, start.zone) / DAY);
    firstDay = Math.max(0, today - Math.floor(start.wall / DAY));
    lastDay = firstDay + 26 * 7 - 1;
    clock.warn('未指定重复结束条件，仅预览从今天或未来首课起 26 周的日程。');
  }

  const dates: number[] = [];
  for (let i = firstDay; i <= lastDay; i++) {
    const day = (weekday + i) % 7;
    if (weekly) {
      if (Math.floor((i + offset) / 7) % interval || !(days ?? [weekday]).includes(day)) continue;
    } else if (i % interval || (days && !days.includes(day))) continue;
    const wall = start.wall + i * DAY;
    let instant: number;
    try {
      instant = clock.instant(wall, start.zone);
    } catch (error) {
      clock.warn((error as Error).message + '，已跳过该次课程。');
      continue;
    }
    if (instant > cutoff) break;
    dates.push(instant);
    if (dates.length > limit) throw Error('单个系列超过 512 次，请按学期导入');
    if (dates.length === count) break;
  }
  if (count && dates.length !== count) throw Error('重复课表跨度超过四年');
  return dates;
}

export function occurrences(entry: Entry, start: Stamp, clock: Clock, base: Date) {
  const dates = new Set(repeated(entry, start, clock, base));
  // RFC 5545: COUNT applies before EXDATE. Exclusions beat RDATE additions.
  for (const name of ['RDATE', 'EXDATE']) {
    let n = 0;
    for (const f of entry.get(name) ?? []) {
      for (const value of f.value.split(',')) {
        if (++n > limit) throw Error(name + ' 数量超过 512');
        const date = clock.parse({ ...f, value }, start.zone);
        if (date.dateOnly !== start.dateOnly) throw Error(name + ' 和 DTSTART 类型不一致');
        if (name === 'EXDATE') dates.delete(date.at);
        else dates.add(date.at);
      }
    }
  }
  if (dates.size > limit) throw Error('单个系列超过 512 次，请按学期导入');
  return [...dates].sort((a, b) => a - b);
}

export type Span = { days: number; ms: number };

export function duration(entry: Entry, start: Stamp, clock: Clock, fallback?: Span): Span {
  const dtend = field(entry, 'DTEND');
  const value = raw(entry, 'DURATION');
  let days = 0,
    ms = 0;
  if (dtend && value) throw Error('DTEND 与 DURATION 不能同时指定');
  if (dtend) {
    const end = clock.parse(dtend, start.zone);
    if (end.dateOnly !== start.dateOnly) throw Error('开始与结束日期类型不一致');
    if (start.dateOnly) days = (end.wall - start.wall) / DAY;
    else ms = end.at - start.at;
  } else if (value) {
    const span = /^P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/i.exec(value);
    if (!span || /T$/i.test(value)) throw Error('无法识别 DURATION');
    days = Number(span[1] || 0) * 7 + Number(span[2] || 0);
    ms = 1000 * (Number(span[3] || 0) * 3600 + Number(span[4] || 0) * 60 + Number(span[5] || 0));
  } else if (fallback) return fallback;
  else if (start.dateOnly) days = 1;
  else throw Error('缺少结束时间 DTEND 或持续时间 DURATION');
  if (ms % 60000 || (start.dateOnly && ms) || days * DAY + ms <= 0 || days * DAY + ms > 366 * DAY)
    throw Error('日程时长无效或超出一年');
  return { days, ms };
}

export function endOf(at: number, span: Span, zone: string, clock: Clock) {
  return (span.days ? clock.instant(clock.wallAt(at, zone) + span.days * DAY, zone) : at) + span.ms;
}
