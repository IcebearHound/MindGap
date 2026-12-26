import type { Anchor, Cue, Slide } from '../core/model.ts';
import { indexPages, relative, strength, supports, type Index } from './evidence.ts';
export { suggestPhoto } from './evidence.ts';

export type AlignedAnchor = Anchor & { reason: string; evidenceAt?: number };
type Start = Omit<AlignedAnchor, 'end'>;
type Peak = { cue: number; weight: number; confidence: number };
type Link = { page: number; cue: number; score: number; peak: Peak; prev?: Link };
type Options = { duration?: number; anchors?: Record<string, number> };
const conflict = '时间校正与相邻页或录音时长冲突，请按页序调整。';
const lookback = 3,
  horizon = 12,
  pause = 3;

// Prefix maxima over page numbers. Only promising text overlaps enter this
// sparse chain. Descending page updates prohibit reusing one utterance.
function chain(index: Index, cues: Cue[], begin: number, end: number, lo: number, hi: number) {
  const tree = new Array<Link | undefined>(hi - lo + 1);
  const recent = new Array<Peak | undefined>(hi - lo);
  let afterPause = begin;
  function prefix(exclusive: number) {
    let best: Link | undefined;
    for (let i = exclusive - lo; i > 0; i -= i & -i) {
      const link = tree[i];
      if (link && (!best || link.score > best.score)) best = link;
    }
    return best;
  }
  for (let cue = begin; cue < end; cue++) {
    const timed = cues[cue];
    if (cue > begin && timed.start - cues[cue - 1].end > pause) afterPause = cue;
    const ranked = index.search(timed.text);
    const candidates = ranked
      .filter((h) => h.page >= lo && h.page < hi && (!h.page || timed.start > 0) && supports(h))
      .slice(0, 8)
      .sort((a, b) => b.page - a.page);
    for (const hit of candidates) {
      const margin = relative(hit, ranked);
      if ((margin < 0.05 && !hit.unique) || margin < -0.65) continue;
      const prev = prefix(hit.page);
      const certainty = strength(hit, margin);
      const weight = Math.log1p(hit.mass) * certainty;
      // Prefer a cluster of explanations over a lone early preview. Never
      // count a cue that lies on the far side of a pause or another peak.
      const prior = recent[hit.page - lo];
      const support =
        prior &&
        prior.cue >= afterPause &&
        prior.cue > (prev?.cue ?? -1) &&
        cue - prior.cue <= lookback &&
        timed.start - cues[prior.cue].start <= horizon
          ? Math.min(weight, prior.weight) * 0.25
          : 0;
      const current = { cue, weight, confidence: certainty };
      recent[hit.page - lo] = current;
      // The weaker cue confirms an explanation, not a later slide start.
      const peak = support && prior && prior.weight > weight ? prior : current;
      const score = (prev?.score ?? 0) + peak.weight + support;
      const link = { page: hit.page, cue, score, peak, prev };
      for (let i = hit.page - lo + 1; i < tree.length; i += i & -i) {
        if ((tree[i]?.score ?? 0) >= score) break;
        tree[i] = link;
      }
    }
  }
  return prefix(hi);
}

// The best-matching sentence usually explains the slide, rather than
// announcing it. Walk back to the earliest nearby *supported* onset without
// crossing the preceding peak, a manual boundary, or a long silence.
function onset(index: Index, cues: Cue[], begin: number, link: Link): Start {
  const {
    page,
    peak: { cue },
    prev,
  } = link;
  const peak = cues[cue];
  let start = cue,
    confidence = link.peak.confidence;
  const floor = Math.max(begin, cue - lookback, prev ? prev.cue + 1 : 0);
  for (let i = cue - 1; i >= floor; i--) {
    const current = cues[i];
    if (peak.start - current.start > horizon || cues[i + 1].start - current.end > pause) break;
    if (page && current.start === 0) continue;
    const ranked = index.search(current.text);
    const hit = ranked.find((h) => h.page === page);
    if (!hit || !supports(hit)) continue;
    const margin = relative(hit, ranked);
    if (margin < -0.65 || (margin < 0 && !hit.unique && hit.heading < 0.48)) continue;
    start = i;
    confidence = Math.min(link.peak.confidence, strength(hit, margin) + 0.12, hit.count === 1 ? 0.53 : 0.95);
  }
  const first = cues[start];
  const quote = index.quote(page, first.text, start === cue ? 2 : 1);
  const corroboration = start !== cue ? index.quote(page, peak.text, 1) : '';
  const reason =
    '转写与本页共有' + quote + (corroboration && quote !== corroboration ? '，随后提到' + corroboration : '');
  return { start: first.start, confidence, method: 'text', reason, evidenceAt: peak.start };
}

