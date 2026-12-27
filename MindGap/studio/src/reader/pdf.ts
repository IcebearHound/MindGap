import {
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
  TextLayer,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  check,
  fileTitle,
  sharedSource,
  maxPdf,
  maxPages,
  MiB,
  progress,
  ReaderError,
  source,
  type Course,
  type ReadOptions,
  type Page,
} from './common';

const base = new URL('./reader/pdf/', document.baseURI).href;
GlobalWorkerOptions.workerSrc = base + 'worker.js';
type Embedded = { key: string; count: number; read: (signal: AbortSignal) => Promise<Uint8Array> };
const useDocument = sharedSource<PDFDocumentProxy>();

async function open(file: File, signal: AbortSignal, part?: Embedded) {
  signal.throwIfAborted();
  check(part || file.size <= maxPdf, '单份 PDF 请控制在 192 MB 以内，较大的教材请按章拆分。');
  const data = part ? await part.read(signal) : new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const task = getDocument({
    data,
    cMapUrl: base + 'cmaps/',
    standardFontDataUrl: base + 'standard_fonts/',
    iccUrl: base + 'iccs/',
    wasmUrl: base + 'wasm/',
    useWorkerFetch: true,
    maxImageSize: 48 * MiB,
    canvasMaxAreaInBytes: 24 * MiB,
    enableXfa: false,
    disableWorkerRendering: true,
  });
  signal.addEventListener(
    'abort',
    () => {
      task.destroy().catch((reason) => console.warn('PDF 资源释放失败', reason));
    },
    { once: true },
  );
  try {
    const doc = await task.promise;
    check(doc.numPages > 0 && doc.numPages <= maxPages, '此 PDF 为空或页数过多，请按章导出。');
    check(!part || part.count === doc.numPages, '课程包目录与 PDF 页数不一致，请重新导出。');
    return doc;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof ReaderError) throw error;
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new ReaderError('此 PDF 需要密码，请导入不带密码的副本。');
    }
    throw new ReaderError('PDF 无法读取，请检查文件是否完整。', { cause: error });
  }
}

async function extract(page: PDFPageProxy, label: string) {
  const { items } = await page.getTextContent();
  const lines: { text: string; size: number }[] = [];
  let line = '',
    size = 0;
  function flush() {
    if (line.trim()) lines.push({ text: line.trim(), size });
    line = '';
    size = 0;
  }
  for (const item of items) {
    if (!('str' in item)) continue;
    line += item.str;
    if (item.str.trim()) size = Math.max(size, item.height);
    if (item.hasEOL) flush();
  }
  flush();
  // Small running headers are often above a much larger actual slide title.
  const heading = lines
    .slice(0, 6)
    .filter((l) => !/^[\s\d/·—-]+$/.test(l.text))
    .sort((a, b) => b.size - a.size)[0];
  return {
    title: heading?.text.slice(0, 80) || label,
    text: lines.map((l) => l.text).join('\n'),
    source: label,
  };
}

export async function readPdf(file: File, options: ReadOptions): Promise<Course> {
  const stop = new AbortController();
  const cancel = () => stop.abort();
  progress(options, 0.02, '正在打开 PDF');
  options.signal?.addEventListener('abort', cancel, { once: true });
  try {
    const doc = await open(file, stop.signal);
    const title = fileTitle(file);
    const slides = [];
    for (let n = 1; n <= doc.numPages; n++) {
      progress(options, 0.06 + (0.93 * (n - 1)) / doc.numPages, `正在提取第 ${n} / ${doc.numPages} 页文字`);
      const page = await doc.getPage(n);
      try {
        slides.push(await extract(page, source(title, n)));
      } finally {
        page.cleanup();
      }
    }
    // Scans can legitimately have no selectable text. They still have pages.
    return { title, slides, terms: [] };
  } finally {
    options.signal?.removeEventListener('abort', cancel);
    stop.abort();
  }
}

// Reuse the PDF sandbox and cancellation path. Matching needs neither
// selectable text nor an annotation layer. The caller owns just one small
// canvas at a time and must release it before moving to the next page.
export async function projectionPages(file: File, signal: AbortSignal, part?: Embedded) {
  const doc = await useDocument(file, part?.key ?? '', (lifetime) => open(file, lifetime, part), signal);
  signal.throwIfAborted();
  return async (index: number) => {
    signal.throwIfAborted();
    check(index >= 0 && index < doc.numPages, 'PDF 中没有这一页。');
    const page = await doc.getPage(index + 1);
    signal.throwIfAborted();
    const canvas = document.createElement('canvas');
    try {
      const natural = page.getViewport({ scale: 1 });
      const { width: w, height: h } = natural;
      check(w > 0 && h > 0 && Number.isFinite(w + h), '此 PDF 页面尺寸无效。');
      const viewport = page.getViewport({ scale: 640 / Math.max(w, h) });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const task = page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE });
      const cancel = () => task.cancel();
      signal.addEventListener('abort', cancel, { once: true });
      try {
        await task.promise;
        signal.throwIfAborted();
        return canvas;
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    } catch (e) {
      canvas.width = 0;
      throw e;
    } finally {
      page.cleanup();
    }
  };
}

export async function pdfPage(
  file: File,
  index: number,
  signal: AbortSignal,
  part?: Embedded,
): Promise<Page> {
  const doc = await useDocument(file, part?.key ?? '', (lifetime) => open(file, lifetime, part), signal);
  signal.throwIfAborted();
  check(index >= 0 && index < doc.numPages, 'PDF 中没有这一页。');
  const page = await doc.getPage(index + 1);
  signal.throwIfAborted();
  const natural = page.getViewport({ scale: 1 });
  const { width: w, height: h } = natural;
  check(w > 0 && h > 0 && Number.isFinite(w + h), '此 PDF 页面尺寸无效。');
  // One bounded backing store per visible page, independently of WebView DPR.
  const scale = Math.min(2560 / w, 3584 / h, Math.sqrt(4_000_000 / w / h));
  const viewport = page.getViewport({ scale });
  const { width, height } = viewport;
  const element = document.createElement('div');
  element.className = 'mg-reader-pdf';
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  canvas.setAttribute('aria-hidden', 'true');
  const overlay = document.createElement('div');
  overlay.className = 'mg-reader-layer';
  element.append(canvas, overlay);
  const task = page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE });
  const stop = () => task.cancel();
  signal.addEventListener('abort', stop, { once: true });
  function dispose() {
    signal.removeEventListener('abort', stop);
    canvas.width = canvas.height = 0;
    page.cleanup();
  }
  try {
    const [, content] = await Promise.all([task.promise, page.getTextContent()]);
    signal.throwIfAborted();
    if (content.items.length) {
      const text = new TextLayer({ container: overlay, textContentSource: content, viewport });
      // Set dimensions explicitly; CSS round() isn't in older Android WebViews.
      const total = scale * page.userUnit;
      overlay.style.setProperty('--mg-text-scale', String(total));
      const swapped = viewport.rotation % 180 !== 0;
      overlay.style.width = (swapped ? height : width) + 'px';
      overlay.style.height = (swapped ? width : height) + 'px';
      await text.render();
    }
    signal.removeEventListener('abort', stop);
    return { element, width, height, dispose };
  } catch (error) {
    stop();
    dispose();
    throw error;
  }
}
