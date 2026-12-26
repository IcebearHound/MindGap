import { check, ReaderError, maxPdf, type ReadOptions } from './common';
import type { Lens, Response } from './lens.worker';

const cached = new WeakMap<File, Lens>();

export async function readLens(file: File, { signal, onProgress }: ReadOptions) {
  signal?.throwIfAborted();
  const previous = cached.get(file);
  if (previous) return previous;
  const worker = new Worker(new URL('./lens.worker.ts', import.meta.url), { type: 'module' });
  let abort: (() => void) | undefined;
  try {
    const lens = await new Promise<Lens>((resolve, reject) => {
      abort = () => reject(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      worker.onerror = worker.onmessageerror = () =>
        reject(new ReaderError('课程包解析中断，请检查内存或分章导出。'));
      worker.onmessage = ({ data }: MessageEvent<Response>) => {
        if ('value' in data) resolve(data.value);
        else if ('error' in data) reject(new ReaderError(data.error));
        else onProgress?.(data.fraction, data.message);
      };
      worker.postMessage(file);
    });
    cached.set(file, lens);
    return lens;
  } finally {
    if (abort) signal?.removeEventListener('abort', abort);
    worker.terminate();
  }
}

export async function lensPage(file: File, index: number, signal: AbortSignal) {
  const { course, pages } = await readLens(file, { signal });
  signal.throwIfAborted();
  const ref = pages[index];
  check(ref, '课程包中没有这一页。');
  const part = ref.pdf;
  if (!part) return { text: course.slides[index].text, notice: '课程包未附本页的 PDF，以下为包内文字。' };
  const [{ pdfPage }, { archive }] = await Promise.all([import('./pdf'), import('./archive')]);
  const page = await pdfPage(file, ref.index, signal, {
    key: part,
    count: ref.count,
    read: async (lifetime) => (await archive(file, lifetime)).bytes(part, maxPdf),
  });
  // LectureLens stores x, y, width and height in ten-thousandths.
  for (const [name, x, y, w, h, inverse] of ref.hits) {
    const mark = document.createElement('button');
    mark.type = 'button';
    mark.className = 'mg-reader-hit' + (inverse ? ' mg-reader-inverse' : '');
    mark.dataset.term = name;
    mark.setAttribute('aria-label', '解释：' + name);
    mark.title = name;
    Object.assign(mark.style, {
      left: x / 100 + '%',
      top: y / 100 + '%',
      width: w / 100 + '%',
      height: h / 100 + '%',
    });
    page.element.append(mark);
  }
  return page;
}
