import { check, format, ReaderError, type Page } from '../reader/common.ts';
import { readers } from '../reader/modules.ts';

// Only rasterize the page requested by this note. Do not screen-capture a
// mounted reader: it can be showing another page while a recording advances.
export const blank = { width: 1440, height: 920 };
export type Paper = { width: number; height: number; image?: HTMLImageElement };

export function size(w: number, h: number) {
  check(w > 0 && h > 0 && Number.isFinite(w + h), '无法读取这一页的尺寸。');
  const k = Math.min(2400 / w, 3000 / h, Math.sqrt(3_200_000 / w / h));
  const width = Math.round(w * k),
    height = Math.round(h * k);
  check(Math.min(width, height) >= 128, '这页过长，请先将它分成几页。');
  return { width, height };
}

function canvas(w: number, h: number) {
  const result = document.createElement('canvas');
  result.width = w;
  result.height = h;
  const ctx = result.getContext('2d');
  check(ctx, '没有足够的绘图空间，请关闭其他页面后重试。');
  return ctx;
}
export function png(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b?.size ? resolve(b) : reject(Error('图片保存失败，请再试一次。'))), 'image/png'),
  );
}

export async function compose(paper: Paper, ink: HTMLCanvasElement) {
  const { width, height, image } = paper;
  const ctx = canvas(width, height);
  try {
    if (image) ctx.drawImage(image, 0, 0, width, height);
    else {
      ctx.fillStyle = '#fffefb';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#dce1ee';
      for (let i = 24; i < width; i += 36)
        for (let j = 24; j < height; j += 36) {
          ctx.beginPath();
          ctx.arc(i, j, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
    }
    ctx.drawImage(ink, 0, 0);
    return await png(ctx.canvas);
  } finally {
    ctx.canvas.width = ctx.canvas.height = 0;
  }
}

async function decode(src: string, signal: AbortSignal) {
  const image = new Image();
  // Replace the pending request rather than removing src: Chromium can
  // otherwise retain a detached image after an interrupted decode.
  const cancel = () => {
    image.src = 'data:,';
  };
  signal.throwIfAborted();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    image.src = src;
    await image.decode();
    signal.throwIfAborted();
    return image;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
export function release(p: Paper) {
  if (p.image) {
    URL.revokeObjectURL(p.image.src);
    p.image.removeAttribute('src');
  }
}

export async function inlineSlide(
  page: Page,
  signal: AbortSignal,
  output?: { width: number; height: number },
) {
  // PPTX is a static HTML/SVG scene, unlike PDF's ready-made canvas. Copy
  // only that scene into an image document with no active content or links.
  const root = page.element.cloneNode(true) as HTMLElement;
  const tooBig = '本页对象过多，请先导成 PDF 再批注。';
  check(root.querySelectorAll('*').length <= 20000, tooBig);
  root
    .querySelectorAll('script,link,meta,iframe,object,embed,style,source,audio,video,animate,set')
    .forEach((n) => n.remove());
  root.style.font = '16px Arial, "Microsoft YaHei", sans-serif';
  root.style.color = 'black';
  const images = new Map<string, string>();
  const edge = output ? Math.max(output.width, output.height) : Infinity;
  let total = 0;
  function add(canvas: HTMLCanvasElement) {
    check(canvas.width * canvas.height <= 4_000_000, tooBig);
    const src = canvas.toDataURL('image/png');
    total += src.length;
    check(src.length > 10 && total <= 12 * 1024 * 1024, tooBig);
    return src;
  }
  async function local(src: string) {
    if (src.startsWith('#')) return src;
    check(
      src.startsWith('blob:' + location.origin + '/') || src.startsWith('data:image/'),
      '仅支持课件内嵌图片，请先导成 PDF。',
    );
    let value = images.get(src);
    if (!value) {
      const image = await decode(src, signal);
      const { naturalWidth: w, naturalHeight: h } = image;
      check(w && h);
      const k = Math.min(1, 2400 / w, 3000 / h, Math.sqrt(3_200_000 / w / h), edge / Math.max(w, h));
      const ctx = canvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
      try {
        ctx.drawImage(image, 0, 0, ctx.canvas.width, ctx.canvas.height);
        value = add(ctx.canvas);
        images.set(src, value);
      } finally {
        ctx.canvas.width = ctx.canvas.height = 0;
      }
    }
    return value;
  }
  // Charts can release their backing store on the first detached layout.
  // Freeze them before asynchronous media decoding.
  const frozen = new Set<Element>();
  const charts = page.element.querySelectorAll('canvas');
  root.querySelectorAll('canvas').forEach((c, i) => {
    const img = document.createElement('img');
    img.style.cssText = c.style.cssText;
    img.src = add(charts[i]);
    frozen.add(img);
    c.replaceWith(img);
  });
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (frozen.has(el)) continue;
    signal.throwIfAborted();
    for (const attr of Array.from(el.attributes)) {
      const name = attr.localName;
      if (name.startsWith('on') || ['srcset', 'target', 'action', 'formaction'].includes(name))
        el.removeAttributeNode(attr);
      else if (name === 'href' || name === 'src') {
        if (el.localName === 'img' || el.localName === 'image') attr.value = await local(attr.value);
        else if (!attr.value.startsWith('#')) el.removeAttributeNode(attr);
      } else if (/url\(/i.test(attr.value)) {
        for (const match of attr.value.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) {
          if (!match[1].startsWith('#'))
            attr.value = attr.value.replace(match[0], 'url("' + (await local(match[1])) + '")');
        }
      }
    }
  }

  const markup = new XMLSerializer().serializeToString(root);
  check(markup.length < 16 * 1024 * 1024, tooBig);
  const { width, height } = output ?? size(page.width, page.height);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${page.width} ${page.height}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;
  // A fully self-contained data image keeps the result origin-clean in
  // Chromium. A blob: SVG containing foreignObject would taint the canvas.
  const uri = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([svg], { type: 'image/svg+xml' }));
  });
  return decode(uri, signal);
}

export async function snapshot(file: File, index: number, signal: AbortSignal): Promise<Paper> {
  const ppt = format(file) === 'pptx';
  let page: Page | undefined;
  try {
    const result = ppt
      ? await (await readers.powerpoint()).pptxPage(file, index, signal, () => {})
      : format(file) === 'lens'
        ? await (await readers.lens()).lensPage(file, index, signal)
        : await (await readers.pdf()).pdfPage(file, index, signal);
    check('element' in result, '课程包没有附上这一页的 PDF，请改用空白纸。');
    page = result;
    signal.throwIfAborted();
    const source = ppt ? await inlineSlide(page, signal) : page.element.querySelector(':scope > canvas');
    check(
      source instanceof HTMLImageElement || source instanceof HTMLCanvasElement,
      '无法取得这一页的图像。',
    );
    const { width, height } = size(page.width, page.height);
    const ctx = canvas(width, height);
    let blob: Blob;
    try {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(source, 0, 0, width, height);
      blob = await png(ctx.canvas);
    } finally {
      ctx.canvas.width = ctx.canvas.height = 0;
    }
    signal.throwIfAborted();
    const url = URL.createObjectURL(blob);
    try {
      return { width, height, image: await decode(url, signal) };
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof ReaderError) throw error;
    throw Error(
      ppt ? '无法生成这一页的静态图，请导出为 PDF 再批注。' : '无法读取这一页的图像，请使用空白纸。',
      { cause: error },
    );
  } finally {
    page?.dispose?.();
  }
}
