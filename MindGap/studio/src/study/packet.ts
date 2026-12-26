import type { Lesson, Source } from '../core/model.ts';
import { resolveCitation } from '../ui/citation.ts';
import { revisions } from '../core/corrections.ts';
import { timeline, pageAt, pageOf } from '../core/timeline.ts';
import { clock } from '../core/time.ts';
import { citation, centered, type Material } from '../intelligence/search/passages.ts';

export type Scope = 'lesson' | 'notes';
export type Packet = { evidence: Source[]; text: string; partial: boolean };
export const maxRows = 72;
export const maxText = 4350;

type Fragment = {
  ref: Source;
  // Prioritisation is only for long records. Numbering always follows the class.
  rank: number;
  offset: number;
};

function singleLine(text: string) {
  return text.replace(/\s+/gu, ' ').trim();
}

// An evidence ID must correspond to *one contiguous string* in a single
// slide, caption or note. Never construct it by joining neighbours.
function* fragments(text: string) {
  for (const row of text.matchAll(/[^\r\n]+/gu)) {
    const line = row[0].trim();
    if (!line) continue;
    if (line.length <= 170) {
      yield line;
      continue;
    }
    let left = 0;
    for (const end of line.matchAll(/[。！？；]|[.!?](?=\s)|$/gu)) {
      const right = end.index + end[0].length;
      if (right - left > 170) {
        const part = line.slice(left, right).trim();
        for (let at = 0; at < part.length;) {
          let edge = Math.min(part.length, at + 170);
          if (edge < part.length && /[\uDC00-\uDFFF]/.test(part[edge])) edge--;
          const piece = part.slice(at, edge).trim();
          if (piece) yield piece;
          at = edge;
        }
      } else if (right > left) {
        const part = line.slice(left, right).trim();
        if (part) yield part;
      }
      left = right;
    }
  }
}

function order(a: Fragment, b: Fragment) {
  return (
    a.ref.page - b.ref.page ||
    (a.ref.kind === '课件' ? 0 : a.ref.note ? 2 : 1) - (b.ref.kind === '课件' ? 0 : b.ref.note ? 2 : 1) ||
    a.ref.time - b.ref.time ||
    a.offset - b.offset
  );
}

