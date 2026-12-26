/** The reader intentionally accepts a bounded campus subset of RFC 5545. */
export type Warn = (message: string) => void;
export type Field = { name: string; value: string; args: Map<string, string> };
export type Entry = Map<string, Field[]>;
export const field = (entry: Entry, name: string) => entry.get(name)?.[0];
export const raw = (entry: Entry, name: string) => field(entry, name)?.value.trim() ?? '';
export const unescapeText = (s: string) => s.replace(/\\([nN,;\\])/g, (_, c) => (/n/i.test(c) ? '\n' : c));

function property(line: string): Field {
  let quoted = false,
    start = 0;
  const tokens: string[] = [];
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') quoted = !quoted;
    if (quoted || (char !== ':' && char !== ';')) continue;
    tokens.push(line.slice(start, i).trim());
    start = i + 1;
    if (tokens.length > 50) break;
    if (char === ':') {
      const name = tokens.shift()!.toUpperCase();
      const args = new Map<string, string>();
      for (const token of tokens) {
        const equals = token.indexOf('=');
        if (equals < 1) throw Error('属性参数无效');
        args.set(token.slice(0, equals).toUpperCase(), token.slice(equals + 1).replace(/^"(.*)"$/, '$1'));
      }
      return { name, args, value: line.slice(start) };
    }
  }
  throw Error('内容行缺少分隔符');
}

const single = /^(?:UID|DTSTART|DTEND|DURATION|RECURRENCE-ID|RRULE|SEQUENCE|STATUS)$/;
export function entries(text: string, warn: Warn) {
  const limit = 5 * 1024 * 1024;
  if (text.length > limit || new TextEncoder().encode(text).length > limit)
    throw Error('日历超过 5 MiB，请分学期导入。');
  if (/[\u0000\ufffd]/.test(text)) throw Error('日历中有无法解码的字符，请重新导出 UTF-8 文件。');
  const lines = text
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n', 50001);
  if (lines.length > 50000) throw Error('课表超过 50,000 行，请只导出本学期课程。');
  const result: Entry[] = [];
  const stack: string[] = [];
  let root = false,
    broken = false,
    entry: Entry | undefined;
  for (const line of lines) {
    if (!line.trim()) continue;
    if (line.length > 100000) throw Error('日历单行内容过长，请检查文件。');
    const block = /^(BEGIN|END):([A-Z0-9_-]+)\s*$/i.exec(line);
    if (block) {
      const name = block[2].toUpperCase();
      if (block[1].toUpperCase() === 'BEGIN') {
        if (stack.length === 0) {
          if (root || name !== 'VCALENDAR') throw Error('请每次提供一个完整的 VCALENDAR 日历。');
          root = true;
        } else if (name === 'VEVENT') {
          if (stack.length !== 1) throw Error('VEVENT 嵌套位置不正确。');
          entry = new Map();
          broken = false;
        } else if (name === 'VTIMEZONE') warn('时区按设备的时区数据库换算，不读取内嵌 VTIMEZONE 规则。');
        else if (name === 'VALARM') warn('已忽略原日历的闹钟，请使用知隙的提醒设置。');
        else if (stack.length === 1) warn('仅导入 VEVENT 日程，已忽略 ' + name.slice(0, 40) + '。');
        stack.push(name);
      } else {
        if (stack.pop() !== name) throw Error('日历组件没有正确闭合，请重新导出。');
        if (name === 'VEVENT' && entry) {
          if (!broken) result.push(entry);
          entry = undefined;
          if (result.length > 1500) throw Error('源日程超过 1,500 条，请按学期分批导入。');
        }
      }
      continue;
    }
    if (stack.length === 1 && /^METHOD:CANCEL\s*$/i.test(line))
      throw Error('这是取消通知，不会新增或删除本地日程。');
    if (!entry || stack.length !== 2) continue;
    try {
      const f = property(line);
      if (f.name === 'EXRULE') throw Error('不支持 EXRULE 排除规则');
      const values = entry.get(f.name) ?? [];
      if (values.length && single.test(f.name)) throw Error('重复的 ' + f.name + ' 字段');
      values.push(f);
      entry.set(f.name, values);
    } catch (error) {
      broken = true;
      warn('已跳过一条不完整日程：' + (error as Error).message + '。');
    }
  }
  if (!root || stack.length) throw Error('未找到完整的 VCALENDAR，请选择 UTF-8 编码的 .ics 课表。');
  return result;
}

