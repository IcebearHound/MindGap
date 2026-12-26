import { clamp, fit, pixels, project, type Quad, type Size } from './geometry.ts';

export function region(points: Quad, size: Size) {
  const ps = pixels(points, size);
  const x = Math.max(0, Math.floor(Math.min(...ps.map((p) => p.x))) - 1);
  const y = Math.max(0, Math.floor(Math.min(...ps.map((p) => p.y))) - 1);
  const w = Math.min(size.width, Math.ceil(Math.max(...ps.map((p) => p.x))) + 1) - x;
  const h = Math.min(size.height, Math.ceil(Math.max(...ps.map((p) => p.y))) + 1) - y;
  const work = fit(w, h, 3900, 4800000);
  const quad = ps.map((p) => ({ x: ((p.x - x) * work.width) / w, y: ((p.y - y) * work.height) / h })) as Quad;
  return { x, y, w, h, work, quad };
}

type Raster = Size & { data: Uint8ClampedArray };

// Source coordinates are pixel edges. Sampling at pixel centres prevents a
// half-pixel blur on unwarped crops. The source is already composited on white.
export function rectify(src: Raster, q: Quad, out: Raster) {
  const m = project(q);
  const { width: w, height: h, data: raw } = src;
  const { width, height, data } = out;
  const stepX = 1 / width,
    stepY = 1 / height;
  // One extra sample per quadrant when shrinking a large area. For a nearly
  // 1:1 copy, preserve fine strokes with just the central bilinear sample.
  const area =
    Math.abs(q.reduce((sum, p, i) => sum + p.x * q[(i + 1) % 4].y - p.y * q[(i + 1) % 4].x, 0)) / 2;
  const n = area > 1.8 * width * height ? 4 : 1;
  let pos = 0;
  for (let row = 0; row < height; row++) {
    const v = (row + 0.5) * stepY;
    for (let col = 0; col < width; col++) {
      const u = (col + 0.5) * stepX;
      let red = 0,
        green = 0,
        blue = 0;
      for (let sample = 0; sample < n; sample++) {
        const sx = n === 1 ? u : u + ((sample % 2) - 0.5) * stepX * 0.5;
        const sy = n === 1 ? v : v + ((sample >> 1) - 0.5) * stepY * 0.5;
        const k = 1 / (m.g * sx + m.h * sy + 1);
        const x = clamp((m.a * sx + m.b * sy + m.c) * k - 0.5, 0, w - 1);
        const y = clamp((m.d * sx + m.e * sy + m.f) * k - 0.5, 0, h - 1);
        const ix = Math.floor(x),
          iy = Math.floor(y),
          dx = x - ix,
          dy = y - iy;
        const a = (iy * w + ix) * 4,
          b = a + (ix < w - 1 ? 4 : 0),
          c = a + (iy < h - 1 ? w * 4 : 0),
          d = b + c - a;
        const wa = (1 - dx) * (1 - dy),
          wb = dx * (1 - dy),
          wc = (1 - dx) * dy,
          wd = dx * dy;
        red += wa * raw[a] + wb * raw[b] + wc * raw[c] + wd * raw[d];
        green += wa * raw[a + 1] + wb * raw[b + 1] + wc * raw[c + 1] + wd * raw[d + 1];
        blue += wa * raw[a + 2] + wb * raw[b + 2] + wc * raw[c + 2] + wd * raw[d + 2];
      }
      data[pos++] = red / n;
      data[pos++] = green / n;
      data[pos++] = blue / n;
      data[pos++] = 255;
    }
  }
}

// Local luminance contrast using a summed-area table (bounded by the output
// cap). Preserve colour; avoid a brittle black/white threshold for faint chalk.
export function contrast({ data, width: w, height: h }: Raster) {
  const stride = w + 1;
  const sum = new Uint32Array((h + 1) * stride);
  const radius = clamp(Math.round(Math.min(w, h) / 90), 4, 18);
  const light = (i: number) => (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
  for (let y = 0; y < h; y++) {
    let running = 0;
    for (let x = 0; x < w; x++) {
      running += light((y * w + x) * 4);
      sum[(y + 1) * stride + x + 1] = running + sum[y * stride + x + 1];
    }
  }
  for (let y = 0; y < h; y++) {
    const top = Math.max(0, y - radius),
      bottom = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x++) {
      const left = Math.max(0, x - radius),
        right = Math.min(w, x + radius + 1);
      const total =
        sum[bottom * stride + right] -
        sum[bottom * stride + left] -
        sum[top * stride + right] +
        sum[top * stride + left];
      const mean = total / ((bottom - top) * (right - left));
      const i = (y * w + x) * 4,
        Y = light(i);
      const lift = clamp(0.82 * (Y - mean) + 0.12 * (Y - 128), -44, 44);
      data[i] += lift;
      data[i + 1] += lift;
      data[i + 2] += lift;
    }
  }
}