export function packet(
  l: Lesson,
  page: number,
  scope: Scope,
  candidates: Source[],
  budget = maxText,
): Packet {
  const relevant = candidates
    .filter(
      (s) =>
        s.lesson === l.id &&
        s.quote &&
        l.slides[s.page] &&
        (s.kind === '课件' || s.kind === '转写' || (scope === 'notes' && s.kind === '笔记')),
    )
    .slice(0, 14);
  const priorities = new Set([page, ...relevant.map((s) => s.page)]);
  const allPages = l.slides.length <= 16;
  const rows: Fragment[] = [];
  const seen = new Set<string>();
  let partial = !allPages && priorities.size < l.slides.length;
  function add(owner: Material, pos: number, hits: Source[], rank: number) {
    const direct = hits.map((r) => r.quote.trim()).filter((q) => q && owner.text.includes(q));
    const take = (quote: string, score: number, offset: number) => {
      if (!quote || quote.length > 360 || !l.slides[pos]) return;
      const ref = citation(owner, quote);
      const key = JSON.stringify([ref.page, ref.kind, ref.note, ref.time, ref.quote]);
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ ref, rank: score, offset });
    };
    // Read a bounded neighbourhood even when the top semantic hit is near
    // the end of an unusually large page. Take the hit from the source anew.
    const first = owner.text.slice(0, 3800).replace(/[\uD800-\uDBFF]$/, '');
    if (first.length < owner.text.length) partial = true;
    const covered = new Set<string>();
    let i = 0;
    for (const part of fragments(first)) {
      if (i >= 56) {
        partial = true;
        break;
      }
      let match = false;
      for (const q of direct) {
        if (part.includes(q)) {
          covered.add(q);
          match = true;
        } else if (part.length >= 5 && q.includes(part)) match = true;
      }
      take(part, match ? 0 : rank + Math.min(i * 0.025, 0.7), i);
      ++i;
    }
    for (const quote of direct)
      if (!covered.has(quote)) {
        const at = owner.text.indexOf(quote);
        take(centered(owner.text, at, Math.min(quote.length, 200), 180), 0, at);
      }
  }
  const plan = allPages ? l.slides.map((_, i) => i) : [...priorities];
  for (const i of plan) {
    const slide = l.slides[i];
    if (!slide?.text.trim()) continue;
    add(
      { lesson: l, page: i, text: slide.text, title: slide.title },
      i,
      relevant.filter((s) => s.kind === '课件' && s.page === i),
      i === page ? 1 : priorities.has(i) ? 2 : 3 + Math.abs(i - page),
    );
  }
  const voice = new Set(relevant.filter((s) => s.kind === '转写'));
  let clips = 0;
  for (const cue of l.cues) {
    const hits = [...voice].filter((s) => s.time === cue.start && cue.text.includes(s.quote));
    const direct = hits.length > 0;
    if (cue.origin === 'asr' || cue.start > l.duration || (!direct && clips >= 180)) {
      partial = true;
      continue;
    }
    const pos = pageAt(l, cue.start);
    if (!priorities.has(pos) && (!allPages || l.cues.length > 180)) {
      partial = true;
      continue;
    }
    clips++;
    hits.forEach((s) => voice.delete(s));
    add(
      { lesson: l, cue, text: cue.text, title: '' },
      pos,
      hits,
      direct ? 0 : pos === page ? 1.2 : priorities.has(pos) ? 2.2 : 3.2 + Math.abs(pos - page),
    );
  }
  if (scope === 'notes') {
    const hidden = revisions(l).current;
    const targets = new Set(relevant.filter((s) => s.note).map((s) => s.note));
    let count = 0;
    for (const note of l.notes) {
      if (note.type !== 'note' || note.sample || hidden.has(note.id) || !note.text.trim()) continue;
      const hits = targets.delete(note.id) ? relevant.filter((s) => s.note === note.id) : [];
      const pos = pageOf(l, note);
      if (!hits.length && (count >= 40 || (!allPages && !priorities.has(pos)))) {
        partial = true;
        continue;
      }
      ++count;
      add(
        { lesson: l, note, text: note.text, title: '' },
        pos,
        hits,
        hits.length ? 0 : pos === page ? 0.8 : priorities.has(pos) ? 2 : 3.4 + Math.abs(pos - page),
      );
    }
  }
  const frames = timeline(l);
  const describe = (r: Source) => {
    const anchor = frames[r.page];
    const p = 'P' + (r.page + 1);
    if (r.kind === '课件') return p + '课件';
    const weak = l.slides.length > 1 && (anchor.method === 'estimate' || anchor.confidence < 0.55);
    return (weak ? '约' : '') + p + (r.note ? '我的笔记' : '转写') + clock(r.time);
  };
  let left = Math.min(budget, maxText);
  const list: Fragment[] = [];
  // A duplicated phrase can still be relevant, but cannot be presented
  // as one precise jump. Use the same locator as the visible citation
  // panel and spend at most four attempts per available row.
  const ranked = rows.sort((a, b) => a.rank - b.rank || order(a, b));
  if (rows.length > maxRows) partial = true;
  for (const row of ranked.slice(0, maxRows * 4)) {
    const size = 9 + describe(row.ref).length + singleLine(row.ref.quote).length;
    if (size > left || list.length >= maxRows || resolveCitation(l, row.ref).state !== 'found') {
      partial = true;
      continue;
    }
    left -= size;
    list.push(row);
  }
  const evidence = list.sort(order).map((t) => t.ref);
  const text = evidence
    .map((r, i) => '[E' + (i + 1) + '] ' + describe(r) + '：' + singleLine(r.quote))
    .join('\n');
  return { evidence, text, partial };
}
