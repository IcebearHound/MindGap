import type { Lesson, Note, Cue, Source } from '../../core/model.ts';
import { timeline, pageAt, pageOf } from '../../core/timeline.ts';
import { excerpt } from '../../core/time.ts';

/** Keep the owner, not a preview, until we have the exact passage to cite.
 * In particular, a note and its OCR are two different pieces of evidence. */
export type Material =
  | { lesson: Lesson; page: number; text: string; title: string }
  | { lesson: Lesson; note: Note; text: string; title: string }
  | { lesson: Lesson; cue: Cue; text: string; title: string };

function slide(lesson: Lesson, page: number): Material {
  const { title, text } = lesson.slides[page];
  return { lesson, page, text, title };
}

export function* materials(lesson: Lesson): Generator<Material> {
  for (let i = 0; i < lesson.slides.length; i++) yield slide(lesson, i);
  for (const note of lesson.notes) yield { lesson, note, text: note.text, title: '' };
  for (const cue of lesson.cues) yield { lesson, cue, text: cue.text, title: '' };
}

export function location(m: Material) {
  if ('page' in m) return m.page;
  if ('note' in m) return pageOf(m.lesson, m.note);
  return pageAt(m.lesson, m.cue.start);
}

export function citation(m: Material, quote: string): Source {
  const page = location(m);
  const at = { lesson: m.lesson.id, page, quote };
  if ('page' in m)
    return { ...at, kind: '课件', time: timeline(m.lesson)[page].start, label: excerpt(m.title, 80) };
  if ('note' in m) {
    const n = m.note;
    return {
      ...at,
      kind: n.type === 'ink' ? '批注' : n.type === 'photo' ? '照片' : '笔记',
      note: n.id,
      time: n.time,
      label: excerpt(n.text.slice(0, 160) || quote, 60),
    };
  }
  return { ...at, kind: '转写', time: m.cue.start, label: excerpt(quote, 60) };
}

function preview(m: Material) {
  const text =
    'note' in m
      ? [m.text.slice(0, 360), m.note.ocr?.slice(0, 360)].filter(Boolean).join(' · ')
      : m.text || m.title;
  return citation(m, excerpt(text.slice(0, 720), 'page' in m ? 220 : 360));
}

export function pageSource(l: Lesson, page: number): Source {
  return preview(slide(l, page));
}
export function sources(l: Lesson): Source[] {
  return Array.from(materials(l), preview);
}

export function fields(m: Material) {
  if ('note' in m && m.note.ocr) return [m.text, m.note.ocr];
  return [m.text.trim() ? m.text : m.title];
}

// Keep both ends on code point boundaries, even if a supplementary CJK
// character sits exactly at the edge of a passage.
function boundary(s: string, pos: number) {
  return pos > 0 && pos < s.length && /[\uDC00-\uDFFF]/.test(s[pos]) ? pos - 1 : pos;
}

export function centered(s: string, at: number, length: number, width = 220) {
  const size = Math.min(1998, Math.max(length + 16, width));
  const before = Math.max(0, Math.min(32, Math.floor((size - length) / 2)));
  let start = boundary(s, Math.max(0, at - before));
  for (let i = at - 1; i >= start; i--) {
    if (/[。！？；\n]/u.test(s[i])) {
      start = i + 1;
      break;
    }
  }
  return s.slice(start, boundary(s, start + size)).trim();
}

/** Return no more than one hit per owner and look up each note exactly once. */
export function literalRefs(ls: Lesson[], raw: string, limit = 25) {
  const q = raw.trim().toLowerCase();
  if (!q || limit < 1) return [];
  const hits: Source[] = [];
  for (const l of ls)
    for (const m of materials(l)) {
      for (const s of [...fields(m), m.title]) {
        const lower = s.toLowerCase();
        const pos = lower.indexOf(q);
        if (pos < 0) continue;
        // Unicode case folding can expand characters, e.g. İ. Translate
        // offsets only when the original and the folded lengths differ.
        let at = pos;
        if (s.length !== lower.length) {
          let folded = 0;
          at = 0;
          for (const c of s) {
            folded += c.toLowerCase().length;
            if (folded > pos) break;
            at += c.length;
          }
        }
        hits.push(citation(m, centered(s, at, q.length)));
        break;
      }
      if (hits.length >= limit) return hits;
    }
  return hits;
}

const cut = /[。\n！？!?；;]|[.](?=\s)/g;
export const width = 100;

/** A slice of <=100 UTF-16 units is also <=100 WordPieces. Prefer sentence
 * boundaries. Overlap 24 units at a forced break; never cross a source. */
export function* passages(s: string) {
  let from = 0;
  while (from < s.length) {
    let end = boundary(s, Math.min(s.length, from + width));
    let next = end;
    if (end < s.length) {
      const tail = s.slice(from + 56, end);
      let split = 0;
      for (const m of tail.matchAll(cut)) split = from + 56 + m.index + m[0].length;
      if (split) end = next = split;
      else next = boundary(s, end - 24);
    }
    const quote = s.slice(from, end).trim();
    if (quote) yield quote;
    from = next;
  }
}
