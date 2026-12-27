import { fit, rotate, valid, type Point, type Quad } from './geometry.ts';

export type Raster = Pick<ImageData, 'width' | 'height' | 'data'>;
type Outline = { points: Quad; area: number };
export type Candidate = Outline & { score: number; ratio: number; enclosed?: boolean };
export type Suggestion = Quad | 'unclear' | 'several';
const span = 512;
const budget = 160000;
const minArea = 0.04,
  minFill = 0.34;

// A smooth patch of board can have holes (writing). Keep its perimeter
// separate from the room even if the two have the same luminance.
function barriers({ width: w, height: h, data }: Raster) {
  const mask = new Uint8Array(w * h);
  mask.fill(1);
  const row = 4 * w;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const k = y * w + x;
      let edge = false;
      for (let i = k * 4; i < k * 4 + 3; i++) {
        const a = data[i - row - 4] - data[i + row + 4];
        const b = data[i - row + 4] - data[i + row - 4];
        if (
          Math.abs(a + b + data[i - row] - data[i + row]) > 54 ||
          Math.abs(a - b + data[i - 4] - data[i + 4]) > 54
        ) {
          edge = true;
          break;
        }
      }
      mask[k] = Number(edge);
    }
  }
  return mask;
}

// Estimate the long diagonal, then take the most distant point on
// either side of it. This is only a seed: verify each full side below.
function outline(region: Int32Array, w: number): Quad | undefined {
  function extreme(p: Point, q?: Point) {
    let best = -Infinity,
      index = 0;
    for (let i = 0; i < region.length; i++) {
      const x = region[i] % w,
        y = Math.floor(region[i] / w);
      const dx = x - p.x,
        dy = y - p.y;
      const d = q ? (q.x - p.x) * dy - (q.y - p.y) * dx : dx * dx + dy * dy;
      if (d > best) {
        best = d;
        index = region[i];
      }
    }
    return { x: index % w, y: Math.floor(index / w) };
  }
  const a = extreme({ x: region[0] % w, y: Math.floor(region[0] / w) });
  const b = extreme(a);
  const points = [a, extreme(b, a), b, extreme(a, b)];
  const top = points.findIndex((p, i) => {
    const q = points[(i + 1) % 4];
    return q.x - p.x > Math.abs(q.y - p.y);
  });
  if (top < 0) return;
  const corners = points.slice(top).concat(points.slice(0, top)) as Quad;
  for (let i = 0; i < 4; i++) {
    const p = corners[i],
      q = corners[(i + 1) % 4];
    const dx = q.x - p.x,
      dy = q.y - p.y;
    const along = [dx, dy, -dx, -dy][i];
    if (along < 20 || along < Math.abs(i % 2 ? dx : dy)) return;
  }
  return corners;
}

type Line = { slope: number; intercept: number };
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];

// Writing and corner markers can interrupt the contour. Estimate a slope
// from well-separated pairs before fitting only the agreeing points.
function straight(samples: Point[]) {
  const half = samples.length >> 1;
  const slopes = samples.slice(0, half).map((a, i) => {
    const b = samples[i + half];
    return (b.y - a.y) / (b.x - a.x);
  });
  const slope = median(slopes);
  const offset = median(samples.map((p) => p.y - slope * p.x));
  return samples.filter((p) => Math.abs(p.y - slope * p.x - offset) < 1.6);
}

function fitLine(samples: Point[]): Line {
  let x = 0,
    y = 0,
    xx = 0,
    xy = 0;
  for (const p of samples) {
    x += p.x;
    y += p.y;
    xx += p.x * p.x;
    xy += p.x * p.y;
  }
  const n = samples.length;
  const slope = (n * xy - x * y) / (n * xx - x * x);
  return { slope, intercept: (y - slope * x) / n };
}
function intersect(h: Line, v: Line): Point {
  const x = (v.intercept + v.slope * h.intercept) / (1 - h.slope * v.slope);
  return { x, y: h.slope * x + h.intercept };
}

function difference(data: Raster['data'], p: number, q: number) {
  return Math.max(
    Math.abs(data[p] - data[q]),
    Math.abs(data[p + 1] - data[q + 1]),
    Math.abs(data[p + 2] - data[q + 2]),
  );
}

