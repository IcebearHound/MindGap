import { clamp, map, pixels, project, type Quad } from './geometry.ts';
import type { Candidate, Raster } from './autoFrame.ts';

function difference(data: Raster['data'], a: number, b: number) {
  return Math.max(
    Math.abs(data[a] - data[b]),
    Math.abs(data[a + 1] - data[b + 1]),
    Math.abs(data[a + 2] - data[b + 2]),
  );
}

// Contrast of the immediate transition relative to the same transition
// seen from a slightly greater distance. Sample normal to all four sides.
function focus({ width: w, height: h, data }: Raster, quad: Quad) {
  let sharp = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i],
      b = quad[(i + 1) % 4];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = (a.y - b.y) / length,
      ny = (b.x - a.x) / length;
    for (let j = 1; j <= 24; j++) {
      const x = a.x + ((b.x - a.x) * j) / 25,
        y = a.y + ((b.y - a.y) * j) / 25;
      const at = (t: number) =>
        4 * (clamp(Math.floor(x + t * nx), 0, w - 1) + w * clamp(Math.floor(y + t * ny), 0, h - 1));
      sharp += clamp(
        difference(data, at(-0.85), at(0.85)) / Math.max(30, difference(data, at(-2.1), at(2.1))),
      );
    }
  }
  return sharp / 96;
}

// Sample around the proposed board as well. Cropping an inset panel
// out of a page full of writing would silently lose surrounding text.
function surroundings(
  { width: w, height: h, data }: Raster,
  quad: Quad,
  r: number,
  g: number,
  b: number,
  area: number,
) {
  const lines = quad.map((a, i) => {
    const b = quad[(i + 1) % 4];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: a.x, y: a.y, nx: (a.y - b.y) / length, ny: (b.x - a.x) / length };
  });
  let n = 0,
    detail = 0,
    similar = 0;
  const side = [0, 0, 0, 0],
    bright = [0, 0, 0, 0];
  const step = Math.max(2, Math.floor(Math.max(w, h) / 108));
  for (let y = 2; y < h - 2; y += step)
    for (let x = 2; x < w - 2; x += step) {
      let outer = -8,
        which = -1;
      for (let i = 0; i < 4; i++) {
        const l = lines[i];
        const distance = (x - l.x) * l.nx + (y - l.y) * l.ny;
        if (distance < outer) {
          outer = distance;
          which = i;
        }
      }
      if (which < 0) continue;
      const p = 4 * (y * w + x);
      n++;
      if (Math.max(Math.abs(data[p] - r), Math.abs(data[p + 1] - g), Math.abs(data[p + 2] - b)) < 20)
        similar++;
      side[which]++;
      if (Math.min(data[p], data[p + 1], data[p + 2]) > 208) bright[which]++;
      if (difference(data, p - 4, p + 4) > 28 || difference(data, p - w * 4, p + w * 4) > 28) detail++;
    }
  // A single bright object beside a board isn't a white page surrounding it.
  const cover = bright.map((v, i) => v / Math.max(1, side[i])).sort((a, b) => a - b);
  return {
    paper: (cover[1] + cover[2]) / 2,
    outside: clamp((detail / Math.max(1, n)) * 5),
    echo: clamp((similar * step * step) / (w * h * area)),
  };
}

function upper(histogram: Int32Array, n: number) {
  for (let i = histogram.length - 1; i > 0; i--) {
    n -= histogram[i];
    if (n <= 0) return i;
  }
  return 0;
}