function prepare(cues: Cue[]) {
  const maxChars = Math.max(64, Math.min(2048, Math.floor(6000000 / Math.max(1, cues.length))));
  const ordered: Cue[] = [];
  let tail = 0;
  for (const item of [...cues].sort((a, b) => a.start - b.start)) {
    const { start } = item,
      end = item.end ?? start;
    if (!Number.isFinite(start) || start < 0 || !Number.isFinite(end) || end < start)
      throw new Error('转写中有无效时间。');
    tail = Math.max(tail, end);
    const last = ordered.at(-1);
    if (last?.start === start) {
      last.text = (last.text + ' ' + item.text.slice(0, maxChars)).slice(0, maxChars);
      last.end = Math.max(last.end, end);
    } else ordered.push({ start, end, text: item.text.slice(0, maxChars) });
  }
  if (ordered.at(-1)?.start === tail) tail++;
  return { ordered, tail };
}

const estimate = (start: number): Start => ({
  start,
  confidence: 0,
  method: 'estimate',
  reason: '缺少可区分的转写，按相邻时间等分',
});

export function align(slides: Slide[], cues: Cue[] = [], options: Options = {}): AlignedAnchor[] {
  const n = slides.length;
  if (!n) return [];
  const { ordered, tail } = prepare(cues);
  const starts = new Array<Start>(n + 1);
  let lastPin = -1;
  for (const [key, time] of Object.entries(options.anchors ?? {})) {
    const page = Number(key);
    if (
      !Number.isInteger(page) ||
      page < 0 ||
      page >= n ||
      !Number.isFinite(time) ||
      time < 0 ||
      String(page) !== key
    )
      throw new Error('请检查校正页码和时间。');
    if (time <= lastPin || (page > 0 && time === 0)) throw new Error(conflict);
    starts[page] = { start: time, confidence: 1, method: 'manual', reason: '已手动固定页首' };
    lastPin = time;
  }
  const supplied = options.duration ?? 0;
  const duration = supplied === 0 ? Math.max(tail, lastPin + 1) || n * 60 : supplied;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('请检查录音时长。');
  if (lastPin >= duration) throw new Error(conflict);
  starts[n] = estimate(duration);

  let index: Index | undefined;
  let left = -1,
    begin = 0;
  for (let right = 0; right <= n; right++) {
    if (!starts[right]) continue;
    let end = begin;
    while (end < ordered.length && ordered[end].start < starts[right].start) end++;
    if (right > left + 1 && end > begin) {
      index ??= indexPages(slides);
      for (let link = chain(index, ordered, begin, end, left + 1, right); link; link = link.prev) {
        starts[link.page] = onset(index, ordered, begin, link);
      }
    }
    left = right;
    begin = end;
    while (begin < ordered.length && ordered[begin].start === starts[right].start) begin++;
  }
  if (!starts[0] || (starts[0].method === 'text' && starts[0].start > 0)) {
    starts[0] = { ...estimate(0), reason: '未固定开场，从录音起点开始' };
  }
  let from = 0;
  for (let i = 1; i <= n; i++) {
    if (!starts[i]) continue;
    const step = (starts[i].start - starts[from].start) / (i - from);
    for (let j = from + 1; j < i; j++) starts[j] = estimate(starts[from].start + (j - from) * step);
    from = i;
  }
  return starts.slice(0, n).map((row, i) => ({ ...row, end: starts[i + 1].start }));
}
