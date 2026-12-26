import type { Anchor, Cue, Slide } from '../core/model.ts';
import { indexPages, relative, strength, supports, type Index } from './evidence.ts';
export { suggestPhoto } from './evidence.ts';

export type AlignedAnchor = Anchor & { reason: string; evidenceAt?: number };
type Start = Omit<AlignedAnchor, 'end'>;
type Peak = { cue: number; weight: number; confidence: number; from?: number };
type Link = { page: number; cue: number; score: number; peak: Peak; prev?: Link };
type Options = { duration?: number; anchors?: Record<string, number> };
const conflict = '时间校正与相邻页或录音时长冲突，请按页序调整。';
const lookback = 3,
  horizon = 12,
  pause = 3;

// A promise to cover a topic and an example used in passing are not evidence
// of a page change. An example can still open a *corroborated* explanation.
const preview =
  /(?:(?:一会儿?|待会儿?|稍后|等下).{0,5}|(?:后面|以后|下(?:节课|次|一页)).{0,5}(?:再|会|要))(?:讲|看|说|介绍|讨论|展开|学习)|(?:留到|放到).{0,8}再|先不(?:讲|展开|讨论)|^先?(?:预告|回顾一下)/;
const example = /^(?:举个?例子|举例来说|例如|比如|打个比方)/;
const setup =
  /^(?:请|大家|同学们|我们|接下来|下面)?(?:先(?:在.{1,6}上)?[画写抄列]|(?:先|还是)?(?:拿出|取出|准备好|备好))/;
const question = /^(?:这里|刚才)?有(?:人|[位个]?同学)问/;
const transition = /^(?:(?:现在|下面|接下来)(?:我们)?来?(?:看|做|讲|讨论|试试)|请?翻到|换一?个例子)/;

// A long SRT cue may also contain a sentence about the current slide.
// Only the matching copy is filtered; the transcript stays intact.
function matchingText(raw: string) {
  const text = raw.trim();
  if (!preview.test(text)) return text;
  return text
    .split(/(?<=[。！？!?；;\n])/)
    .filter((s) => !preview.test(s.trim()))
    .join('')
    .trim();
}

