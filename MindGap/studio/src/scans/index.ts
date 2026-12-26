import type { Slide } from '../core/model.ts';
import { recognizePhoto } from '../perception/index.ts';
import { maxPages, maxPdf, messageFor, ReaderError, type ReadOptions } from '../reader/common.ts';

export const SCAN_BATCH_SIZE = 12;
export type ScanResult = { page: number; text: string; warning?: string; preview?: Blob; hasNotes?: boolean };
export type ScanOptions = ReadOptions & { slides?: readonly Pick<Slide, 'text'>[] };
type Render = (page: number) => Promise<{ image: Blob; preview?: Blob } | null>;

// readPptx appends speaker notes behind this exact delimiter. A notes-only
// page has no slide body; keep the entire block out of the OCR draft.
const notesOnly = (text: string) => text.startsWith('演讲者备注：\n');
export function needsScan(text: string, pptx: boolean) {
  return !text.trim() || (pptx && notesOnly(text));
}

function raster(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ReaderError('页面转图失败，请重新导出 PDF。'))),
      'image/png',
    );
  });
}

// Reuse the reader's PDF.js document lease, viewport limits, local assets and
// annotation policy. Release the detached preview before starting inference.
async function pdfImage(file: File, page: number, signal: AbortSignal) {
  const { pdfPage } = await import('../reader/pdf.ts');
  signal.throwIfAborted();
  const view = await pdfPage(file, page, signal);
  try {
    signal.throwIfAborted();
    if (view.element.textContent?.trim()) return null; // selectable text layer
    const canvas = view.element.querySelector('canvas');
    if (!canvas?.width || !canvas.height) throw new ReaderError('这一页无法绘制。');
    return { image: await raster(canvas) };
  } finally {
    view.dispose?.();
  }
}

async function scanOne(
  render: Render,
  page: number,
  signal: AbortSignal,
  update: (p: number, message: string) => void,
): Promise<ScanResult> {
  const warn = (warning: string) => ({ page, text: '', warning });
  let stage: 'render' | 'ocr' = 'render';
  try {
    const frame = await render(page);
    signal.throwIfAborted();
    if (!frame) return warn('原页有文字层，已保留。');
    stage = 'ocr';
    const text = (
      await recognizePhoto(frame.image, {
        signal,
        onProgress: (p, message) => update(0.2 + 0.8 * p, message || '正在识别'),
      })
    ).trim();
    if (!text) return warn('没有识别出清晰文字。');
    return frame.preview ? { page, text, preview: frame.preview } : { page, text };
  } catch (e) {
    signal.throwIfAborted();
    if (e instanceof ReaderError || (stage === 'ocr' && e instanceof Error)) return warn(e.message);
    return warn('原页读取失败，请检查课件是否完整。');
  }
}

// One batch is atomic for the caller: cancellation never writes partial data.
// Keep a single lifetime for all page leases so OCR time doesn't expire them.
async function scanBatch(
  file: File,
  pages: number[],
  options: ScanOptions,
  pptx: boolean,
): Promise<ScanResult[]> {
  const { signal, onProgress, slides } = options;
  if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
  const selected = [...new Set(pages)];
  if (selected.length > SCAN_BATCH_SIZE) throw new Error(`每批最多识别 ${SCAN_BATCH_SIZE} 页，请分批操作。`);
  if (selected.some((n) => !Number.isInteger(n) || n < 0 || n >= maxPages))
    throw new Error('页码无效，请重新选择。');
  if (!selected.length) return [];
  if (pptx && !file.size) throw new Error('请选择非空的 PPTX。');
  if (!pptx && (!file.size || file.size > maxPdf)) throw new Error('请选择非空且不超过 192 MB 的 PDF。');
  const lifetime = new AbortController();
  const cancel = () => lifetime.abort();
  const stop = lifetime.signal;
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    onProgress?.(0, pptx ? '正在检查 PPTX' : '正在检查 PDF');
    stop.throwIfAborted();
    let render: Render;
    if (pptx) {
      const { openSlideImages } = await import('./pptx.ts');
      try {
        render = await openSlideImages(file, stop);
      } catch (error) {
        stop.throwIfAborted();
        throw messageFor(error, '无法打开演示文稿，请检查 PPTX 是否完整。');
      }
    } else {
      const header = await file.slice(0, 1024).text();
      stop.throwIfAborted();
      if (!header.includes('%PDF-')) throw new Error('无法识别 PDF 文件，请检查文件格式。');
      render = (page) => pdfImage(file, page, stop);
    }
    const rows: ScanResult[] = [];
    for (const [i, page] of selected.entries()) {
      const update = (p: number, message: string) => {
        if (!stop.aborted)
          onProgress?.(
            (i + p) / selected.length,
            `第 ${page + 1} 页 · ${message}（${i + 1}/${selected.length}）`,
          );
      };
      update(0, '正在读取原页');
      stop.throwIfAborted();
      const current = slides?.[page]?.text ?? '';
      const row = needsScan(current, pptx)
        ? await scanOne(render, page, stop, update)
        : { page, text: '', warning: '课件已有文字，已保留。' };
      if (pptx && row.text && notesOnly(current)) row.hasNotes = true;
      stop.throwIfAborted();
      rows.push(row);
      update(1, row.warning || '识别完成');
      stop.throwIfAborted();
    }
    return rows;
  } finally {
    signal?.removeEventListener('abort', cancel);
    lifetime.abort();
  }
}

export const scanPdf = (file: File, pages: number[], options: ScanOptions = {}) =>
  scanBatch(file, pages, options, false);
export const scanPptx = (file: File, pages: number[], options: ScanOptions = {}) =>
  scanBatch(file, pages, options, true);

// Recheck the current state at commit time: a user may have typed a correction
// while OCR was running. Never mutate the input or overwrite an existing title.
export function mergeScans(slides: readonly Slide[], results: readonly ScanResult[]): Slide[] {
  const recognized = new Map(results.map((r) => [r.page, r]));
  return slides.map((slide, page) => {
    const row = recognized.get(page);
    if (!row || row.warning || !needsScan(slide.text, !!row.hasNotes)) return slide;
    const text = row.text.trim();
    if (!text) return slide;
    const title =
      slide.title.trim() && slide.title !== slide.source
        ? slide.title
        : Array.from(text.split(/\r?\n/, 1)[0]).slice(0, 80).join('');
    const body = slide.text.trim() ? text + '\n' + slide.text : text;
    if (body.length > 500000) throw Error(`P${page + 1} 文字过长，请缩短或跳过本页。`);
    return { ...slide, title, text: body };
  });
}
