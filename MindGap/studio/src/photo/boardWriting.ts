import type { Raster } from './autoFrame.ts';
import { clamp, pixels, project, type Quad } from './geometry.ts';

export type Mono = { width: number; height: number; values: Uint8Array };

export function luminance({ data, width, height }: Raster): Mono {
  const values = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < values.length; i++, p += 4)
    values[i] = (data[p] + 2 * data[p + 1] + data[p + 2]) >> 2;
  return { width, height, values };
}

function percentile(bins: Uint32Array, target: number) {
  let sum = 0;
  for (let i = 0; i < bins.length; i++) {
    sum += bins[i];
    if (sum >= target) return i;
  }
  return bins.length - 1;
}

// A ridge has the same polarity relative to *both* its neighbours.
// A single edge, even a strong one, is not a piece of handwriting.
function ridge(z: Uint8Array, p: number, d: number, stride: number) {
  return z[p] - Math.min(Math.max(z[p - d], z[p + d]), Math.max(z[p - d * stride], z[p + d * stride]));
}

// Look for through-going rules in the rectified image. A thin rail can
// jitter by a pixel after resampling. A freehand axis normally stops
// before one or both ends, so keep the ends in the score.
function rails(level: Uint8Array, width: number, height: number, floor: number, vertical: boolean) {
  const span = vertical ? height : width,
    depth = vertical ? width : height;
  const step = vertical ? width : 1,
    across = vertical ? 1 : width;
  let strongest = 0,
    count = 0,
    active = false,
    full = false;
  const d = Math.max(3, Math.round(0.035 * depth));
  for (let k = d + 2; k < depth - d - 2; k++) {
    let n = 0,
      start = 0,
      end = 0;
    for (let j = 0; j < span; j++) {
      const p = k * across + j * step;
      const mid = Math.max(level[p - across], level[p], level[p + across]);
      if (mid - Math.max(level[p - across * d], level[p + across * d]) >= floor) {
        n++;
        if (j < 4) start++;
        if (j >= span - 4) end++;
      }
    }
    const strength = n / span;
    strongest = Math.max(strongest, strength);
    if (strength > 0.68 && !active) count++;
    if (strength > 0.68 && start >= 2 && end >= 2) full = true;
    active = strength > 0.68;
  }
  return { strongest, count, full };
}

// Sample roughly at thumbnail pitch, without interpolating the writing.
// A second interpolation can erase a faint, one-pixel chalk stroke.
export function writing(image: Mono, q: Quad) {
  const { width: w, height: h, values: z } = image;
  const corners = pixels(q, image),
    t = project(corners);
  const [a, b, c, d] = corners;
  const width = 8 * Math.round(clamp((b.x + c.x - a.x - d.x) * 0.46, 80, 232) / 8);
  const height = 6 * Math.round(clamp((d.y + c.y - a.y - b.y) * 0.45, 42, 144) / 6);
  const size = width * height;
  const level = new Uint8Array(size);
  const positions = new Int32Array(size);
  const tone = new Uint32Array(256),
    noise = new Uint32Array(256);
  for (let y = 0, i = 0; y < height; y++) {
    const v = 0.055 + (0.89 * (y + 0.5)) / height;
    for (let x = 0; x < width; x++, i++) {
      const u = 0.036 + (0.928 * (x + 0.5)) / width;
      const k = 1 / (t.g * u + t.h * v + 1);
      const px = clamp(Math.floor((t.a * u + t.b * v + t.c) * k), 3, w - 4);
      const py = clamp(Math.floor((t.d * u + t.e * v + t.f) * k), 3, h - 4);
      const p = px + w * py;
      positions[i] = p;
      level[i] = z[p];
      tone[z[p]]++;
      noise[Math.abs(z[p] - z[p + 1])]++;
      noise[Math.abs(z[p] - z[p + w])]++;
    }
  }
  const median = percentile(tone, size * 0.5);
  if (median > 155 || median < 9 || percentile(tone, size * 0.75) - percentile(tone, size * 0.25) > 70)
    return;

  // Estimate camera noise from the median native pixel step. Also require
  // neighbouring ridge responses; isolated sensor grain is not ink.
  const grain = percentile(noise, size);
  const floor = Math.max(9, 3 * grain + 4);
  const marked = new Uint8Array(size);
  const energy = new Uint32Array(256);
  let glow = 0,
    shadows = 0,
    tall = 0,
    sharp = 0;
  for (let i = 0; i < size; i++) {
    const p = positions[i],
      l = z[p];
    const peak = ridge(z, p, 2, w);
    const dip = Math.max(Math.min(z[p - 2], z[p + 2]), Math.min(z[p - 2 * w], z[p + 2 * w])) - l;
    energy[Math.max(0, peak)]++;
    if (dip >= floor) shadows += dip - floor + 1;
    if (peak < floor) continue;
    marked[i] = 1;
    glow += peak - floor + 1;
    tall += peak;
    sharp += clamp(ridge(z, p, 1, w), 0, peak);
  }
  const tiles = new Uint16Array(48);
  const rows = new Uint16Array(height),
    cols = new Uint16Array(width);
  let markedCount = 0,
    links = 0,
    blocks = 0,
    starts = 0,
    central = 0;
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (!marked[p]) continue;
      markedCount++;
      const neighbours =
        marked[p + 1] +
        marked[p - 1] +
        marked[p + width] +
        marked[p - width] +
        marked[p + width - 1] +
        marked[p + width + 1] +
        marked[p - width - 1] +
        marked[p - width + 1];
      if (!neighbours) continue;
      if (neighbours >= 3) blocks++;
      if (!marked[p - 1]) starts++;
      if (x >= width * 0.13 && x <= width * 0.87 && y >= height * 0.13 && y <= height * 0.87) central++;
      links++;
      cols[x]++;
      rows[y]++;
      tiles[Math.floor((x * 8) / width) + 8 * Math.floor((y * 6) / height)]++;
    }
  const vertical = rails(level, width, height, floor, true);
  const horizontal = rails(level, width, height, floor, false);
  const cells = tiles.filter((n) => n >= 3).length;
  const busy = rows.filter((v) => v >= Math.max(3, width * 0.02)).length;
  return {
    median,
    links,
    cells,
    central,
    vertical: vertical.strongest,
    fullGrid: vertical.full && horizontal.full,
    rules: vertical.count + horizontal.count,
    features: {
      polarity: glow / Math.max(1, glow + shadows),
      edge: clamp(sharp / Math.max(1, tall)),
      mass: clamp((links * 9) / size),
      agreements: links / Math.max(1, markedCount),
      branches: blocks / Math.max(1, links),
      amplitude: clamp((percentile(energy, 0.995 * size) - floor) / 42),
      range: clamp((percentile(energy, 0.98 * size) - grain) / 30),
      span: cols.filter((v) => v >= 2).length / width,
      rows: busy / height,
      fragments: clamp(starts / Math.max(1, busy * 8)),
      coverage: cells / 48,
      line: Math.max(vertical.strongest, horizontal.strongest),
      grid: Math.min(vertical.strongest, horizontal.strongest),
      ruled: clamp((vertical.count + horizontal.count) / 5),
    },
  };
}
export type Writing = NonNullable<ReturnType<typeof writing>>;
export type WritingModel = {
  bias: number;
  threshold: number;
  terms: [keyof Writing['features'], number, number][];
};

export function scoreInk(x: Writing, model: WritingModel) {
  let margin = model.bias;
  for (const [key, threshold, value] of model.terms) if (x.features[key] >= threshold) margin += value;
  return margin;
}
