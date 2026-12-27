import type { Anchor, Cue, Slide } from '../core/model.ts';
import { indexPages, mentions, relative, strength, supports, type Index } from './evidence.ts';
import { reconsiderOnsets, setup, type Span } from './pace.ts';
import { spokenEnglish } from './english.ts';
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
const deferred = /稍后|待一?会儿?|等一?会儿?|过一会儿?|晚些时候/;
const example = /^(?:举个?例子|举例来说|例如|比如|打个比方)/;
const question = /^(?:这里|刚才)?有(?:人|[位个]?同学)问/;
const transition = /^(?:(?:现在|下面|接下来)(?:我们)?来?(?:看|做|讲|讨论|试试)|请?翻到|换一?个例子)/;

// A long SRT cue may also contain a sentence about the current slide.
// Only the matching copy is filtered; the transcript stays intact.
function matchingText(raw: string) {
  const text = raw.trim();
  if (!preview.test(text) && !deferred.test(text)) return text;
  return text
    .split(/(?<=[。！？!?；;\n])/)
    .filter((s) => !preview.test(s.trim()))
    .map((s) => s.split(deferred, 1)[0].trim())
    .filter(Boolean)
    .join('；');
}

// Some caption files leave a regular gap between every two lines. Use
// their typical spacing only when both sides have textual support. A lone
// gap, a weak inference or a missing end keeps the original pause limit.
function cadence(cues: Cue[], duration: number) {
  const gaps: number[] = [];
  for (let i = 1; i < cues.length && cues[i].start < duration; i++) {
    gaps.push(Math.max(0, cues[i].start - cues[i - 1].end));
  }
  if (gaps.length < 4) return { spacing: pause, fence: Infinity };
  gaps.sort((a, b) => a - b);
  const quantile = (q: number) => gaps[Math.floor((gaps.length - 1) * q)];
  const typical = quantile(0.5);
  // A topic break is a relative outlier, not an absolute number of
  // seconds. Do not infer a rhythm from contiguous or overlapping cues.
  const upper = quantile(0.75);
  const fence = typical > 0 ? Math.max(2 * typical, upper + 1.5 * (upper - quantile(0.25))) : Infinity;
  return { spacing: Math.max(pause, Math.min(1.5 * typical, horizon / 2)), fence };
}

function continuous(left: Cue, right: Cue, spacing: number) {
  const gap = right.start - left.end;
  return gap <= pause || gap <= Math.min(spacing, left.end - left.start, right.end - right.start);
}