export const DAY = 86400000;
export type Stamp = { wall: number; zone: string; dateOnly: boolean; at: number };
const aliases = new Map([
  ['China Standard Time', 'Asia/Shanghai'],
  ['W. Europe Standard Time', 'Europe/Berlin'],
  ['Pacific Standard Time', 'America/Los_Angeles'],
  ['Eastern Standard Time', 'America/New_York'],
  ['GMT', 'UTC'],
]);

/**
 * wall encodes a *calendar reading* in UTC fields, never an instant. Weekly
 * recurrence advances wall days first, then resolves each in the source zone.
 */
export class Clock {
  local = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  formats = new Map<string, Intl.DateTimeFormat>();
  resolutions = 0;
  warn: Warn;
  constructor(warn: Warn) {
    this.warn = warn;
  }

  private formatter(zone: string) {
    let fmt = this.formats.get(zone);
    if (!fmt) {
      if (this.formats.size >= 48) throw Error('时区种类过多');
      try {
        fmt = new Intl.DateTimeFormat('en-GB', {
          timeZone: zone,
          hourCycle: 'h23',
          year: 'numeric',
          month: 'numeric',
          day: 'numeric',
          hour: 'numeric',
          minute: 'numeric',
          second: 'numeric',
        });
      } catch {
        throw Error('无法识别时区 ' + zone.slice(0, 80));
      }
      this.formats.set(zone, fmt);
    }
    return fmt;
  }

  wallAt(at: number, zone: string) {
    if (zone === 'UTC') return at;
    const parts = Object.fromEntries(
      this.formatter(zone)
        .formatToParts(at)
        .map((p) => [p.type, Number(p.value)]),
    );
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  }

  instant(wall: number, zone: string) {
    this.resolutions++;
    if (zone === 'UTC') return wall;
    const offsets = new Set([wall - DAY, wall + DAY].map((t) => this.wallAt(t, zone) - t));
    const choices = [...offsets].map((o) => wall - o).filter((t) => this.wallAt(t, zone) === wall);
    if (!choices.length)
      throw Error('时区切换导致 ' + new Date(wall).toISOString().slice(0, 16) + ' 在 ' + zone + ' 不存在');
    if (choices.length > 1) this.warn('遇到夏令时回拨，重复钟点按第一次出现换算，请核对。');
    return Math.min(...choices);
  }

  parse(f: Field, inherit?: string): Stamp {
    const raw = f.value.trim().toUpperCase();
    const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(raw);
    if (!match) throw Error(f.name + ' 的日期或时间格式无效');
    const [, y, m, d, hh = '00', mm = '00', ss = '00', z] = match;
    const dateOnly = !match[4];
    const type = f.args.get('VALUE')?.toUpperCase();
    if (type && type !== (dateOnly ? 'DATE' : 'DATE-TIME')) throw Error(f.name + ' 的 VALUE 类型不受支持');
    if (ss !== '00' && f.name !== 'UNTIL') throw Error(f.name + ' 精确到秒，当前日程只支持整分钟');
    const wall = Date.UTC(+y, +m - 1, +d, +hh, +mm, +ss);
    const date = new Date(wall);
    if (
      +y < 1900 ||
      date.getUTCFullYear() !== +y ||
      date.getUTCMonth() !== +m - 1 ||
      date.getUTCDate() !== +d ||
      +hh > 23 ||
      +mm > 59 ||
      +ss > 59
    )
      throw Error(f.name + ' 日期或时间超出范围');
    const tzid = f.args
      .get('TZID')
      ?.trim()
      .replace(/^\/(?:freeassociation\.sourceforge\.net\/)?/, '');
    if (tzid && (dateOnly || z)) throw Error(f.name + ' 包含冲突的时区标记');
    const zone = z
      ? 'UTC'
      : dateOnly
        ? this.local
        : tzid
          ? (aliases.get(tzid) ?? tzid)
          : inherit || this.local;
    const at = this.instant(wall, zone);
    if (!z && !tzid && !dateOnly && !inherit)
      this.warn('没有时区标记的钟点按设备本地时间（' + this.local + '）处理。');
    else if (!z && !tzid && inherit && inherit !== this.local && !dateOnly)
      this.warn('部分结束或例外时间未标时区，沿用该课的开始时区。');
    if (zone !== this.local && f.name !== 'UNTIL')
      this.warn('已将 ' + zone.slice(0, 80) + ' 时间换算为设备时区 ' + this.local + '，请核对日期。');
    return { wall, zone, dateOnly, at };
  }
}
