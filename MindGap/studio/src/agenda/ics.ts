import { uid, type Activity } from '../core/model.ts';
import { dayOf, hour } from '../core/time.ts';
import { Clock, entries, field, raw, unescapeText, type Entry, type Stamp, type Warn } from './calendar.ts';
import { duration, endOf, occurrences } from './recurrence.ts';
import { courseOf, kindOf } from './subject.ts';

type Result = { events: Activity[]; warnings: string[] };
type Group = { masters: Entry[]; changes: Entry[] };

function choose(entries: Entry[], warn: Warn) {
  if (entries.length === 1) return entries[0];
  if (!entries.length) throw Error('缺少重复课的主日程，不能单独导入调课通知');
  const versions = entries.map((e) => Number(raw(e, 'SEQUENCE') || 0));
  if (!versions.every((v) => Number.isSafeInteger(v) && v >= 0)) throw Error('版本号 SEQUENCE 无效');
  const latest = Math.max(...versions);
  const same = entries.filter((_, i) => versions[i] === latest);
  const cancelled = same.find((e) => raw(e, 'STATUS').toUpperCase() === 'CANCELLED');
  if (!cancelled && same.length > 1) {
    const content = (entry: Entry) =>
      JSON.stringify(
        [...entry.keys()]
          .filter((k) => !['DTSTAMP', 'CREATED', 'LAST-MODIFIED'].includes(k))
          .sort()
          .map((k) => [k, entry.get(k)!.map((f) => [f.value, [...f.args].sort()])]),
      );
    const first = content(same[0]);
    if (same.some((entry) => content(entry) !== first))
      throw Error('相同 UID 有互相矛盾的版本，无法确定最新安排');
  }
  warn('发现重复的 UID，已合并相同条目并优先保留较高 SEQUENCE 版本。');
  return cancelled || same[0];
}

function groupEntries(source: Entry[], warn: Warn) {
  const groups = new Map<string, Group>();
  for (const e of source) {
    const id = raw(e, 'UID');
    if (id.length > 1000) {
      warn('已跳过 UID 过长的日程。');
      continue;
    }
    if (raw(e, 'STATUS').toUpperCase() === 'TENTATIVE')
      warn('存在标为暂定（TENTATIVE）的日程，请与授课方核对。');
    if (!id) {
      if (field(e, 'RECURRENCE-ID')) {
        warn('调课通知缺少 UID，无法对应原课，已跳过。');
        continue;
      }
      warn('部分日程没有 UID，按标题、原定时间和地点识别重复项，请手动核对。');
    }
    const key = id
      ? 'uid:' + id
      : 'anonymous:' +
        JSON.stringify([
          raw(e, 'SUMMARY'),
          raw(e, 'DTSTART'),
          field(e, 'DTSTART')?.args.get('TZID'),
          raw(e, 'LOCATION'),
        ]);
    const group = groups.get(key) ?? { masters: [], changes: [] };
    if (field(e, 'RECURRENCE-ID')) group.changes.push(e);
    else group.masters.push(e);
    groups.set(key, group);
  }
  return groups;
}

function metadata(entry: Entry, master = entry) {
  function text(name: string, max = 2000) {
    const f = field(entry, name) ?? field(master, name);
    if (!f) return '';
    if (f.args.has('ENCODING') || (f.args.has('CHARSET') && f.args.get('CHARSET')?.toUpperCase() !== 'UTF-8'))
      throw Error('请把日历导出为 UTF-8 纯文本');
    const value = unescapeText(f.value.trim());
    if (value.length > max) throw Error(name + ' 超长');
    return value;
  }
  const title = text('SUMMARY');
  if (!title) throw Error('缺少标题 SUMMARY');
  return {
    title,
    course: text('X-COURSE-NAME') || text('X-COURSE') || courseOf(title),
    kind: kindOf(title + ' ' + text('CATEGORIES')),
    location: text('LOCATION'),
    detail: text('DESCRIPTION', 500000),
  };
}

function changes(group: Group, start: Stamp, clock: Clock) {
  const slots = new Map<number, Entry[]>();
  for (const entry of group.changes) {
    const rec = field(entry, 'RECURRENCE-ID')!;
    if (rec.args.has('RANGE') || field(entry, 'RRULE') || field(entry, 'RDATE') || field(entry, 'EXDATE'))
      throw Error('不支持整段调课或调课内的二次重复规则');
    const id = clock.parse(rec, start.zone);
    if (id.dateOnly !== start.dateOnly) throw Error('调课日期与原课程的类型不符');
    const list = slots.get(id.at) ?? [];
    list.push(entry);
    slots.set(id.at, list);
  }
  return slots;
}

function asLocal(at: number, endAt: number) {
  const start = new Date(at),
    finish = new Date(endAt);
  const date = dayOf(start),
    time = hour(start),
    endDate = dayOf(finish),
    end = hour(finish);
  if (
    !/^\d{4}-/.test(date) ||
    !/^\d{4}-/.test(endDate) ||
    date + time >= endDate + end ||
    Date.parse(date + 'T' + time + ':00') !== at ||
    Date.parse(endDate + 'T' + end + ':00') !== endAt
  )
    throw Error('设备本地时间无法精确表示该区间，请核对夏令时与日期');
  return { date, time, end, ...(date === endDate ? {} : { endDate }) };
}