// Prefix maxima over page numbers. Only promising text overlaps enter this
// sparse chain. Descending page updates prohibit reusing one utterance.
function chain(
  index: Index,
  cues: Cue[],
  begin: number,
  end: number,
  lo: number,
  hi: number,
  spacing: number,
) {
  const tree = new Array<Link | undefined>(hi - lo + 1);
  const recent = new Array<Link | undefined>(hi - lo);
  let fragment: { page: number; cue: number; word: string } | undefined;
  let afterPause = begin;
  let literal = 0;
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
    if (cue > begin && !continuous(cues[cue - 1], timed, spacing)) afterPause = cue;
    if (!timed.text) continue;
    const ranked = index.search(timed.text);
    // A single overlapping word (even in a title) does not make the
    // lesson a literal reading; it can also recur in an unrelated question.
    if (ranked.some((h) => (h.count > 1 || h.identifier) && supports(h))) literal++;
    if (example.test(timed.text)) continue;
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
      if (margin < -0.65) continue;
      let prev = prefix(hit.page);
      const prior = recent[hit.page - lo];
      // Two different terms can confirm a weak start. The first can
      // also be a short title hit, not just an isolated body word.
      let from: number | undefined;
      if (!supports(hit)) {
        if (margin < 0.15 || !hit.fragment) continue;
        const last = fragment;
        fragment = { page: hit.page, cue, word: hit.fragment };
        const pair = last?.page === hit.page && last.cue === cue - 1 && last.word !== hit.fragment;
        const confirms =
          prior?.cue === cue - 1 &&
          prior.peak.confidence < 0.55 &&
          !mentions(cues[prior.cue].text, hit.fragment);
        if (
          !(pair || confirms) ||
          timed.start - cues[cue - 1].end > pause ||
          cue - 1 <= (prev?.cue ?? -1) ||
          timed.start - cues[cue - 1].start > horizon
        )
          continue;
        from = cue - 1;
      }
      // Two scattered pairs in body text are less reliable than one
      // contiguous phrase, even if no other page happens to contain them.
      const scattered =
        hit.count === 2 &&
        !hit.heading &&
        !hit.identifier &&
        index.sharedTerms(hit.page, timed.text).length > 1;
      const certainty = Math.min(strength(hit, margin), preparing ? 0.45 : scattered ? 0.53 : 1);
      const weight = Math.log1p(from == null ? hit.mass : 2) * certainty * (preparing ? 0.25 : 1);
      // Either advance to a new page, or continue the preceding run on this
      // one. A run keeps the path chosen at its beginning: a passing mention
      // of an earlier page midway cannot change that predecessor retroactively.
      const direct = !preparing && from == null;
      const adjacent = prior?.cue === cue - 1;
      let peak: Peak = { cue, weight, confidence: certainty, from };
      let score = (prev?.score ?? 0) + weight;
      let continuing = false;
      if (
        direct &&
        prior &&
        prior.cue >= afterPause &&
        (adjacent || (cue - prior.cue <= lookback && timed.start - cues[prior.cue].start <= horizon))
      ) {
        // Across a gap credit just a quarter of the weaker match, as before.
        const combined = prior.score + weight - (adjacent ? 0 : 0.75 * Math.min(weight, prior.peak.weight));
        if (combined > score) {
          continuing = true;
          score = combined;
          prev = prior.prev;
          if (prior.peak.weight > weight) peak = prior.peak;
        }
      }
      // Shared vocabulary may reinforce the immediate explanation, but a
      // near-tie with no distinctive words cannot create a page on its own.
      if (margin < 0.05 && !hit.unique && !(adjacent && continuing)) continue;
      const link = { page: hit.page, cue, score, peak, prev };
      if (direct) recent[hit.page - lo] = link;
      for (let i = hit.page - lo + 1; i < tree.length; i += i & -i) {
        if ((tree[i]?.score ?? 0) >= score) break;
        tree[i] = link;
      }
    }
  }
  return { last: prefix(hi), literal };
}

