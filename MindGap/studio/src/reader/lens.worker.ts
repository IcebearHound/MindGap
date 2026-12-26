import { archive } from './archive';
import {
  check,
  clean,
  progress,
  fileTitle,
  source,
  maxPages,
  MiB,
  ReaderError,
  type Course,
  type ReadOptions,
} from './common';

export type Hit = [term: string, x: number, y: number, w: number, h: number, inverse?: number];
type LensPage = {
  n: number;
  title?: string;
  section?: string;
  text: string;
  ocr?: string;
  passages?: [number, number, string, number][];
  ligatures?: [string, string][];
  hits?: Hit[];
};
type Deck = { id: string; title?: string; filename?: string; count: number; pages: LensPage[] };
type Index = {
  id: string;
  decks: Deck[];
  terms: { name: string; meaning: string }[];
};
type PageRef = { pdf?: string; index: number; count: number; hits: Hit[] };
export type Lens = { course: Course; pages: PageRef[] };

// Replacements are half-open spans in ORIGINAL line numbers. Never use them
// for geometry: the PDF text and hit rectangles remain in source coordinates.
function readingText(page: LensPage) {
  let value = page.text;
  if (page.passages?.length) {
    const lines = page.text.split('\n'),
      out: string[] = [];
    let previous = 0;
    for (const passage of page.passages) {
      check(Array.isArray(passage));
      const [from, to, replacement] = passage;
      check(
        Number.isInteger(from) &&
          Number.isInteger(to) &&
          from >= previous &&
          to > from &&
          to <= lines.length &&
          typeof replacement === 'string',
      );
      if (from > previous) out.push(lines.slice(previous, from).join('\n'));
      out.push(replacement);
      previous = to;
    }
    if (previous < lines.length) out.push(lines.slice(previous).join('\n'));
    value = out.join('\n');
  }
  if (page.ligatures?.length) {
    const repairs = new Map<string, string>();
    for (const [old, repaired] of page.ligatures) {
      if (
        typeof old === 'string' &&
        /^[A-Za-z]+[↵✏][A-Za-z]+$/.test(old) &&
        old.replace('↵', 'ff').replace('✏', 'ffl') === repaired
      )
        repairs.set(old, repaired);
    }
    value = value.replace(/[A-Za-z]+[↵✏][A-Za-z]+/g, (s) => repairs.get(s) ?? s);
  }
  return value.trim() || clean(page.ocr);
}
function validHit(hit: Hit) {
  return (
    Array.isArray(hit) &&
    clean(hit[0]) &&
    hit.slice(1, 5).every(Number.isFinite) &&
    hit[1] >= 0 &&
    hit[2] >= 0 &&
    hit[3] > 0 &&
    hit[4] > 0 &&
    hit[1] + hit[3] <= 10001 &&
    hit[2] + hit[4] <= 10001
  );
}
async function readLens(file: File, options: ReadOptions) {
  progress(options, 0.05, '正在核对课程包');
  const zip = await archive(file, options.signal);
  const manifest = JSON.parse(await zip.text('manifest.json', 4 * MiB));
  check(
    manifest?.format === 'LectureLens' && manifest.version === 1,
    '请使用 LectureLens 导出的 v1 课程包。',
  );
  const c = manifest.course;
  check(c?.id && Number.isInteger(c.pages) && c.pages > 0 && Number.isInteger(c.decks) && c.decks > 0);
  check(c.pages <= maxPages, '课程包页数过多，请按章节导出。');
  // The atlas has many derived titles. Only explicit title edits override the
  // book, and never the course sequence, source page numbers or PDF geometry.
  progress(options, 0.15, '正在读取课程校正');
  const edits = zip.files.has('indexes.json')
    ? JSON.parse(await zip.text('indexes.json', 96 * MiB)).edits
    : undefined;
  progress(options, 0.32, '正在读取课件与术语');
  const book: Index = JSON.parse(await zip.text('book.json', 96 * MiB));
  check(
    book?.id === c.id &&
      Array.isArray(book.decks) &&
      book.decks.length === c.decks &&
      Array.isArray(book.terms) &&
      (manifest.counts?.terms === undefined || manifest.counts.terms === book.terms.length),
  );
  check(
    manifest.documents === undefined ||
      (Array.isArray(manifest.documents) && manifest.documents.length === c.decks),
  );
  const course: Course = { title: clean(c.name) || fileTitle(file), slides: [], terms: [] };
  const pages: PageRef[] = [];
  const seen = new Set<string>();
  for (const [i, deck] of book.decks.entries()) {
    const id = deck.id;
    if (id !== undefined) {
      check(typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id) && !seen.has(id));
      seen.add(id);
    }
    if (manifest.documents) check(id && id === manifest.documents[i]?.id);
    check(Array.isArray(deck.pages) && deck.count > 0 && deck.count === deck.pages.length);
    const deckName = clean(deck.title) || clean(deck.filename) || course.title;
    const path = `docs/${id}/document.pdf`;
    const pdf = id && zip.files.has(path) ? path : undefined;
    progress(options, 0.6 + (0.35 * i) / c.decks, `正在整理第 ${i + 1} 份资料`);
    for (const [index, page] of deck.pages.entries()) {
      check(page?.n === index + 1 && typeof page.text === 'string' && pages.length < c.pages);
      check(!page.passages || Array.isArray(page.passages));
      const label = source(deckName, page.n);
      course.slides.push({
        title: clean(edits?.[id]?.[page.n]?.title) || clean(page.title) || clean(page.section) || label,
        source: label,
        text: readingText(page),
      });
      const hits = Array.isArray(page.hits) ? page.hits.filter(validHit) : [];
      check(hits.length < 10000, '本页术语标记过多，请减少标注后重新导出。');
      pages.push({ pdf, index, count: deck.count, hits });
    }
  }
  check(pages.length === c.pages);
  for (const entry of book.terms) {
    const term = clean(entry.name),
      definition = clean(entry.meaning);
    if (term && definition) course.terms.push({ term, definition });
  }
  return { course, pages };
}

// Archive inflation, UTF-8 decoding and large JSON trees stay in the worker.
// Only the lean search index and page-to-document mapping cross into the UI.
export type Response = { fraction: number; message?: string } | { error: string } | { value: Lens };
function send(response: Response) {
  self.postMessage(response);
}
self.onmessage = async ({ data }: MessageEvent<File>) => {
  try {
    const value = await readLens(data, { onProgress: (fraction, message) => send({ fraction, message }) });
    send({ value });
  } catch (e) {
    send({ error: e instanceof ReaderError ? e.message : '课程包读取失败，请重新导出 .lens 文件。' });
  }
};