function expand(key: string, group: Group, clock: Clock, base: Date) {
  const master = choose(group.masters, clock.warn);
  if (raw(master, 'STATUS').toUpperCase() === 'CANCELLED') {
    clock.warn('已排除标记为取消的课程；不会删除已有日程。');
    return [];
  }
  const dtstart = field(master, 'DTSTART');
  if (!dtstart) throw Error('缺少开始时间 DTSTART');
  const original = clock.parse(dtstart);
  if (original.dateOnly) clock.warn('全天事项按当地零点到截止日零点处理，截止日不计入全天范围。');
  const span = duration(master, original, clock);
  const info = metadata(master);
  const slots = changes(group, original, clock);
  const series = field(master, 'RRULE') || field(master, 'RDATE') || slots.size ? uid() : undefined;
  const result: Activity[] = [];
  for (const planned of occurrences(master, original, clock, base)) {
    const group = slots.get(planned);
    slots.delete(planned);
    const change = group ? choose(group, clock.warn) : undefined;
    if (change && raw(change, 'STATUS').toUpperCase() === 'CANCELLED') {
      clock.warn('已排除明确取消的单次课程。');
      continue;
    }
    let at = planned,
      zone = original.zone,
      length = span,
      details = info;
    if (change) {
      const next = field(change, 'DTSTART');
      if (!next) throw Error('调整后的课程缺少 DTSTART');
      const start = clock.parse(next, original.zone);
      if (start.dateOnly !== original.dateOnly) throw Error('调课后的全天与定时类型不同');
      at = start.at;
      zone = start.zone;
      length = duration(change, start, clock, span);
      details = metadata(change, master);
      clock.warn('已按 RECURRENCE-ID 替换调课时段，请核对新时间与教室。');
    }
    // Keys must survive repeat imports, timezone changes and individual reschedules.
    // Preserve the source identity rather than an index in the expanded list.
    const origin = series ? new Date(clock.wallAt(planned, original.zone)).toISOString().slice(0, 16) : '';
    const externalId = 'ics:' + JSON.stringify([key, origin]);
    if (externalId.length > 2000) throw Error('外部标识过长');
    result.push({
      id: uid(),
      externalId,
      ...(series ? { series } : {}),
      ...details,
      ...asLocal(at, endOf(at, length, zone, clock)),
    });
  }
  if (slots.size) clock.warn('部分调课未匹配到本次展开的原课，已忽略，请核对例外日期。');
  return result;
}

function conflicts(events: Activity[], warn: Warn) {
  let latest: Activity | undefined,
    until = '',
    count = 0,
    example = '';
  for (const e of events) {
    if (latest && e.date + e.time < until) {
      count++;
      if (!example)
        example = e.date + ' ' + e.time + '，' + latest.title.slice(0, 40) + ' 与 ' + e.title.slice(0, 40);
    }
    const end = (e.endDate || e.date) + e.end;
    if (end > until) {
      latest = e;
      until = end;
    }
  }
  if (count)
    warn('课表内有 ' + count + ' 条日程与更早开始的日程冲突，例如 ' + example + '。请确认后再导入。');
}

/** Convert to a candidate list only. No persistence, no alarm registration. */
export function readIcs(text: string, base: Date = new Date()): Result {
  const notices = new Set<string>();
  const warn = (message: string) => {
    notices.add(message);
  };
  const events: Activity[] = [];
  const clock = new Clock(warn);
  try {
    if (!Number.isFinite(+base)) throw Error('请确认设备日期。');
    const groups = groupEntries(entries(text, warn), warn);
    let expandedText = 0;
    for (const [key, group] of groups) {
      // Count rejected as well as accepted recurrences: a small file can request
      // hundreds of thousands of expansions while yielding no valid events.
      if (clock.resolutions > 16000) throw Error('重复与时区规则过多，请按学期拆分后导入。');
      let list: Activity[];
      try {
        list = expand(key, group, clock, base);
      } catch (error) {
        const name = raw(group.masters[0] ?? group.changes[0], 'SUMMARY').slice(0, 50);
        warn('已跳过“' + (name || '未命名日程') + '”：' + (error as Error).message + '。');
        continue;
      }
      if (list.length + events.length > 4096) throw Error('展开后超过 4,096 条，请按学期拆分后重新导入。');
      for (const e of list)
        expandedText += e.title.length + e.course.length + e.location.length + e.detail.length;
      if (expandedText > 8000000) throw Error('展开后的说明文字过长，请精简描述或分批导入。');
      events.push(...list);
    }
  } catch (error) {
    return { events: [], warnings: [(error as Error).message] };
  }
  events.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  if (!events.length) warn('没有可预览的日程，请检查课表格式和起止时间。');
  conflicts(events, warn);
  const warnings = [...notices];
  if (warnings.length > 24)
    warnings.splice(
      22,
      warnings.length - 23,
      '另有 ' + (warnings.length - 23) + ' 类提示，请检查未导入的日程。',
    );
  return { events, warnings };
}
