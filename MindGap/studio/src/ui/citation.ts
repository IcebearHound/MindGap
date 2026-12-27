import type { Cue, Lesson, Source } from '../core/model.ts';
import { pageAt, pageOf, timeline } from '../core/timeline.ts';
import { pageSource } from '../intelligence/search/passages.ts';
import { contains, key } from '../grounding/ask.ts';
import { slideTarget } from './slideText.ts';

// A label can change without changing the quoted sentence. A glossary entry,
// however, is identified by its name, not just by the text of its definition.
export function sourceKey({ kind, lesson, note, page, time, label, quote }: Source) {
  return JSON.stringify([kind, lesson, note, page, time, kind === '词条' && label, quote.trim()]);
}

export function citationList(refs: Source[]) {
  const seen = new Set<string>();
  const sources = refs.filter((source) => {
    const id = sourceKey(source);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const lines = sources.map((s) => Array.from(s.quote.trim().replace(/\s+/gu, ' ')));
  return sources.map((source, i) => {
    const line = lines[i];
    // Keep short passages intact: two definitions often precede the actual
    // decision rule. Preserve the compact, distinguishing window for long text.
    if (line.length <= 120) return { source, preview: line.join('') };
    // Keep the distinguishing word in the first line even for long sentences
    // that differ only in a late condition or number.
    let start = 0;
    for (const other of lines) {
      if (other === line) continue;
      let j = 0;
      while (j < line.length && line[j] === other[j]) j++;
      if (j >= 20 && (j < line.length || j < other.length)) start = Math.max(start, j - 9);
    }
    const end = start + 48;
    const preview = (start ? '…' : '') + line.slice(start, end).join('') + (end < line.length ? '…' : '');
    return { source, preview };
  });
}

type Field = { text: string; label: string; cue?: Cue };
type Match = {
  before: string;
  quote: string;
  after: string;
  previous?: Cue;
  next?: Cue;
};
export type Citation =
  | { state: 'unavailable'; message: string }
  | { state: 'position' | 'preview'; message: string }
  | { state: 'found'; label: string; match: Match; message?: string };

function unavailable(message: string): Citation {
  return { state: 'unavailable', message };
}

function surroundings(text: string, at: number, quote: string): Match {
  const end = at + quote.length;
  const before = text.slice(Math.max(0, at - 76), at).replace(/^[\uDC00-\uDFFF]/u, '');
  const after = text.slice(end, end + 76).replace(/[\uD800-\uDBFF]$/u, '');
  return {
    before: (at > before.length ? '…' : '') + before,
    quote,
    after: after + (end + after.length < text.length ? '…' : ''),
  };
}

// Source has no offset or revision. Verify only inside the recorded owner;
// never search a nearby page, cue, or note to repair an old reference.
export function resolveCitation(l: Lesson | undefined, s: Source): Citation {
  if (!l || l.id !== s.lesson) return unavailable('来源课堂已移除或未导入。');
  const slide = l.slides[s.page];
  if (!slide) return unavailable('引用的课件页已移除。');
  if (s.time < 0 || s.time > l.duration) return unavailable('引用的时间已超出本课范围。');
  const quote = s.quote.trim();
  const fields: Field[] = [];
  let cueIndex = 0;
  if (s.kind === '课件' || s.kind === '词条') {
    if (s.note) return unavailable('这条引用的来源标记不一致。');
    if (s.kind === '课件') {
      fields.push({ text: slide.text, label: '课件正文' }, { text: slide.title, label: '页标题' });
    } else if (quote) {
      const term = key(s.label);
      const entries = l.terms.filter((t) => key(t.term) === term);
      if (!entries.length) return unavailable('本课词库已没有这条释义。');
      if (!contains(key(slide.title), term) && !contains(key(slide.text), term))
        return unavailable('原页已找不到这个词条。');
      if (new Set(entries.map((t) => t.definition)).size > 1)
        return unavailable('词库里有多条同名释义，无法确认原来引用的是哪一条。');
      fields.push({ text: entries[0].definition, label: '词条 · ' + entries[0].term });
    }
  } else if (s.kind === '转写') {
    if (s.note || pageAt(l, s.time) !== s.page) return unavailable('这段转写与页码的对应已改变。');
    // Captions are sorted by start time. Several speakers can share a start;
    // examine all of them without rescanning the entire recording per result.
    let lo = 0,
      hi = l.cues.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (l.cues[mid].start < s.time) lo = mid + 1;
      else hi = mid;
    }
    cueIndex = lo;
    for (let i = lo; i < l.cues.length; i++) {
      const cue = l.cues[i];
      if (cue.start > s.time) break;
      if (cue.start === s.time) fields.push({ text: cue.text, label: '转写', cue });
    }
    if (!fields.length) return unavailable('原时间点的转写已移除或改了起点。');
  } else {
    const note = l.notes.find((n) => n.id === s.note);
    if (!note) return unavailable('引用的笔记已移除或未导入。');
    const kind = note.type === 'photo' ? '照片' : note.type === 'ink' ? '批注' : '笔记';
    if (s.kind !== kind || note.time !== s.time || pageOf(l, note) !== s.page)
      return unavailable('这条笔记的类型或位置已改变。');
    fields.push({ text: note.text, label: kind === '照片' ? '照片说明' : kind });
    if (note.ocr) fields.push({ text: note.ocr, label: '图片识别文字' });
  }
  // Hints intentionally omit text. Neither label nor an empty-string match
  // is a quote, but the original, validated page can still be opened.
  if (!quote) return { state: 'position', message: '这次讲解只保留了来源位置，没有附上引文。' };
  const hits = fields.filter((field) => field.text.includes(quote));
  if (!hits.length) {
    // pageSource is a whitespace-folded, sometimes truncated page preview.
    // Do not strip ellipses and guess a substring elsewhere in the document.
    if (s.kind === '课件' && pageSource(l, s.page).quote === quote)
      return { state: 'preview', message: '这是页首摘要，已合并空白或截短。' };
    return unavailable('原位置已找不到这段引文，内容可能已校订。');
  }
  const { text, label, cue } = hits[0];
  const at = text.indexOf(quote);
  // A heading copied to slide.title is a single visible source, not two
  // independent mentions. An additional occurrence in the body still fails.
  const copiedTitle =
    s.kind === '课件' && !l.sample && hits.length === 2 && slideTarget(slide, quote, false).title;
  if ((!copiedTitle && hits.length !== 1) || text.indexOf(quote, at + 1) !== -1)
    return unavailable('同一来源有多处相同文字，无法确定引用的是哪一处。');
  const match = surroundings(text, at, quote);
  if (s.kind === '课件' && match.before) {
    // The reader displays the Markdown heading separately from the body.
    const heading = /^#{1,6}\s+([^\n]+)\n+/.exec(match.before);
    if (heading && heading[1].trim() === slide.title.trim())
      match.before = match.before.slice(heading[0].length);
  }
  let message: string | undefined;
  if (cue) {
    const i = l.cues.indexOf(cue, cueIndex);
    const prev = l.cues[i - 1],
      next = l.cues[i + 1];
    if (!match.before.trim() && prev && cue.start - prev.end <= 10 && pageAt(l, prev.start) === s.page)
      match.previous = prev;
    if (!match.after.trim() && next && next.start - cue.end <= 10 && pageAt(l, next.start) === s.page)
      match.next = next;
    if (cue.origin === 'asr') message = '自动转写，建议对照录音核实。';
  } else if (label === '图片识别文字') message = '图片识别可能有误，请对照原图。';
  return { state: 'found', match, label, message };
}

// Historical evidence remains invalid. This is only a possible reading
// location: keep every part of the saved identity except the assigned page.
function currentPage(l: Lesson, s: Source) {
  if (
    s.lesson !== l.id ||
    !l.slides[s.page] ||
    !s.quote.trim() ||
    !Number.isFinite(s.time) ||
    s.time < 0 ||
    s.time > l.duration ||
    s.kind === '课件' ||
    s.kind === '词条'
  )
    return;
  const page = pageAt(l, s.time);
  if (page === s.page) return;
  if (s.kind === '转写') {
    if (s.note != null || s.time >= l.duration) return;
    // A time-only link must land on one speaking row. A second speaker
    // starting at the same instant or still speaking makes that ambiguous.
    let found = false;
    for (const cue of l.cues) {
      if (cue.start > s.time) break;
      if (cue.start === s.time) {
        if (found || cue.end <= s.time) return;
        found = true;
      } else if (cue.end > s.time) return;
    }
    if (!found) return;
  } else {
    if (!s.note) return;
    const notes = l.notes.filter((n) => n.id === s.note);
    if (notes.length !== 1 || notes[0].pinnedPage != null) return;
  }
  return page;
}

// Only an explicitly opened, temporary reading copy can point back to the
// original object. Nothing is written into an answer, note, or learning pack.
const reviewed = new WeakMap<Source, Source>();

export function movedCitation(l: Lesson, saved: Source) {
  if (reviewed.has(saved)) return;
  const page = currentPage(l, saved);
  if (page == null) return;
  const source = Object.freeze({ ...saved, page });
  const result = resolveCitation(l, source);
  if (result.state !== 'found' || result.match.quote !== saved.quote) return;
  return {
    source,
    result,
    open() {
      reviewed.set(source, saved);
      return source;
    },
  };
}

export function reviewedReference(l: Lesson, refs: Source[] | undefined, source: Source) {
  const saved = reviewed.get(source);
  return !!saved && !!refs?.includes(saved) && currentPage(l, saved) === source.page;
}

export function citationTime(l: Lesson | undefined, s: Source) {
  if (!l?.slides[s.page] || !(l.audio || l.cues.length) || s.time >= l.duration) return;
  const row = timeline(l)[s.page];
  if (row.unseen) return;
  if (s.kind === '课件' || s.kind === '词条') {
    if (pageAt(l, s.time) !== s.page) return;
    return s.time === row.start ? '页首' : '页内';
  }
  return s.kind === '转写' ? '句首' : '记录';
}