// Scan outward across each approximate side. A narrow printed line can be
// a strong edge, so also require contrast beyond it, not just at the peak.
function side({ width: w, height: h, data }: Raster, region: Int32Array, points: Quad, i: number) {
  // In this local system x runs along the side and sign points out of the board.
  // Sample from the actual boundary of the patch, not from the inset seed.
  const vertical = i % 2 === 1;
  const swap = (p: Point) => (vertical ? { x: p.y, y: p.x } : p);
  const a = swap(points[i]),
    b = swap(points[(i + 1) % 4]);
  const sign = i === 0 || i === 3 ? -1 : 1;
  const step = sign * (vertical ? 4 : w * 4);
  const limit = vertical ? w : h;
  const front = new Int32Array(vertical ? h : w).fill(-limit);
  for (let j = 0; j < region.length; j++) {
    const x = region[j] % w,
      y = Math.floor(region[j] / w);
    if (vertical) front[y] = Math.max(front[y], x * sign);
    else front[x] = Math.max(front[x], y * sign);
  }
  const count = 48;
  const samples: Point[] = [];
  let contrast = 0,
    black = 0;
  for (let j = 0; j < count; j++) {
    const x = Math.round(a.x + ((b.x - a.x) * (j + 1)) / (count + 1));
    const y = sign * front[x];
    if (Math.abs(y - a.y - ((b.y - a.y) * (x - a.x)) / (b.x - a.x)) > 10) continue;
    const margin = sign < 0 ? y : limit - y - 1;
    const pos = 4 * (vertical ? x * w + y : y * w + x);
    // Use the first step, not a stronger but more distant bezel or wall.
    let edge = 0;
    while (edge < Math.min(margin, 6) && difference(data, pos, pos + (edge + 1) * step) < 26) edge++;
    if (edge === 6 || margin - edge < 3) continue;
    let p = pos + edge * step;
    if (difference(data, p, p + step) < difference(data, p + step, p + 2 * step) * 0.45) {
      p += step;
      edge++;
    }
    const far = Math.min(margin - edge, 12);
    const outside = p + far * step;
    const delta = difference(data, p - 3 * step, outside);
    if (difference(data, p - step, p + 2 * step) < 24 || delta < 26) continue;
    if (Math.max(data[outside], data[outside + 1], data[outside + 2]) < 23) black++;
    contrast += Math.min(110, delta);
    samples.push({ x: x + 0.5, y: y + 0.5 + (edge + 0.5) * sign });
  }
  if (samples.length < count * 0.75) return;
  const inliers = straight(samples);
  if (inliers.length < count * 0.7) return;
  return { ...fitLine(inliers), contrast: contrast / count, black: black / samples.length };
}

// A full-width title band may leave a perfectly rectangular body. If both
// parallel edges continue beyond a pair of corners, don't cut the title off.
function continues({ width: w, height: h, data }: Raster, from: Point, to: Point) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const dx = (to.x - from.x) / length,
    dy = (to.y - from.y) / length;
  for (let i = 0; i < 3; i++) {
    const step = Math.max(6, 0.055 * length) + i * 2;
    const x = to.x + dx * step,
      y = to.y + dy * step;
    if (x < 3 || x >= w - 3 || y < 3 || y >= h - 3) return false;
    const p = Math.floor(x - 2 * dy) + w * Math.floor(y + 2 * dx);
    const q = Math.floor(x + 2 * dy) + w * Math.floor(y - 2 * dx);
    if (difference(data, 4 * p, 4 * q) < 26) return false;
  }
  return true;
}

