import { dayOf, pad, shift, asDate } from '../core/time.ts';

type Context = {
  draft: { date?: string; time?: string; end?: string; endDate?: string };
  warnings: string[];
  evidence: string[];
};
const digits = '零一二三四五六七八九';
const number = '[0-9零〇一二两三四五六七八九十]{1,3}';

function numeric(token: string) {
  if (/^\d+$/.test(token)) return Number(token);
  const raw = token.replaceAll('〇', '零').replaceAll('两', '二');
  const parts = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/.exec(raw);
  if (parts)
    return (parts[1] ? digits.indexOf(parts[1]) : 1) * 10 + (parts[2] ? digits.indexOf(parts[2]) : 0);
  if (!/^[零一二三四五六七八九]+$/.test(raw)) return NaN;
  return Number([...raw].map((c) => digits.indexOf(c)).join(''));
}

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const monthName =
  '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const weekday = (date: string) => (asDate(date).getDay() + 6) % 7;
const weekdayPattern =
  /(下下|下|本|这|每)?(?:周|星期|礼拜)\s*([一二三四五六日天1-7])|\b(?:(next|this|every)\s+)?(Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)\b/gi;

// Replace only matched date fragments, so room numbers and periods remain separate.
export function dates(text: string, base: Date, { draft, warnings, evidence }: Context) {
  const today = dayOf(base);
  const found = new Set<string>();
  let invalid = false;
  function add(raw: string, date: string) {
    found.add(date);
    evidence.push(raw.trim() + ' → ' + date);
    return ' ';
  }
  function calendar(raw: string, y: string | undefined, m: string, d: string) {
    const month = months.indexOf(m.slice(0, 3).toLowerCase()) + 1 || numeric(m);
    const suffix = '-' + pad(month) + '-' + pad(numeric(d));
    let year = y ? numeric(y) : base.getFullYear();
    if (!y && year + suffix < today) year++;
    const day = year + suffix;
    if (!(year >= 1900 && year <= 9999) || dayOf(asDate(day)) !== day) {
      invalid = true;
      warnings.push('日期“' + raw.trim() + '”无效，请核对原通知。');
      return ' ';
    }
    if (!y) warnings.push('未写年份，暂按 ' + year + ' 年，请核对。');
    return add(raw, day);
  }
  text = text
    .replace(/(?<!\d)(\d{4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})(?!\d)/g, calendar)
    .replace(/(?<!\d)\d{1,3}年(?=\s*\d{1,2}月)/g, () => {
      invalid = true;
      warnings.push('公历年份不足四位，请核对。');
      return ' ';
    })
    .replace(
      new RegExp(
        '(?:([0-9零〇一二三四五六七八九]{4})\\s*年\\s*)?(' +
          number +
          ')\\s*月\\s*(' +
          number +
          ')\\s*(?:日|号|(?=\\D|$))',
        'g',
      ),
      calendar,
    )
    .replace(
      new RegExp('\\b(' + monthName + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b', 'gi'),
      (raw, m, d, y) => calendar(raw, y, m, d),
    )
    .replace(
      new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(' + monthName + ')\\.?(?:,?\\s+(\\d{4}))?\\b', 'gi'),
      (raw, d, m, y) => calendar(raw, y, m, d),
    )
    .replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{4}\b/g, (raw) => {
      invalid = true;
      warnings.push('“' + raw + '”的月、日顺序不明确，请手动填写。');
      return ' ';
    })
    .replace(/大后天|后天|明天|今天|今日|明日|明(?=[早晚])|今(?=[早晚])|\b(?:today|tomorrow)\b/gi, (raw) => {
      const delta = raw === '大后天' ? 3 : raw === '后天' ? 2 : /^明|tomorrow/i.test(raw) ? 1 : 0;
      return add(raw, shift(today, delta));
    });

  const hasDate = found.size > 0;
  text = text.replace(
    /(?:第\s*)?[0-9一二三四五六七八九十]{1,3}(?:\s*[-至到、,~—–]\s*(?:第\s*)?[0-9一二三四五六七八九十]{1,3}){0,12}\s*周(?:\s*\(\s*[单双]周?\s*\))?|单双周|单周|双周/g,
    () => {
      if (!hasDate) {
        invalid = true;
        warnings.push('学期周次需要校历才能定位，请核对上课日期。');
      }
      return ' ';
    },
  );
  text = text.replace(weekdayPattern, (raw, prefix, cn, engPrefix, en) => {
    if (invalid) return ' ';
    const week = prefix || engPrefix?.toLowerCase() || '';
    const index = cn
      ? ('一二三四五六日'.indexOf(cn === '天' ? '日' : cn) + 1 || Number(cn)) - 1
      : days.indexOf(en.slice(0, 3).toLowerCase());
    if (week === '每' || week === 'every') {
      invalid = true;
      warnings.push('这是重复课，需确认起止周与放假安排，未自动选择某一天。');
    } else if (!week && hasDate) {
      if ([...found].some((day) => weekday(day) !== index)) {
        invalid = true;
        warnings.push('日期与“' + raw + '”不符，请核对。');
      }
    } else {
      const delta = index - weekday(today);
      const offset = !week
        ? (delta + 7) % 7
        : delta + (/下下/.test(week) ? 14 : /下|next/.test(week) ? 7 : 0);
      if (!week) warnings.push('未写哪一周，暂按从今天起最近的“' + raw + '”。');
      add(raw, shift(today, offset));
    }
    return ' ';
  });
  if (found.size > 1) warnings.push('发现多个日期，请拆成单条通知或选择实际日期。');
  else if (!invalid && found.size === 1) {
    draft.date = [...found][0];
    if (draft.date < today) warnings.push('该日期早于今天，请核对。');
  } else if (!invalid) warnings.push('没有明确日期，请手动填写。');
  return text;
}

