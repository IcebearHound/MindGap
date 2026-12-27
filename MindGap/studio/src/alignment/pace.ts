import type { Cue } from '../core/model.ts';
import { supports, type Index } from './evidence.ts';
import type { AlignedAnchor } from './index.ts';

type Start = Omit<AlignedAnchor, 'end'>;
type Path = { start: number; score: number; page: number; prev?: Path };
type Option = { start: number; support: number };
export type Span = { left: number; right: number; begin: number; end: number; literal: number };

export const setup =
  /^(?:请|大家|同学们|我们|接下来|下面)?(?:先(?:在.{1,6}上)?[画写抄列]|(?:先|还是)?(?:拿出|取出|准备好|备好))/;
const opening =
  /^(?:[好来][，,]|接下来|现在|下面|比如[，,]|假设|有人|上面|前面|刚才|最后|如果|那(?:么|我|咱们|我们)|[再先](?:看|读|找|把|来|做|问)|咱们(?:先|再)|[另还]有一?个|请看)/;

// In a conversational lesson the instructor may ask several questions
// before naming the concept on the slide. An isolated peak tells us where
// to verify the quote, but is less conclusive about the first sentence.
// Do not use this prior on dense literal readings or sparse subtitles.
export function reconsiderOnsets(
  index: Index,
  cues: Cue[],
  starts: Start[],
  { left, right, begin, end, literal }: Span,
) {
  const count = right - left;
  const lines = end - begin;
  if (count < 4 || lines < 3 * count || 2 * literal >= lines) return;
  const from = starts[left].start;
  const length = starts[right].start - from;
  const average = length / count;
  // Never try to account for long uncaptioned openings or endings as speech.
  if (cues[begin].start - from > average || starts[right].start - cues[end - 1].end > average) return;

  const known: number[] = [];
  for (let p = left + 1; p < right; p++) if (starts[p]?.method === 'text') known.push(p);
  if (known.length < (count - 1) * 0.6) return;
  known.push(right);

  // Keep every peak on its page and every manual anchor fixed. Choices
  // are subtitle starts in the gap AFTER the previous page's evidence and
  // no later than this page's original onset. They cannot cross each other.
  let cursor = begin;
  const limit = Math.min(12, Math.ceil((1.5 * lines) / count));
  function choices(page: number, previous: number): Option[] {
    const row = starts[page];
    const keep = { start: row.start, support: 0 };
    if (page === right) return [keep];
    while (cursor < end && cues[cursor].start < row.start) cursor++;
    if (cursor === end || cues[cursor].start !== row.start) return [keep];
    // The speaker has actually *opened* with the topic. Duration alone
    // cannot move a clear heading into preceding dialogue or preparation.
    const first = cues[cursor].text.split(/[，。！？；,;?!]/, 1)[0];
    if (row.confidence >= 0.55 && index.firstHeading(page, first)) return [keep];
    const floor = starts[previous].evidenceAt ?? starts[previous].start;
    const result: Option[] = [];
    let balance = 0;
    let related = false;
    for (let i = cursor; i >= begin && cursor - i < limit; i--) {
      const cue = cues[i];
      if (cue.start <= floor || row.start - cue.start > 1.5 * average) break;
      if (i < cursor) {
        if (!cue.text || setup.test(cue.text) || cues[i + 1].start - cue.end > 5) break;
        const ranked = index.search(cue.text);
        const prior = ranked.find((h) => h.page === page - 1);
        const current = ranked.find((h) => h.page === page);
        if (
          prior &&
          prior === ranked[0] &&
          supports(prior) &&
          (prior.identifier || prior.unique >= 2) &&
          (!current || prior.mass > 2 * current.mass)
        )
          break;
        if (opening.test(cue.text) || (current && (!prior || current.mass > prior.mass))) related = true;
        // The cost of moving each intervening line is the evidence it
        // loses on the left minus what it gains on the right. Clip isolated
        // outliers: a recap may name a previous topic quite explicitly.
        balance += 0.64 * (Math.min(2.5, current?.mass ?? 0) - Math.min(2.5, prior?.mass ?? 0));
      }
      // Do not move into unrelated filler solely to equalize page lengths.
      if (i < cursor && !related) continue;
      const gap = i === begin ? 0 : cue.start - cues[i - 1].end;
      const turn = (opening.test(cue.text) ? 0.8 : 0) + (gap > 0.9 ? 0.28 : 0);
      // Prefer the existing boundary in close calls, especially if its
      // onset was already supported by context before the matching phrase.
      const stay = i === cursor ? (row.start === row.evidenceAt ? 0.23 : 0.42) : 0;
      const drift = Math.min(2, Math.abs((cue.start - from) / average - (page - left)));
      result.push({ start: cue.start, support: balance + turn + stay - 0.4 * drift });
    }
    return result.length ? result : [keep];
  }

  let paths: Path[] = [{ page: left, start: from, score: 0 }];
  let previous = left;
  for (const page of known) {
    const next: Path[] = [];
    for (const { start, support } of choices(page, previous)) {
      let best: Path | undefined;
      for (const prev of paths) {
        const ratio = (start - prev.start) / (average * (page - previous));
        if (ratio <= 0) continue;
        // Smooth duration penalty: vanishes at the local mean; penalizes
        // implausibly short pages more than extended discussion.
        const score = prev.score + support - 3 * (ratio - 1 - Math.log(ratio));
        if (!best || score > best.score) best = { start, score, page, prev };
      }
      if (best) next.push(best);
    }
    if (!next.length) return;
    paths = next;
    previous = page;
  }

  for (let link: Path | undefined = paths[0]?.prev; link?.prev; link = link.prev) {
    const row = starts[link.page];
    if (row.start === link.start) continue;
    starts[link.page] = {
      ...row,
      start: link.start,
      confidence: Math.min(0.45, row.confidence),
      reason: '本段逐字重合较少，按前后语句和讲课节奏推测页首。后续依据：' + row.reason,
    };
  }
}
