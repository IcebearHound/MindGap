import { destination, fit, original, oriented, type Size } from './geometry.ts';
import { checkSize, dimensions } from './limits.ts';
import { rectify, region, contrast } from './sample.ts';
import { editorHints } from './tapFrame.ts';
import { boardFrame } from './board.ts';
import { suggestFrame } from './autoFrame.ts';
import type { Request, Reply, Render, Suggestion } from './decode.ts';

let camera: ImageBitmap | undefined;
function send(reply: Reply) {
  self.postMessage(reply, { transfer: reply.kind === 'opened' ? [reply.image] : [] });
}
function surface({ width, height }: Size) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) throw Error('此设备无法处理照片，请直接使用原图。');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  return ctx;
}
async function decode(file: Blob) {
  if (!file.size || file.size > 50 * 1024 * 1024) throw Error('请选择非空且不超过 50 MB 的照片。');
  checkSize(dimensions(await file.slice(0, 1024 * 1024).arrayBuffer()));
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw Error('此设备无法读取照片。可改用 JPG 或 PNG，再尝试框选。');
  });
  try {
    checkSize(bitmap);
    return bitmap;
  } catch (e) {
    bitmap.close();
    throw e;
  }
}

function locate(image: ImageBitmap): Suggestion {
  try {
    return boardFrame(image);
  } catch {
    // A failure to recognise a board must not disable the manual editor.
    return 'unclear';
  }
}

async function open({ file, suggest, hints }: Extract<Request, { kind: 'open' }>) {
  const bitmap = await decode(file);
  const size = { width: bitmap.width, height: bitmap.height };
  const preview = fit(size.width, size.height, 1800, 1500000);
  const ctx = surface(preview);
  ctx.drawImage(bitmap, 0, 0, preview.width, preview.height);
  camera = bitmap;
  const suggestion = suggest ? locate(bitmap) : undefined;
  send({
    kind: 'opened',
    size,
    image: ctx.canvas.transferToImageBitmap(),
    suggestion,
    hints: hints && !Array.isArray(suggestion) ? editorHints(bitmap) : [],
  });
}

// Use only the bounding rectangle of the original capture. In particular,
// zooming into a small area must not magnify a screen-resolution thumbnail.
function warp(image: ImageBitmap, { points, turn, ratio, enhance }: Render) {
  const size = destination(points, oriented(image, turn), ratio);
  const r = region(original(points, turn), image);
  const source = surface(r.work);
  source.drawImage(image, r.x, r.y, r.w, r.h, 0, 0, r.work.width, r.work.height);
  const sample = source.getImageData(0, 0, r.work.width, r.work.height);
  source.canvas.width = source.canvas.height = 1;
  const output = new ImageData(size.width, size.height);
  rectify(sample, r.quad, output);
  if (enhance) contrast(output);
  const dest = surface(size);
  dest.putImageData(output, 0, 0);
  return dest.canvas;
}
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  let oneShot: ImageBitmap | undefined;
  try {
    if (data.kind === 'detect') {
      oneShot = data.image;
      checkSize(oneShot);
      return send({ kind: 'detected', suggestion: locate(oneShot) });
    }
    if (data.kind === 'open') return await open(data);
    let render: Render;
    let candidate = false;
    if (data.kind === 'prepare') {
      oneShot = await decode(data.file);
      let points = data.points ?? locate(oneShot);
      // Diagrams can have too few strokes to look like handwriting.
      // This second view remains private to the page matcher unless a
      // whole page in this lesson independently identifies the picture.
      if (points === 'unclear' && data.verify) {
        points = suggestFrame(oneShot, 0);
        candidate = true;
      }
      if (typeof points === 'string') return send({ kind: 'unchanged', reason: points });
      render = { points, turn: 0, ratio: 'auto', enhance: false };
    } else render = data;
    const source = oneShot ?? camera;
    if (!source) throw Error('请先选择照片。');
    const canvas = warp(source, render);
    try {
      const photo = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
      if (!photo.size || !['image/jpeg', 'image/png'].includes(photo.type))
        throw Error('导出失败，请重新选择照片。');
      send({
        kind: 'result',
        photo,
        size: { width: canvas.width, height: canvas.height },
        points: render.points,
        candidate,
      });
    } finally {
      canvas.width = canvas.height = 1;
    }
  } catch (e) {
    const message =
      e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
        ? e.message
        : '照片处理失败，请缩小选框或改用较小的副本。';
    send({ kind: 'error', message });
  } finally {
    oneShot?.close();
  }
};