// Profile strokes on a common grid after undoing perspective. Distances
// from the dominant surface colour work for both chalk and dark print.
export function boardFeatures(image: Raster, candidate: Candidate) {
  const { width: w, data } = image;
  const corners = pixels(candidate.points, image);
  const transform = project(corners);
  const width = 112,
    height = 72,
    count = width * height;
  const positions = new Int32Array(count);
  const histogram = new Int32Array(32);
  const tone = (p: number) => (data[p] + 2 * data[p + 1] + data[p + 2]) >> 5;
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const p = map(transform, 0.035 + (0.93 * (i + 0.5)) / width, 0.045 + (0.91 * (j + 0.5)) / height);
      const k = 4 * (Math.floor(p.x) + w * Math.floor(p.y));
      positions[j * width + i] = k;
      histogram[tone(k)]++;
    }
  const mode = histogram.indexOf(Math.max(...histogram));
  let r = 0,
    g = 0,
    b = 0,
    n = 0;
  for (const k of positions)
    if (Math.abs(tone(k) - mode) <= 1) {
      r += data[k];
      g += data[k + 1];
      b += data[k + 2];
      n++;
    }
  r /= n;
  g /= n;
  b /= n;
  const rows = new Uint8Array(height),
    cols = new Uint8Array(width);
  const colour = new Int32Array(256),
    strength = new Int32Array(256);
  let ink = 0,
    details = 0,
    soft = 0,
    transitions = 0;
  for (let j = 0; j < height; j++) {
    let prev = false;
    for (let i = 0; i < width; i++) {
      const p = positions[j * width + i];
      const d = Math.max(Math.abs(data[p] - r), Math.abs(data[p + 1] - g), Math.abs(data[p + 2] - b));
      colour[Math.floor(d)]++;
      strength[Math.max(difference(data, p, p + 4), difference(data, p, p + w * 4))]++;
      const marked = d >= 34;
      if (marked) {
        rows[j]++;
        cols[i]++;
        ink++;
      } else if (d >= 18) soft++;
      if (difference(data, p - 4, p + 4) > 32 || difference(data, p - 4 * w, p + 4 * w) > 32) details++;
      if (marked !== prev) transitions++;
      prev = marked;
    }
  }
  let bands = 0,
    first = height,
    last = 0,
    active = 0;
  for (let i = 0; i < height; i++) {
    if (rows[i] < 7) continue;
    first = Math.min(i, first);
    last = i;
    active++;
    if (!i || rows[i - 1] < 7) bands++;
  }
  const spread = Math.max(0, last - first + 1);
  const [a, c, d, e] = candidate.points;
  const centerX = (a.x + c.x + d.x + e.x) / 4,
    centerY = (a.y + c.y + d.y + e.y) / 4;
  const context = surroundings(image, corners, r, g, b, candidate.area);
  const strengthRatio = clamp(upper(strength, count * 0.01) / Math.max(30, upper(colour, count * 0.02)));
  const focusRatio = focus(image, corners);
  const tilt = Math.max(Math.abs(a.y - c.y), Math.abs(d.y - e.y), Math.abs(a.x - e.x), Math.abs(c.x - d.x));
  const occupied = cols.filter((c) => c > 1).length / width;
  const horizontal = Math.max(...rows) / width;
  return {
    bands: clamp(bands / 5),
    gaps: (spread - active) / height,
    width: occupied,
    vertical: clamp((Math.max(...cols) / height - 0.5) * 3),
    horizontal,
    rails: clamp(rows.filter((c) => c > width * 0.89).length / 8),
    density: ink / count,
    detail: details / count,
    soft: soft / count,
    // Repeated dot columns light up the same positions on every row.
    // Dense handwriting also has many transitions, but shifts across rows.
    lattice: (clamp(transitions / (height * 12)) * horizontal) / Math.max(horizontal, occupied, 0.01),
    sharpness: Math.max(focusRatio, strengthRatio),
    // Compare the strongest one-pixel stroke transitions with the local
    // range of foreground colours. This is insensitive to ink polarity.
    strokeFocus: strengthRatio,
    offset: clamp(4 * Math.max(Math.abs(centerX - 0.5), Math.abs(centerY - 0.5))),
    area: candidate.area,
    shape: clamp((candidate.ratio - 0.9) / 0.4),
    contrast: candidate.score / Math.sqrt(candidate.area) / 110,
    ...context,
    inset: context.paper * clamp((0.38 - candidate.area) * 6) * clamp(1 - tilt * 15),
  };
}
export type BoardFeatures = ReturnType<typeof boardFeatures>;