// Bound each gap in the explanation, not the length of the explanation.
// A weak overlap can bridge two stronger cues but cannot move the start alone.
// The preceding peak is a hard floor, so these backward scans never overlap.
// A less certain tail can still be the introduction of the following page.
function onset(index: Index, cues: Cue[], begin: number, link: Link, spacing: number): Start {
  const {
    page,
    peak: { cue },
    prev,
  } = link;
  const peak = cues[cue];
  let evidence = peak,
    support = link.peak.confidence;
  let start = link.peak.from ?? cue,
    nearest = start,
    bridges = 0,
    weakToken = '',
    lead = '',
    afterSetup = false,
    extended = false,
    confidence = link.peak.confidence;
  const floor = Math.max(begin, prev ? prev.peak.cue + 1 : 0);
  for (let i = start - 1; i >= floor; i--) {
    const current = cues[i];
    const distant = nearest - i > lookback || cues[nearest].start - current.end > horizon;
    if (
      (distant && (!index.english || nearest - i > 4 || cues[nearest].start - current.end > 36)) ||
      !continuous(current, cues[i + 1], spacing) ||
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
    const previous = ranked.find((h) => h.page === page - 1);
    // A run of English conference captions can include a long explanation
    // between two mentions of a term. Bridge only with multiple literal
    // matches and a distinctive word; stop at competing evidence.
    if (distant) {
      if (previous && previous === ranked[0] && supports(previous)) break;
      if (!hit || !supports(hit) || hit.count < 2 || !hit.unique || margin < 0.15) continue;
    }
    if (hit && supports(hit) && margin >= -0.65 && (margin >= 0 || hit.unique || hit.heading >= 0.48)) {
      // A shared title word buried in a recap is not an introduction.
      if (
        !hit.unique &&
        (hit.count === 1 || margin < 0.15) &&
        !index.firstHeading(page, current.text.split(/[，。！？；,;?!]/, 1)[0])
      ) {
        confidence = Math.min(confidence, 0.53);
        break;
      }
      // A disconnected earlier mention may belong to the previous slide.
      if (i + 1 < start && !bridges && previous && previous.mass * 2 > hit.mass) break;
      // A later recap can have more words but less distinctive evidence.
      // Keep the closer, clearer citation instead of blocking the next page.
      const score = strength(hit, margin);
      if (cue - i > lookback && hit.unique && margin >= 0.15 && score > support) {
        evidence = current;
        support = score;
      }
      const distantBody = !hit.heading && !hit.identifier && (i + 1 < start || cue - i > lookback);
      start = nearest = i;
      extended ||= distant;
      bridges = 0;
      weakToken = '';
      lead = '';
      const weak =
        hit.count === 1 || (peak.start - current.start > horizon && (margin < 0.15 || distantBody));
      confidence = Math.min(link.peak.confidence, score + 0.12, weak ? 0.53 : 0.95);
      continue;
    }
    if (cues[i + 1].start - current.end > pause) break;
    const adjoining = page > 0 && i === start - 1 && cues[start].start - current.start <= horizon;
    // In a transition, the first clause can introduce the new title while
    // the rest of the sentence still contrasts it with the previous topic.
    if (adjoining && hit?.heading) {
      const title = index.firstHeading(page, current.text.split(/[，。！？；,;?!]/, 1)[0]);
      if (title) lead = '句首的' + title;
    }
    if (previous && (previous.unique >= 2 || previous.heading >= 0.48 || previous.identifier)) break;
    // A single body word can support a nearby onset when repeated in the
    // explanation or corroborated by a near phrase. Accept at most one more
    // distinct, page-specific word beside that pair. Never quote fuzzy text.
    if (
      adjoining &&
      link.peak.from == null &&
      hit?.count === 1 &&
      hit.unique &&
      hit.fragment &&
      (!previous || previous.mass < hit.mass)
    ) {
      const term = hit.fragment;
      const repeated = margin >= 0.15 && mentions(cues[start].text, term);
      if (weakToken ? weakToken !== term : repeated || index.nearPhrase(page, current.text, term)) {
        start = nearest = i;
        confidence = Math.min(confidence, 0.45);
        if (weakToken || !repeated) break;
        weakToken = term;
        continue;
      }
    }
    // A question or activity immediately before the first match may be
    // the opening. Keep looking: students also ask questions mid-slide.
    if (adjoining && !weakToken && !lead) {
      if (question.test(current.text)) lead = '提问';
      else if (transition.test(current.text)) lead = '转场';
      else if (
        start === cue &&
        confidence < 0.55 &&
        !hit &&
        !previous &&
        !example.test(current.text) &&
        index.leansForward(page, current.text, peak.text)
      )
        lead = '相邻语句的用词';
    }
    // Allow at most two weak bridges between substantial overlaps.
    if (hit && margin >= -1.5 && bridges < 2 && (hit.count >= 2 || hit.fragment)) {
      nearest = i;
      bridges++;
    }
  }
  const first = cues[start];
  const quote = index.quote(page, first.text, first === evidence ? 2 : 1);
  const corroboration = first !== evidence ? index.quote(page, evidence.text, 1) : '';
  const reason =
    (lead ? '根据' + lead + '推测页首；后续' : afterSetup ? '按准备动作后的讲解推测页首；' : '') +
    '转写与本页共有' +
    quote +
    (corroboration && quote !== corroboration ? '，随后提到' + corroboration : '');
  return {
    start: lead ? cues[start - 1].start : first.start,
    confidence: lead ? Math.min(confidence, 0.45) : extended ? Math.min(confidence, 0.53) : confidence,
    method: 'text',
    reason,
    evidenceAt: evidence.start,
  };
}

// An explicit spoken transition can signal a change without silence.
// A pause needs corroboration from two text or manual starts. Neither
// signal creates a match or permits crossing a pinned boundary.
function refineTurns(index: Index, cues: Cue[], starts: Start[], fence: number) {
  const opening = /^(?:现在|接下来|下面|最后(?:我们|咱们)?(?:回|看|讲|说|请|来|做|[，,])|好[，,]|翻到)/;
  function isTurn(i: number) {
    if (i === 0) return false;
    const left = cues[i - 1],
      right = cues[i];
    const gap = right.start - left.end;
    return gap > fence && gap <= Math.min(pause, left.end - left.start, right.end - right.start);
  }
  const pending: [number, number][] = [];
  let cursor = 0,
    confirmed = 0;
  for (let page = 1; page < starts.length - 1; page++) {
    const row = starts[page];
    if (!row) continue;
    while (cursor < cues.length && cues[cursor].start < row.start) cursor++;
    if (cues[cursor]?.start !== row.start) continue;
    if (isTurn(cursor)) {
      if (row.confidence >= 0.55) confirmed++;
    } else if (row.method === 'text') pending.push([page, cursor]);
  }

  function evidenceFor(page: number, original: number, turn: number, until: number) {
    const row = starts[page];
    if (cues[turn].start > row.evidenceAt! && row.confidence >= 0.55) return;
    const first = Math.min(turn, original);
    let related = turn > original;
    let earlierWins = 0;
    for (let i = first; i <= turn + lookback && i < cues.length && cues[i].start < until; i++) {
      const current = cues[i];
      if (i > first) {
        const last = cues[i - 1];
        const gap = current.start - last.end;
        if (current.start - last.start > horizon || gap > pause || (i !== turn && gap > fence)) break;
      }
      if (!current.text || setup.test(current.text) || example.test(current.text)) break;
      const ranked = index.search(current.text);
      const win = ranked[0];
      if (!win) continue;
      const margin = relative(win, ranked);
      const score = strength(win, margin);
      const direct = win.page === page && win.unique && supports(win) && score >= 0.55;
      // Don't cut off a title, uniquely supported phrase or sustained
      // explanation. An isolated mixture of old and new terms can be a preview.
      if (i < turn) {
        if (current.start === row.evidenceAt && win.page === page && margin >= 0.15) break;
        if (direct) {
          earlierWins++;
          if (win.heading || win.identifier || win.unique === win.count || earlierWins > 1) break;
        }
        continue;
      }
      if (i === turn && win.page === page - 1 && score >= 0.55) break;
      // Rewinding requires both a related introduction and the original
      // peak. Moving forward can find a better peak in the new passage.
      if (i < original) {
        const hit = ranked.find((h) => h.page === page);
        if (win.page === page - 1 && score >= 0.55 && !(hit && supports(hit))) break;
        if (hit && (supports(hit) || hit.fragment)) related = true;
      }
      if (!related || (turn < original && current.start !== row.evidenceAt)) continue;
      if (direct && score >= row.confidence) return current;
      // A lone opening word can break an existing weak tie only when it
      // is distinctive and no other page matches the sentence.
      if (
        i === turn &&
        current.start > row.evidenceAt! &&
        !earlierWins &&
        ranked.length === 1 &&
        win.page === page &&
        win.count === 1 &&
        win.fragment
      )
        return current;
    }
  }

  for (const [page, original] of pending) {
    const prior = starts[page - 1],
      next = starts[page + 1];
    if (!prior || !next) continue;
    const floor = prior.evidenceAt ?? prior.start;
    let candidate: Start | undefined;
    for (let i = Math.max(1, original - lookback); i < cues.length && i <= original + lookback; i++) {
      const start = cues[i].start;
      if (i === original) continue;
      const timed = confirmed >= 2 && isTurn(i);
      if (start <= floor || start >= next.start || (!timed && !opening.test(cues[i].text))) continue;
      const evidence = evidenceFor(page, original, i, next.start);
      if (!evidence) continue;
      if (candidate) {
        candidate = undefined; // two plausible breaks, keep the textual onset
        break;
      }
      candidate = {
        start,
        confidence: Math.min(0.45, starts[page].confidence),
        method: 'text',
        reason:
          (timed ? '按本课的停顿节奏推测页首；' : '按转场语推测页首；') +
          (start === evidence.start ? '' : '后续') +
          '转写与本页共有' +
          index.quote(page, evidence.text),
        evidenceAt: evidence.start,
      };
    }
    if (candidate) starts[page] = candidate;
  }
}

// Try a near title only for one missing page between two known starts.
// The disjoint intervals and shared cursor keep this linear in the cues.
function recoverTitles(index: Index, cues: Cue[], starts: Start[]) {
  let cursor = 0;
  for (let page = 1; page + 2 < starts.length; page++) {
    const before = starts[page - 1],
      after = starts[page + 1];
    if (starts[page] || !before || !after || before.method === 'estimate') continue;
    const nearTitle = index.reorderedTitle(page);
    if (!nearTitle) continue;
    const floor = before.evidenceAt ?? before.start;
    while (cursor < cues.length && cues[cursor].start <= floor) cursor++;
    let found: Start | undefined;
    while (cursor < cues.length && cues[cursor].start < after.start) {
      const { start, text } = cues[cursor++];
      if (setup.test(text) || example.test(text)) continue;
      const phrase = nearTitle(text);
      if (!phrase) continue;
      const ranked = index.search(text),
        best = ranked[0];
      if (best && best.page !== page && strength(best, relative(best, ranked)) >= 0.55) continue;
      if (found) {
        found = undefined;
        break;
      }
      found = {
        start,
        evidenceAt: start,
        confidence: 0.35,
        method: 'text',
        reason: '转写「' + phrase.spoken + '」与标题「' + phrase.title + '」字序不同，请回听核对',
      };
    }
    if (found) starts[page] = found;
  }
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
  const { spacing, fence } = cadence(ordered, duration);

  const spans: Span[] = [];
  let index: Index | undefined;
  let left = -1,
    begin = 0;
  for (let right = 0; right <= n; right++) {
    if (!starts[right]) continue;
    let end = begin;
    while (end < ordered.length && ordered[end].start < starts[right].start) end++;
    if (right > left + 1 && end > begin) {
      index ??= indexPages(slides, spokenEnglish(ordered));
      const { last, literal } = chain(index, ordered, begin, end, left + 1, right, spacing);
      if (right - Math.max(0, left) >= 4) spans.push({ left: Math.max(0, left), right, begin, end, literal });
      for (let link = last; link; link = link.prev) {
        starts[link.page] = onset(index, ordered, begin, link, spacing);
      }
    }
    left = right;
    begin = end;
    while (begin < ordered.length && ordered[begin].start === starts[right].start) begin++;
  }
  if (!starts[0] || (starts[0].method === 'text' && starts[0].start > 0)) {
    // A late title doesn't move the opening away from zero, but its cue
    // is still evidence that must not be given away to an inferred page.
    const evidenceAt = starts[0]?.evidenceAt;
    starts[0] = {
      ...estimate(0),
      ...(evidenceAt == null ? {} : { evidenceAt }),
      reason: '未固定开场，从录音起点开始',
    };
  }
  if (index) {
    refineTurns(index, ordered, starts, fence);
    for (const span of spans) reconsiderOnsets(index, ordered, starts, span);
    // Reordered titles are approximate. Only search the final unassigned
    // gaps: do not let them pull their neighbours away from real text.
    recoverTitles(index, ordered, starts);
  }
  let from = 0;
  for (let i = 1; i <= n; i++) {
    if (!starts[i]) continue;
    if (i > from + 1) {
      // Equal spacing must not put a missing page BEFORE the cue that
      // justifies its predecessor. Split the remaining time in that case.
      const { start, evidenceAt } = starts[from];
      const gap = i - from;
      const until = starts[i].start;
      const first = start + (until - start) / gap;
      const base = evidenceAt != null && first <= evidenceAt ? evidenceAt : start;
      const step = (until - base) / gap;
      for (let j = from + 1; j < i; j++) starts[j] = estimate(base + (j - from) * step);
    }
    from = i;
  }
  return starts.slice(0, n).map((row, i) => ({ ...row, end: starts[i + 1].start }));
}