// Prefix maxima over page numbers. Only promising text overlaps enter this
// sparse chain. Descending page updates prohibit reusing one utterance.
function chain(index: Index, cues: Cue[], begin: number, end: number, lo: number, hi: number) {
  const tree = new Array<Link | undefined>(hi - lo + 1);
  const recent = new Array<Peak | undefined>(hi - lo);
  let fragment: { page: number; cue: number; word: string } | undefined;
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
    if (!timed.text || example.test(timed.text)) continue;
    const ranked = index.search(timed.text);
    const preparing = setup.test(timed.text);
    const candidates = ranked
      .filter(
        (h) =>
          h.page >= lo &&
          h.page < hi &&
          (!h.page || timed.start > 0) &&
          (supports(h) || (h === ranked[0] && h.count === 1 && h.unique && h.fragment && !preparing)),
      )
      .slice(0, 8)
      .sort((a, b) => b.page - a.page);
    for (const hit of candidates) {
      const margin = relative(hit, ranked);
      if ((margin < 0.05 && !hit.unique) || margin < -0.65) continue;
      const prev = prefix(hit.page);
      // Speech recognition often splits a list across two short captions.
      // Only different, unambiguous terms from consecutive cues count.
      let from: number | undefined;
      if (!supports(hit)) {
        if (margin < 0.15 || !hit.fragment) continue;
        const last = fragment;
        fragment = { page: hit.page, cue, word: hit.fragment };
        if (
          !last ||
          last.page !== hit.page ||
          last.cue !== cue - 1 ||
          last.cue < afterPause ||
          last.cue <= (prev?.cue ?? -1) ||
          last.word === hit.fragment ||
          timed.start - cues[last.cue].start > horizon
        )
          continue;
        from = last.cue;
      }
      const certainty = Math.min(strength(hit, margin), preparing ? 0.45 : 1);
      const weight = Math.log1p(from == null ? hit.mass : 2) * certainty * (preparing ? 0.25 : 1);
      // Prefer a cluster of explanations over a lone early preview. Never
      // count a cue that lies on the far side of a pause or another peak.
      const prior = recent[hit.page - lo];
      const support =
        !preparing &&
        from == null &&
        prior &&
        prior.cue >= afterPause &&
        prior.cue > (prev?.cue ?? -1) &&
        cue - prior.cue <= lookback &&
        timed.start - cues[prior.cue].start <= horizon
          ? Math.min(weight, prior.weight) * 0.25
          : 0;
      const current = { cue, weight, confidence: certainty, from };
      if (!preparing && from == null) recent[hit.page - lo] = current;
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

// Bound each gap in the explanation, not the length of the explanation.
// A weak overlap can bridge two stronger cues but cannot move the start alone.
// The preceding link is a hard floor, so these backward scans never overlap.
function onset(index: Index, cues: Cue[], begin: number, link: Link): Start {
  const {
    page,
    peak: { cue },
    prev,
  } = link;
  const peak = cues[cue];
  let start = link.peak.from ?? cue,
    nearest = start,
    bridges = 0,
    lead = '',
    afterSetup = false,
    confidence = link.peak.confidence;
  const floor = Math.max(begin, prev ? prev.cue + 1 : 0);
  for (let i = start - 1; i >= floor; i--) {
    const current = cues[i];
    if (
      nearest - i > lookback ||
      cues[nearest].start - current.end > horizon ||
      cues[i + 1].start - current.end > pause ||
      (page && current.start === 0) ||
      !current.text
    )
      break;
    const ranked = index.search(current.text);
    const hit = ranked.find((h) => h.page === page);
    if (setup.test(current.text)) {
      // A request to get materials ready may happen either side of the
      // actual switch. Prefer the explanation but flag the ambiguity.
      if (hit && supports(hit)) {
        confidence = Math.min(confidence, 0.53);
        afterSetup = true;
      }
      break;
    }
    const margin = hit ? relative(hit, ranked) : -Infinity;
    if (hit && supports(hit) && margin >= -0.65 && (margin >= 0 || hit.unique || hit.heading >= 0.48)) {
      start = nearest = i;
      bridges = 0;
      lead = '';
      const weak = hit.count === 1 || (peak.start - current.start > horizon && margin < 0.15);
      confidence = Math.min(link.peak.confidence, strength(hit, margin) + 0.12, weak ? 0.53 : 0.95);
      continue;
    }
    const previous = ranked.find((h) => h.page === page - 1);
    if (previous && (previous.unique >= 2 || previous.heading >= 0.48 || previous.identifier)) break;
    // A question or activity immediately before the first match may be
    // the opening. Keep looking: students also ask questions mid-slide.
    if (page && i === start - 1 && cues[start].start - current.start <= horizon) {
      if (question.test(current.text)) lead = '提问';
      else if (transition.test(current.text)) lead = '转场';
    }
    // Allow at most two weak bridges between substantial overlaps.
    if (hit && margin >= -1.5 && bridges < 2 && (hit.count >= 2 || hit.fragment)) {
      nearest = i;
      bridges++;
    }
  }
  const first = cues[start];
  const quote = index.quote(page, first.text, start === cue ? 2 : 1);
  const corroboration = start !== cue ? index.quote(page, peak.text, 1) : '';
  const reason =
    (lead ? '根据' + lead + '推测页首；后续' : afterSetup ? '按准备动作后的讲解推测页首；' : '') +
    '转写与本页共有' +
    quote +
    (corroboration && quote !== corroboration ? '，随后提到' + corroboration : '');
  return {
    start: lead ? cues[start - 1].start : first.start,
    confidence: lead ? Math.min(confidence, 0.45) : confidence,
    method: 'text',
    reason,
    evidenceAt: peak.start,
  };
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
    const text = matchingText(item.text.slice(0, maxChars));
    const last = ordered.at(-1);
    if (last?.start === start) {
      last.text = (last.text + ' ' + text).slice(0, maxChars).trim();
      last.end = Math.max(last.end, end);
    } else ordered.push({ start, end, text });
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
