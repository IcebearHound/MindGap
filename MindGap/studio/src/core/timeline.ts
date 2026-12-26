import { align, type AlignedAnchor } from '../alignment/index.ts';
import type { Anchor, Lesson, Note, Cue } from './model.ts';
import { clamp } from './time.ts';

// The directory is indexed by page, the player by time. A lecturer can
// show the same page several times, or never show it at all.
export type PageRow = AlignedAnchor & { unseen?: boolean; count?: number };
export type Interval = AlignedAnchor & { page: number; index: number };
type Index = Pick<Lesson, 'cues' | 'anchors' | 'projection' | 'duration'> & {
  rows: PageRow[];
  track: Interval[];
  byPage: Interval[][];
};
const cache = new WeakMap<Lesson['slides'], Index>();
function build(l: Lesson): Index {
  const known = cache.get(l.slides);
  if (
    known &&
    known.cues === l.cues &&
    known.anchors === l.anchors &&
    known.projection === l.projection &&
    known.duration === l.duration
  )
    return known;
  const { cues, anchors, duration, projection } = l;
  let rows: PageRow[], track: Interval[], byPage: Interval[][];
  if (projection) {
    track = projection.map(({ page, start }, index) => ({
      page,
      index,
      start,
      end: projection[index + 1]?.start ?? duration,
      method: 'manual',
      confidence: 1,
      reason: '按实际翻页轨迹定位，不会被语音识别覆盖。',
    }));
    byPage = l.slides.map(() => []);
    for (const r of track) byPage[r.page].push(r);
    rows = byPage.map((v) =>
      v.length
        ? { ...v[0], count: v.length }
        : {
            unseen: true,
            count: 0,
            start: 0,
            end: 0,
            method: 'estimate',
            confidence: 0,
            reason: '这页没有翻页记录，可在轨迹里补充。',
          },
    );
  } else {
    rows = align(l.slides, cues, { duration, anchors });
    track = rows.map((r, page) => ({ ...r, index: page, page }));
    byPage = track.map((r) => [r]);
  }
  const result = { cues, anchors, duration, projection, rows, track, byPage };
  cache.set(l.slides, result);
  return result;
}
export const timeline = (l: Lesson) => build(l).rows;
export const chronology = (l: Lesson) => build(l).track;
export const segmentsOf = (l: Lesson, page: number) => build(l).byPage[page] ?? [];
export function segmentAt(l: Lesson, t: number) {
  const time = clamp(t, 0, l.duration);
  const rows = chronology(l);
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const i = (lo + hi) >>> 1;
    if (rows[i].start <= time) lo = i + 1;
    else hi = i;
  }
  return rows[Math.max(0, lo - 1)];
}
export const pageAt = (l: Lesson, t: number) => segmentAt(l, t).page;
export function intervalFor(l: Lesson, page: number, t: number) {
  const current = segmentAt(l, t);
  return current.page === page ? current : segmentsOf(l, page).at(0);
}
export const pageOf = (l: Lesson, n: Note) => n.pinnedPage ?? pageAt(l, n.time);
export const notesAt = (l: Lesson, page: number) =>
  l.notes.filter((n) => pageOf(l, n) === page).sort((a, b) => a.time - b.time);
export function cuesAt(l: Lesson, page: number) {
  const intervals = segmentsOf(l, page);
  if (!intervals.length) return [];
  let k = 0;
  const result: Cue[] = [];
  for (const c of l.cues) {
    while (k < intervals.length && c.start >= intervals[k].end) k++;
    const r = intervals[k];
    if (!r) break;
    if (r.index === 0 || c.end > r.start || c.start >= r.start) result.push(c);
  }
  return result;
}
export const originLabel = (a: Anchor & { unseen?: boolean; count?: number }) =>
  a.unseen
    ? '未翻到'
    : a.count
      ? a.count > 1
        ? a.count + ' 段录音'
        : '翻页轨迹'
      : a.method === 'manual'
        ? '固定起点'
        : a.method === 'estimate'
          ? '按时长估算'
          : a.confidence < 0.55
            ? '弱匹配'
            : '文字匹配';

export function anchorAt(l: Lesson, i: number, start?: number) {
  if (l.projection) throw Error('请在翻页轨迹中调整这段录音。');
  const anchors = { ...l.anchors };
  if (start == null) delete anchors[i];
  else {
    if (!Number.isFinite(start) || start < 0 || start >= l.duration)
      throw new Error('页码起点必须在录音范围内。');
    anchors[i] = start;
  }
  const rows = timeline({ ...l, anchors });
  if (rows.some((x) => x.start >= x.end)) throw new Error('相邻两页的时间有重叠，请重新设置起点。');
  return anchors;
}
export function normalizeCues(cues: Cue[], duration?: number) {
  if (!cues.length) throw new Error('没有可用的语句，请检查录音或字幕。');
  const result = cues.map((c) => ({ ...c })).sort((a, b) => a.start - b.start);
  const length = duration ?? Math.max(...result.slice(-10).map((c) => c.end), result.at(-1)!.start + 2);
  for (const [i, c] of result.entries()) {
    if (
      !Number.isFinite(c.start) ||
      !Number.isFinite(c.end) ||
      c.start < 0 ||
      c.end < c.start ||
      c.start >= length
    )
      throw new Error('转写时间超出范围，请核对是否为本课录音。');
    c.end = Math.min(c.end > c.start ? c.end : (result[i + 1]?.start ?? length), length);
  }
  return result;
}
