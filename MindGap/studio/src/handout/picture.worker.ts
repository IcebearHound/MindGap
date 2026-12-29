import { dimensions, checkSize } from '../photo/limits.ts';
import { fit } from '../photo/geometry.ts';
import { limit } from './limits.ts';
import { render } from './worker.ts';

async function pixels(file: Blob, ink: boolean) {
  if (!file.size || file.size > limit.photo) throw Error('图片为空或超过 32 MB。');
  checkSize(dimensions(await file.slice(0, 1024 * 1024).arrayBuffer()));
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    checkSize(bitmap);
    const { width, height } = fit(bitmap.width, bitmap.height, 1900, 2400000);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw Error('此设备无法处理图片。');
    // Rebuild the visible pixels against paper, including for a transparent
    // drawing. Never forward the original, hidden RGB, EXIF or other metadata.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: ink ? 'image/png' : 'image/jpeg', quality: 0.92 });
    if (!blob.size || !['image/jpeg', 'image/png'].includes(blob.type)) throw Error('图片转换失败。');
    return blob;
  } finally {
    bitmap.close();
  }
}

const encode = render('image', (task) => pixels(task.file, task.ink));
self.onmessage = ({ data }) => encode(data);
