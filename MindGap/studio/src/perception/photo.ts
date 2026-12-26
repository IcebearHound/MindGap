import { PerceptionError, type Progress } from './api.ts';
import { Tensor, localModels, type InferenceSession } from './engine.ts';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
}

function canvas(width: number, height: number) {
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new PerceptionError('无法读取照片，请升级系统 WebView。');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  return ctx;
}

// Both models expect BGR planes. Recognition uses zero padding *after*
// normalization; pure white padding would be +1 instead.
function pixels(ctx: OffscreenCanvasRenderingContext2D, width: number, detect: boolean) {
  const { width: stride, height } = ctx.canvas;
  const plane = stride * height;
  const data = new Float32Array(plane * 3);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const mean = detect ? [0.485, 0.456, 0.406] : [0.5, 0.5, 0.5];
  const std = detect ? [0.229, 0.224, 0.225] : [0.5, 0.5, 0.5];
  for (let k = 0; k < 3; k++) {
    const offset = plane * k;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        data[offset + y * stride + x] = (rgba[(y * width + x) * 4 + 2 - k] / 255 - mean[k]) / std[k];
      }
    }
  }
  return new Tensor('float32', data, [1, 3, height, stride]);
}

// Flood-fill each DB probability island. Estimate a line's direction from
// its second moments, then measure and expand its extent in that frame.
function lines(prob: Float32Array, width: number, height: number) {
  const boxes: Box[] = [];
  const seen = new Uint8Array(prob.length);
  const queue = new Int32Array(prob.length);
  for (let seed = 0; seed < prob.length; seed++) {
    if (seen[seed] || prob[seed] < 0.2) continue;
    queue[0] = seed;
    seen[seed] = 1;
    let n = 1,
      x = 0,
      y = 0,
      xx = 0,
      yy = 0,
      xy = 0,
      score = 0;
    for (let q = 0; q < n; q++) {
      const i = queue[q],
        a = i % width,
        b = Math.floor(i / width);
      x += a;
      y += b;
      xx += a * a;
      yy += b * b;
      xy += a * b;
      score += prob[i];
      for (let v = Math.max(0, b - 1); v <= Math.min(height - 1, b + 1); v++) {
        for (let u = Math.max(0, a - 1); u <= Math.min(width - 1, a + 1); u++) {
          const j = v * width + u;
          if (!seen[j] && prob[j] >= 0.2) {
            seen[j] = 1;
            queue[n++] = j;
          }
        }
      }
    }
    if (n < 16 || score / n < 0.44) continue;
    xx -= (x * x) / n;
    yy -= (y * y) / n;
    xy -= (x * y) / n;
    const angle = Math.hypot(xx - yy, 2 * xy) < 0.55 * (xx + yy) ? 0 : 0.5 * Math.atan2(2 * xy, xx - yy);
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (let i = 0; i < n; i++) {
      const a = queue[i] % width,
        b = Math.floor(queue[i] / width);
      const u = a * cos + b * sin,
        v = -a * sin + b * cos;
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
    }
    const w = right - left + 1,
      h = bottom - top + 1;
    if (h < 3 || w < 4 || n / (w * h) < 0.19) continue;
    const extra = (1.4 * w * h) / (w + h);
    const cx = (left + right) / 2,
      cy = (top + bottom) / 2;
    boxes.push({
      x: cx * cos - cy * sin,
      y: cx * sin + cy * cos,
      width: w + extra,
      height: h + extra,
      angle,
    });
    if (boxes.length > 200) throw new PerceptionError('照片中的文字太密，请分区裁剪后再识别。');
  }
  return boxes;
}

async function detect(image: ImageBitmap, detector: InferenceSession) {
  const scale = Math.min(2, 1152 / Math.max(image.width, image.height));
  const align = (x: number) => Math.max(32, Math.round((x * scale) / 32) * 32);
  const width = align(image.width),
    height = align(image.height);
  const ctx = canvas(width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const { fetch_name_0: map } = await detector.run({ x: pixels(ctx, width, true) });
  const [, , h, w] = map.dims;
  const boxes = lines(map.data as Float32Array, w, h);
  await detector.release();
  return { boxes, w, h };
}

function crop(image: ImageBitmap, box: Box, w: number, h: number) {
  const { width, height, angle, x, y } = box;
  const length = Math.min(2048, Math.ceil((width / height) * 48));
  const ctx = canvas(Math.max(160, Math.ceil(length / 8) * 8), 48);
  ctx.beginPath();
  ctx.rect(0, 0, length, 48);
  ctx.clip();
  ctx.translate(length / 2, 24);
  ctx.scale(length / width, 48 / height);
  ctx.rotate(-angle);
  ctx.translate(-x, -y);
  // Go back to the original image: small handwriting can be lost if we
  // recognize from the lower-resolution detector input.
  ctx.drawImage(image, 0, 0, w, h);
  return pixels(ctx, length, false);
}

function decode(probs: Float32Array, dict: string[]) {
  const classes = dict.length + 2;
  let last = 0,
    score = 0,
    n = 0,
    text = '';
  for (let i = 0; i < probs.length; i += classes) {
    let best = 0;
    for (let v = 1; v < classes; v++) if (probs[i + v] > probs[i + best]) best = v;
    if (best && best !== last) {
      text += dict[best - 1] ?? ' ';
      score += probs[i + best];
      n++;
    }
    last = best;
  }
  return n && score / n >= 0.5 ? text.trim() : '';
}

function readingOrder(parts: (Box & { text: string })[]) {
  // Compare baselines in the page's dominant orientation, rather than
  // reversing two columns when a phone was held at a slight angle.
  const angles = parts
    .filter((p) => p.width > 2 * p.height)
    .map((p) => p.angle)
    .sort((a, b) => a - b);
  const theta = angles[Math.floor(angles.length / 2)] ?? 0;
  const cos = Math.cos(theta),
    sin = Math.sin(theta);
  const flat = parts.map(({ x, y, height, text }) => ({
    x: x * cos + y * sin,
    y: y * cos - x * sin,
    height,
    text,
  }));
  const rows: (typeof flat)[] = [];
  for (const part of flat.sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (!row || part.y - row[0].y > 0.48 * Math.min(part.height, row[0].height)) rows.push([part]);
    else row.push(part);
  }
  return rows
    .map((row) =>
      row
        .sort((a, b) => a.x - b.x)
        .map((p) => p.text)
        .join(' '),
    )
    .join('\n');
}

export async function photo(file: Blob, base: string, progress: Progress) {
  progress(0.01, '正在读取照片');
  const image = await createImageBitmap(file).catch(() => {
    throw new PerceptionError('无法读取图片，请改用 JPG 或 PNG。');
  });
  try {
    const { open, read } = localModels(base);
    progress(0.08, '正在定位文字');
    const { boxes, w, h } = await detect(image, await open('tiny_det.onnx'));
    if (!boxes.length) return '';
    progress(0.28, '正在加载离线识字模型');
    const dict: string[] = await (await read('characters.json')).json();
    const recognizer = await open('small_rec.onnx');
    const parts = [];
    for (const [i, box] of boxes.entries()) {
      progress(0.35 + (0.64 * i) / boxes.length, `正在识别文字 · ${i + 1}/${boxes.length}`);
      const x = crop(image, box, w, h);
      const { fetch_name_0: line } = await recognizer.run({ x });
      const text = decode(line.data as Float32Array, dict);
      if (text) parts.push({ ...box, text });
    }
    return readingOrder(parts);
  } finally {
    image.close();
  }
}