const part = '凌晨|上午|早上|早晨|中午|下午|傍晚|晚上|夜间|早|晚';
const quarter = new Map([
  ['整', 0],
  ['一刻', 15],
  ['半', 30],
  ['三刻', 45],
]);
const separator = '(?:-|~|–|—+|至|到|\\bto\\b|\\buntil\\b)';
const clock = new RegExp(
  '(?<![0-9零〇一二三四五六七八九十])(?:(' +
    part +
    ')[ \\t]*)?(' +
    number +
    ')' +
    '(?:[ \\t]*:[ \\t]*(\\d{2})(?!\\d)|[ \\t]*[点时](?:[ \\t]*(半|一刻|三刻|整|' +
    number +
    '[ \\t]*分?))?|(?=[ \\t]*[ap]\\.?m\\.?\\b)|' +
    '(?=\\s*' +
    separator +
    '\\s*' +
    number +
    '\\s*(?:[点时]|[ap]\\.?m\\b)))' +
    '(?:[ \\t]*([ap])\\.?m\\.?\\b)?',
  'gi',
);
const span = new RegExp('^\\s*' + separator + '\\s*(次日|翌日|the next day)?\\s*$', 'i');
type Match = {
  raw: string;
  start: number;
  stop: number;
  h: number;
  m: number;
  period: string;
  colon: boolean;
};

function timeOf(match: Match, shared: string) {
  const { m, colon } = match;
  let h = match.h;
  let period = match.period || shared;
  if (!Number.isInteger(h) || !Number.isInteger(m) || h > 23 || m > 59) return;
  if (period === '中午' && h === 11) period = '';
  if (period === 'a' || period === 'p') {
    if (h < 1 || h > 12) return;
    h = (h % 12) + (period === 'p' ? 12 : 0);
  } else if (/下午|中午|晚|夜/.test(period)) {
    if (h === 0 || (period === '下午' && h === 12)) return;
    if (h < 12) h += 12;
    if ((period === '中午' && h > 13) || (/晚|夜/.test(period) && h < 17)) return;
  } else if (period) {
    if (period === '凌晨' && h === 12) h = 0;
    else if (h >= 12) return;
  } else if (!colon && h >= 1 && h <= 7) return;
  return pad(h) + ':' + pad(m);
}

export function times(text: string, { draft, warnings, evidence }: Context) {
  const periods =
    /(?:第\s*)?[0-9一二三四五六七八九十]{1,3}(?:\s*[-至到、,~—–]\s*[0-9一二三四五六七八九十]{1,3}){0,12}\s*(?:节|课时)/g;
  const hasPeriods = periods.test(text);
  text = text.replace(periods, ' ');
  const matches: Match[] = [];
  for (const m of text.matchAll(clock)) {
    const minute = m[4]?.trim().replace(/分$/, '').trim() || '整';
    const minutes = m[3] ? Number(m[3]) : (quarter.get(minute) ?? numeric(minute));
    matches.push({
      raw: m[0],
      start: m.index,
      stop: m.index + m[0].length,
      h: numeric(m[2]),
      m: minutes,
      period: m[5]?.toLowerCase() || m[1] || '',
      colon: !!m[3],
    });
    if (matches.length > 2) break;
  }
  let rest = text.replace(clock, ' ');
  if (/[0-9OolI]{1,2}[ \t]*:[ \t]*[0-9OolI]{1,3}/.test(rest)) {
    warnings.push('有钟点格式不完整，或 OCR 混淆了数字与字母，请核对原图。');
    return rest.replace(/[0-9OolI]{1,2}[ \t]*:[ \t]*[0-9OolI]{1,3}/g, ' ');
  }
  if (!matches.length) {
    warnings.push(
      hasPeriods
        ? '只有节次，不能据此推算钟点，请按学校作息填写起止时间。'
        : '没有明确钟点，请填写开始和结束时间。',
    );
    return rest;
  }
  const [a, b] = matches;
  const between = b ? text.slice(a.stop, b.start) : '';
  const join = span.exec(between.replace(/^\s*[,;]?\s*(?:结束(?:时间)?|end(?:\s+time)?)\s*:\s*$/i, '至'));
  if (matches.length > 2 || (b && (!join || !between.trim())) || /\d:\d{2}:\d/.test(text)) {
    warnings.push('存在多个钟点或时间格式不明确，请核对实际起止时间。');
    return rest;
  }
  if (b) rest = text.slice(0, a.start) + ' ' + text.slice(b.stop);
  const nextDay = !!join?.[1];
  const time = timeOf(a, b && !nextDay && /^[ap]$/.test(b.period) && a.h <= b.h ? b.period : '');
  if (!time) {
    warnings.push('“' + a.raw + '”的时间无效或缺少上下午，请核对。');
    return rest;
  }
  draft.time = time;
  evidence.push(a.raw + ' → ' + time);
  if (!b) {
    warnings.push('未找到结束时间，请补全。');
    return rest;
  }
  const end = timeOf(b, !nextDay && b.h <= 12 && a.h <= b.h ? a.period : '');
  if (!end || (!nextDay && end <= time) || (nextDay && !draft.date)) {
    warnings.push('结束时间不明确或早于开始时间，请核对是否跨天。');
    return rest;
  }
  draft.end = end;
  if (nextDay && draft.date) draft.endDate = shift(draft.date, 1);
  evidence.push(b.raw + ' → ' + (nextDay ? '次日 ' : '') + end);
  return rest;
}