function candidate(image: Raster, region: Int32Array, outlines: Outline[]): Candidate | undefined {
  const { width: w, height: h } = image;
  const seed = outline(region, w);
  if (!seed) return;
  const borders = [];
  for (let i = 0; i < 4; i++) {
    const line = side(image, region, seed, i);
    if (!line) return;
    borders.push(line);
  }
  const [t, r, b, l] = borders;
  // A perfectly level inset against black can just be padded media.
  if (borders.every((line) => Math.abs(line.slope) < 0.025 && line.black > 0.9)) return;
  const corners = [intersect(t, l), intersect(t, r), intersect(b, r), intersect(b, l)];
  const points = corners.map(({ x, y }) => ({ x: x / w, y: y / h })) as Quad;
  if (!valid(points, image)) return;
  for (let i = 0; i < 4; i++) {
    if (
      continues(image, corners[(i + 3) % 4], corners[i]) &&
      continues(image, corners[(i + 2) % 4], corners[(i + 1) % 4])
    )
      return;
  }
  // Exclude page rules, headings and panoramic strips.
  const lengths = corners.map((p, i) => {
    const q = corners[(i + 1) % 4];
    return Math.hypot(q.x - p.x, q.y - p.y);
  });
  const ratio = (lengths[0] + lengths[2]) / (lengths[1] + lengths[3]);
  if (ratio > 3.2 || ratio < 1 / 3.2) return;
  const [p, q, s, u] = points;
  const area = ((s.x - p.x) * (u.y - q.y) - (s.y - p.y) * (u.x - q.x)) / 2;
  const count = area * w * h;
  if (area < minArea) return;
  // Even when the middle is cut out, remember the outer edge as evidence
  // that a nested panel may be an illustration within a larger page.
  outlines.push({ points, area });
  if (region.length < count * minFill) return;
  // A wide border can itself be a large connected patch. It must also
  // reach into the middle of the proposed board, not just surround it.
  const cx = ((p.x + q.x + s.x + u.x) * w) / 4;
  const cy = ((p.y + q.y + s.y + u.y) * h) / 4;
  const dx = ((q.x + s.x - p.x - u.x) * w) / 8;
  const dy = ((s.y + u.y - p.y - q.y) * h) / 8;
  let middle = 0;
  for (let j = 0; j < region.length; j++) {
    const k = region[j];
    if (Math.abs((k % w) - cx) < dx && Math.abs(Math.floor(k / w) - cy) < dy) middle++;
  }
  if (middle < count * 0.03) return;
  const contrast = (t.contrast + r.contrast + b.contrast + l.contrast) / 4;
  if (contrast < 34) return;
  // Favour extent and contrast together. A poster larger than a distant
  // board need not win, and very high contrast is capped per sample.
  return { points, score: Math.sqrt(area) * contrast, area, ratio };
}

export function frameCandidates(image: Raster): Candidate[] {
  const { width: w, height: h, data } = image;
  const n = w * h;
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    Math.min(w, h) < 64 ||
    Math.max(w, h) > span ||
    n > budget ||
    data.length !== n * 4
  )
    return [];
  const mask = barriers(image);
  const queue = new Int32Array(n);
  const candidates: Candidate[] = [];
  const outlines: Outline[] = [];
  let tail = 0;
  function visit(k: number) {
    if (!mask[k]) {
      mask[k] = 1;
      queue[tail++] = k;
    }
  }
  for (let i = w; i < n - w; i++) {
    if (mask[i]) continue;
    let touchesEdge = false;
    tail = 0;
    visit(i);
    for (let j = 0; j < tail; j++) {
      const k = queue[j];
      if (k < 2 * w || k >= n - 2 * w || k % w === 1 || k % w === w - 2) touchesEdge = true;
      visit(k - 1);
      visit(k + 1);
      visit(k - w);
      visit(k + w);
    }
    if (touchesEdge || tail < minArea * minFill * n) continue;
    const found = candidate(image, queue.subarray(0, tail), outlines);
    if (found) candidates.push(found);
  }
  for (const c of candidates) {
    c.enclosed = outlines.some(
      ({ points, area }) =>
        area > c.area * 1.35 &&
        points.every((a, i) => {
          const b = points[(i + 1) % 4];
          return c.points.every((p) => (b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x));
        }),
    );
  }
  return candidates.sort((a, b) => b.score - a.score);
}

export function findFrame(image: Raster, turn = 0): Suggestion {
  const candidates = frameCandidates(image);
  if (!candidates.length) return 'unclear';
  if (candidates[1] && candidates[1].score >= candidates[0].score * 0.65) return 'several';
  let points = candidates[0].points;
  for (let i = 0; i < turn % 4; i++) points = rotate(points);
  return points;
}

export function frameThumbnail(image: ImageBitmap): Raster | undefined {
  const { width, height } = fit(image.width, image.height, span, budget);
  const canvas = new OffscreenCanvas(width, height);
  try {
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(image, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    canvas.width = canvas.height = 1;
  }
}

export function suggestFrame(image: ImageBitmap, turn: number): Suggestion {
  const sample = frameThumbnail(image);
  return sample ? findFrame(sample, turn) : 'unclear';
}
