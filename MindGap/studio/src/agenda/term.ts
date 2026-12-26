import { uid, type Activity, type Workspace } from '../core/model.ts';
import { asDate, atTime, dayOf, hour, isDay, overlaps, shift, weekdays } from '../core/time.ts';

export const cycles = ['每周', '单周', '双周'] as const;
export type Term = {
  monday: string;
  weekday: number; // Monday = 1
  first: number;
  last: number;
  cycle: (typeof cycles)[number];
  time: string;
  end: string;
};

// A single explicit range may prefill the optional editor. Never infer the
// school calendar, or convert a period number into a wall clock time.
export function termHint(raw: string) {
  const text = raw.normalize('NFKC').replace(/\s+/g, '');
  if (
    /取消|停课|调课|作废|暂缓|待定|延期|改期|单[、,]?双周|隔周|另行通知|cancelled|canceled|postponed|\d[、,]第?\d{1,2}[-–—~至到]/i.test(
      text,
    )
  )
    return;
  const ranges = [...text.matchAll(/(?<!\d)第?(\d{1,2})周?[-–—~至到]第?(\d{1,2})周/g)];
  if (ranges.length !== 1) return;
  const rest = text.replace(ranges[0][0], ' ');
  const days = [...rest.matchAll(/(?:周|星期|礼拜)([一二三四五六日天])/g)];
  const parity = rest.match(/[单双]周|\([单双]\)/g) || [];
  if (days.length !== 1 || parity.length > 1) return;
  if (
    /\d周|第[一二三四五六七八九十]+周|(?:周|星期|礼拜)[一二三四五六日天][、,和至到][一二三四五六日天]/.test(
      rest,
    )
  )
    return;
  const first = Number(ranges[0][1]),
    last = Number(ranges[0][2]);
  if (first < 1 || last > 52 || last < first) return;
  const weekday = weekdays.indexOf(days[0][1].replace('天', '日')) + 1;
  const cycle: Term['cycle'] = !parity[0] ? '每周' : parity[0].includes('单') ? '单周' : '双周';
  return { first, last, weekday, cycle };
}

export function termDates(term: Term) {
  const { monday, first, last, weekday, cycle, time, end } = term;
  if (!isDay(monday) || dayOf(asDate(monday)) !== monday || asDate(monday).getDay() !== 1)
    throw Error('请选择校历第 1 周的周一。');
  if (![first, last, weekday].every(Number.isInteger) || first < 1 || first > last || last > 52)
    throw Error('周次应在 1–52 之间，结束周不能早于起始周。');
  if (weekday < 1 || weekday > 7 || !cycles.includes(cycle)) throw Error('请选择上课日和上课周次。');
  if (![time, end].every((v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v)) || end <= time)
    throw Error('请填写同一天的上课和下课时间，下课应晚于上课。');
  const dates = [];
  for (let week = first; week <= last; week++) {
    if ((cycle === '单周' && week % 2 === 0) || (cycle === '双周' && week % 2 === 1)) continue;
    const date = shift(monday, (week - 1) * 7 + weekday - 1);
    if (!isDay(date) || asDate(date).getDay() !== weekday % 7)
      throw Error('第 ' + week + ' 周的日期无效，请检查校历。');
    dates.push({ week, date });
  }
  if (!dates.length) throw Error('所选范围没有' + cycle + '，请调整周次。');
  return dates;
}

const normalized = (title: string) => title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

export function termPreview(term: Term, draft: Activity, existing: Activity[]) {
  const dates = termDates(term);
  const title = normalized(draft.title);
  const relevant = existing.filter(
    (e) => e.date <= dates.at(-1)!.date && (e.endDate || e.date) >= dates[0].date,
  );
  return dates.map(({ week, date }) => {
    const { time, end } = term;
    const item = { ...draft, id: '', date, time, end, endDate: undefined };
    let reason = '';
    if ([time, end].some((t) => hour(new Date(atTime(date, t))) !== t)) reason = '本地时区无此钟点';
    else {
      const daily = relevant.filter((e) => e.date <= date && (e.endDate || e.date) >= date);
      if (
        daily.some(
          (e) =>
            e.date === date &&
            e.time === time &&
            (e.endDate || date) === date &&
            e.end === end &&
            normalized(e.title) === title,
        )
      )
        reason = '已安排';
      else {
        const conflict = daily.find((e) => overlaps(e, item));
        if (conflict) reason = '冲突 · ' + conflict.title;
      }
    }
    return { week, date, reason };
  });
}

/** Revalidate the exact selection against the current workspace before the
 * single update. Never add a newly free date that wasn't checked. */
export function confirmedTerm(term: Term, draft: Activity, selected: string[], w: Workspace) {
  if (!selected.length) throw Error('请至少保留一次上课日期。');
  if (!draft.title.trim()) throw Error('请填写标题。');
  if (draft.lesson && !w.lessons.some((l) => l.id === draft.lesson))
    throw Error('关联课堂已移除，请返回重新选择。');
  const chosen = termPreview(term, draft, w.events).filter((r) => selected.includes(r.date) && !r.reason);
  if (chosen.length !== selected.length) throw Error('日程已变化，请返回重新核对上课日期。');
  if (w.events.length + chosen.length > 100000) throw Error('日程数量已达上限，请先整理已有日程。');
  const series = chosen.length > 1 ? uid() : undefined;
  return chosen.map(({ date }): Activity => ({
    ...draft,
    id: uid(),
    series,
    date,
    time: term.time,
    end: term.end,
    endDate: undefined,
  }));
}
