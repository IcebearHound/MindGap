import { maxPdf, MiB, format, check, ReaderError } from '../reader/common.ts';
import { dimensions, checkSize } from './limits.ts';
import { projectionSearch, type Frame } from './partial.ts';
import { describe, visualHeight, visualWidth, type Matches } from './visual.ts';

export const reviewSize = 80;
export type Review = { first: number; end: number };
export type PageResult = Matches & { skipped: number[]; distinct?: number };

// Keep raw pixels and document objects within one comparison. Both
// reference and query are normalized to the same full-page rectangle.
function pixels(source: ImageBitmap | HTMLCanvasElement) {
  const sample = document.createElement('canvas');
  sample.width = visualWidth;
  sample.height = visualHeight;
  try {
    const ctx = sample.getContext('2d', { alpha: false, willReadFrequently: true });
    check(ctx, '浏览器无法读取图像，请更新后重试。');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, visualWidth, visualHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, visualWidth, visualHeight);
    return {
      pixels: ctx.getImageData(0, 0, visualWidth, visualHeight).data,
      aspect: source.width / source.height,
    };
  } finally {
    sample.width = 0;
  }
}

export async function imageSamples(file: Blob, signal: AbortSignal) {
  signal.throwIfAborted();
  check(file.size > 0 && file.size <= 50 * MiB, '请使用 50 MB 以内的完整照片。');
  checkSize(dimensions(await file.slice(0, MiB).arrayBuffer()));
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new ReaderError('无法打开这张照片，请改用 JPG 或 PNG。');
  });
  try {
    signal.throwIfAborted();
    checkSize(bitmap);
    return pixels(bitmap);
  } finally {
    bitmap.close();
  }
}

type Sample = (page: number) => Promise<Frame>;
type Render = (page: number) => Promise<HTMLCanvasElement>;
function raster(read: Render): Sample {
  return async (page) => {
    const canvas = await read(page);
    try {
      return pixels(canvas);
    } finally {
      canvas.width = 0;
    }
  };
}

export async function pageSamples(file: File, signal: AbortSignal): Promise<Sample> {
  signal.throwIfAborted();
  switch (format(file)) {
    case 'pdf': {
      const { projectionPages } = await import('../reader/pdf.ts');
      return raster(await projectionPages(file, signal));
    }
    case 'lens': {
      const [{ readLens }, { archive }, { projectionPages }] = await Promise.all([
        import('../reader/lens.ts'),
        import('../reader/archive.ts'),
        import('../reader/pdf.ts'),
      ]);
      const { pages } = await readLens(file, { signal });
      let current: { name: string; read: Sample } | undefined;
      let section: AbortController | undefined;
      // A course pack may span multiple PDFs. Release the previous PDF as
      // soon as its run ends, rather than retaining every chapter at once.
      signal.throwIfAborted();
      signal.addEventListener('abort', () => section?.abort(), { once: true });
      return async (page) => {
        signal.throwIfAborted();
        const ref = pages[page];
        const name = ref?.pdf;
        check(name, '这一页没有随课程包附带原稿。');
        if (current?.name !== name) {
          section?.abort();
          current = undefined;
          section = new AbortController();
          const read = await projectionPages(file, section.signal, {
            key: name,
            count: ref.count,
            read: async (lifetime) => (await archive(file, lifetime)).bytes(name, maxPdf),
          });
          current = { name, read: raster(read) };
        }
        return current.read(ref.index);
      };
    }
    case 'pptx': {
      // Use the same visibility, crop, size and relationship checks as OCR.
      // Never compare a hidden original graphic with a student's photo.
      const { openSlideImages } = await import('../scans/pptx.ts');
      const image = await openSlideImages(file, signal);
      // A static composition can also be a reference. Only use the local
      // reader's visible scene, not individual pictures or text from a slide.
      const scene = raster(async (page) => {
        const { pptxProjection } = await import('../reader/projection.ts');
        return pptxProjection(file, page, signal);
      });
      return async (page) => {
        try {
          return await imageSamples((await image(page)).preview, signal);
        } catch (e) {
          signal.throwIfAborted();
          if (!(e instanceof ReaderError)) throw e;
          return scene(page);
        }
      };
    }
    default:
      throw new ReaderError('需要 PDF、PPTX 或含原页的课程包。');
  }
}

export function sections(count: number): Review[] {
  return Array.from({ length: Math.ceil(count / reviewSize) }, (_, i) => ({
    first: i * reviewSize,
    end: Math.min((i + 1) * reviewSize, count),
  }));
}

export async function comparePhoto(
  query: Blob,
  file: File,
  range: Review,
  signal: AbortSignal,
  update: (done: number) => void,
): Promise<PageResult> {
  return (await compareViews(query, file, range, signal, update)).value;
}

// Only one rendering of each page, even if we are cross-checking an
// uncertain frame against the uncropped photograph. Keep no page images.
export async function compareViews(
  query: Blob,
  file: File,
  range: Review,
  signal: AbortSignal,
  update: (done: number) => void,
  candidate?: Blob,
): Promise<{ source: Blob; value: PageResult }> {
  const stop = new AbortController();
  const abort = () => stop.abort();
  signal.throwIfAborted();
  signal.addEventListener('abort', abort, { once: true });
  try {
    const match = projectionSearch(await imageSamples(query, stop.signal));
    const trial = candidate && projectionSearch(await imageSamples(candidate, stop.signal));
    const sample = await pageSamples(file, stop.signal);
    const skipped: number[] = [];
    let last = performance.now();
    for (let page = range.first; page < range.end; page++) {
      signal.throwIfAborted();
      let data;
      try {
        data = await sample(page);
      } catch (e) {
        signal.throwIfAborted();
        if (e instanceof ReaderError) skipped.push(page);
        else throw new ReaderError('暂时无法读取第 ' + (page + 1) + ' 页。请检查原件或重试。', { cause: e });
      }
      if (data) {
        const description = describe(data.pixels);
        match.add(page, description, data.aspect);
        trial?.add(page, description, data.aspect);
      }
      if (performance.now() - last > 35 || page === range.end - 1) {
        update(page + 1 - range.first);
        await new Promise((r) => setTimeout(r, 0));
        last = performance.now();
      }
    }
    signal.throwIfAborted();
    const result = match.result();
    const proof = !skipped.length && !result.pages.length ? trial?.distinctPage() : undefined;
    if (candidate && trial && proof != null)
      return { source: candidate, value: { ...trial.result(), skipped, distinct: proof } };
    const distinct = skipped.length ? undefined : match.distinctPage();
    return { source: query, value: { ...result, skipped, ...(distinct == null ? {} : { distinct }) } };
  } finally {
    signal.removeEventListener('abort', abort);
    stop.abort();
  }
}
