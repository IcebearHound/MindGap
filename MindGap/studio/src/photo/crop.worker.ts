import { destination, fit, original, oriented, type Size } from './geometry.ts';
import { checkSize, dimensions } from './limits.ts';
import { rectify, region, contrast } from './sample.ts';
import type { Request, Reply, Render } from './decode.ts';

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
async function open(file: Blob) {
  if (!file.size || file.size > 50 * 1024 * 1024) throw Error('请选择非空且不超过 50 MB 的照片。');
  checkSize(dimensions(await file.slice(0, 1024 * 1024).arrayBuffer()));
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw Error('此设备无法读取照片。可改用 JPG 或 PNG，再尝试框选。');
  });
  try {
    const size = { width: bitmap.width, height: bitmap.height };
    checkSize(size);
    const preview = fit(size.width, size.height, 1800, 1500000);
    const ctx = surface(preview);
    ctx.drawImage(bitmap, 0, 0, preview.width, preview.height);
    camera = bitmap;
    send({ kind: 'opened', size, image: ctx.canvas.transferToImageBitmap() });
  } catch (e) {
    bitmap.close();
    throw e;
  }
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
  try {
    if (data.kind === 'open') return await open(data.file);
    if (!camera) throw Error('请先选择照片。');
    const canvas = warp(camera, data);
    try {
      const photo = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
      if (!photo.size || !['image/jpeg', 'image/png'].includes(photo.type))
        throw Error('导出失败，请重新选择照片。');
      send({ kind: 'result', photo, size: { width: canvas.width, height: canvas.height } });
    } finally {
      canvas.width = canvas.height = 1;
    }
  } catch (e) {
    const message =
      e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
        ? e.message
        : '照片处理失败，请缩小选框或改用较小的副本。';
    send({ kind: 'error', message });
  }
};
