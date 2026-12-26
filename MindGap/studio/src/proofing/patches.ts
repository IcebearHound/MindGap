import type { Cue } from '../core/model.ts';

export type Change = {
  cue: number;
  stamp: number;
  offset: number;
  from: string;
  to: string;
  evidence?: { label: string; quote: string; reason: string };
};
export const keyOf = (m: Change) => [m.cue, m.offset, m.from.length].join(':');
export const overlaps = (a: Change, b: Change) =>
  a.cue === b.cue && a.offset < b.offset + b.from.length && b.offset < a.offset + a.from.length;
export const usable = ({ from, to }: Change) =>
  !!to.trim() && to !== from && to.length <= 96 && !/[\u0000-\u001f]/.test(to);

// Literal, case-sensitive occurrences. Each has an independent identity, even
// when the same phrase is repeated within a single utterance.
export function search(cues: readonly Cue[], needle: string, to: string, limit = 100) {
  const rows: Change[] = [];
  if (needle.trim() && needle.length <= 96) {
    for (const [cue, c] of cues.entries()) {
      if (c.origin === 'manual') continue;
      let start = 0;
      while (start < c.text.length) {
        const offset = c.text.indexOf(needle, start);
        if (offset === -1) break;
        if (rows.length >= limit) return { rows, more: true };
        rows.push({ cue, stamp: c.start, offset, from: needle, to });
        start = offset + needle.length;
      }
    }
  }
  return { rows, more: false };
}

// Apply all offsets against the SAME pre-edit text. A newly inserted word
// cannot cause another change, and one word never verifies a whole caption.
export function mergeProofs(cues: readonly Cue[], selected: readonly Change[]): Cue[] {
  const next = cues.slice();
  let end = 0,
    index = -1;
  for (const m of [...selected].sort((a, b) => a.cue - b.cue || b.offset - a.offset)) {
    const c = next[m.cue];
    if (
      !c ||
      c.origin === 'manual' ||
      c.start !== m.stamp ||
      !Number.isInteger(m.offset) ||
      m.offset < 0 ||
      !m.from ||
      cues[m.cue].text.slice(m.offset, m.offset + m.from.length) !== m.from
    )
      throw new Error('转写已变化，请重新打开听校。');
    if (!usable(m)) throw new Error('请填写与原词不同的替换词。');
    if (index === m.cue && end < m.offset + m.from.length)
      throw new Error('同一句的两处修改重叠，请只保留一处。');
    const text = c.text.slice(0, m.offset) + m.to + c.text.slice(m.offset + m.from.length);
    if (text.length > 500000) throw new Error('这段转写太长，请先将它分段。');
    next[m.cue] = { ...c, text, original: c.original ?? c.text };
    index = m.cue;
    end = m.offset;
  }
  return next;
}
