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
    similar = 0,
    black = 0;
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
      if (Math.max(data[p], data[p + 1], data[p + 2]) < 24) black++;
      if (Math.max(Math.abs(data[p] - r), Math.abs(data[p + 1] - g), Math.abs(data[p + 2] - b)) < 20)
        similar++;
      side[which]++;
      if (Math.min(data[p], data[p + 1], data[p + 2]) > 208) bright[which]++;
      if (difference(data, p - 4, p + 4) > 28 || difference(data, p - w * 4, p + w * 4) > 28) detail++;
    }
  // A single bright object beside a board isn't a white page surrounding it.
  const cover = bright.map((v, i) => v / Math.max(1, side[i])).sort((a, b) => a - b);
  return {
    black: black / Math.max(1, n),
    paper: (cover[1] + cover[2]) / 2,
    outside: clamp((detail / Math.max(1, n)) * 5),
    echo: clamp((similar * step * step) / (w * h * area)),
  };
}

// A small bright or dark mark between similar neighbours produces a
// response in both directions. A broad colour step alone does not.
function ridge(data: Raster['data'], p: number, stride: number) {
  let value = 0;
  for (let i = p; i < p + 3; i++) {
    const a = data[i] - data[i - stride],
      b = data[i] - data[i + stride];
    if (a * b > 0) value = Math.max(value, Math.min(Math.abs(a), Math.abs(b)));
  }
  return value;
}

// Two neighbouring panels can share a very good outer rectangle. An
// internal divider is a narrow ridge on *both* sides, not merely a change
// of background colour as in a split-layout slide.
function divider(data: Raster['data'], positions: Int32Array, width: number, height: number) {
  for (const vertical of [true, false]) {
    const span = vertical ? height : width,
      depth = vertical ? width : height;
    const along = vertical ? width : 1,
      across = vertical ? 1 : width;
    for (let i = Math.ceil(depth * 0.12); i < depth * 0.88; i++) {
      let misses = 0,
        touchesEnd = false;
      for (let j = 0; j < span; j++) {
        const p = i * across + j * along;
        let strong = false;
        for (let offset = -1; offset <= 1 && !strong; offset++) {
          const k = p + offset * across;
          const a = positions[k - 3 * across],
            b = positions[k],
            c = positions[k + 3 * across];
          for (let band = 0; band < 3; band++) {
            const u = data[b + band] - data[a + band],
              v = data[b + band] - data[c + band];
            if (u * v > 0 && Math.min(Math.abs(u), Math.abs(v)) > 36) {
              strong = true;
              break;
            }
          }
        }
        if (strong && (j < 2 || j >= span - 2)) touchesEnd = true;
        if (!strong && ++misses > span * 0.1) break;
      }
      // Axes in a plot normally stop short of both ends.
      if (touchesEnd && misses <= span * 0.1) return true;
    }
  }
  return false;
}

function upper(histogram: Int32Array, n: number) {
  for (let i = histogram.length - 1; i > 0; i--) {
    n -= histogram[i];
    if (n <= 0) return i;
  }
  return 0;
}

// Count disjoint long rules, not the thickness of one title band.
function rules(counts: Uint8Array, span: number) {
  let n = 0;
  for (let k = 0; k < counts.length; k++)
    if (counts[k] >= span * 0.68 && (!k || counts[k - 1] < span * 0.68)) n++;
  return n;
}

// A printed dot lattice has regular peaks on *both* axes. Compare each
// lag with the trough before it, rather than rewarding a smooth plateau.
function rhythm(values: Uint8Array) {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const energy = values.reduce((s, v) => s + (v - mean) ** 2, 0);
  if (energy < 1) return 0;
  let low = 1,
    best = 0;
  for (let lag = 2; lag <= 13; lag++) {
    let sum = 0;
    for (let k = lag; k < values.length; k++) sum += (values[k] - mean) * (values[k - lag] - mean);
    const corr = sum / energy;
    if (lag >= 4) best = Math.max(best, corr - low);
    low = Math.min(low, corr);
  }
  return clamp(best);
}

// A label band is part of the frame but not a grid line. Measure sustained
// vertical *mass*, not the single tallest column (often a coordinate axis).
function structure(ink: Uint8Array, rows: Uint8Array, width: number) {
  let a = 0,
    b = rows.length;
  while (a < rows.length * 0.28 && rows[a] > 0.82 * width) a++;
  while (b > rows.length * 0.72 && rows[b - 1] > 0.82 * width) b--;
  const cols = new Uint8Array(width);
  let count = 0,
    active = 0,
    segments = 0;
  for (let j = a; j < b; j++) {
    count += rows[j];
    if (rows[j] > 0) active++;
    for (let i = 0; i < width; i++) {
      const index = j * width + i;
      if (!ink[index]) continue;
      cols[i]++;
      if (!i || !ink[index - 1]) segments++;
    }
  }
  const strokes = segments / Math.max(active, 1);
  const repeated = cols.reduce((sum, v) => sum + v * v, 0) / Math.max(1, active * count);
  const pillars = cols.reduce((sum, v) => sum + clamp((v / (b - a) - 0.44) * 6), 0);
  const body = rows.subarray(a, b);
  return {
    strokes: clamp(strokes / 9),
    cross: (Math.max(...body) * Math.max(...cols)) / (width * (b - a)),
    rhythm: rhythm(body) * rhythm(cols) * clamp(strokes / 9),
    repeat: clamp(strokes / 9) * clamp(repeated),
    pillars: clamp(pillars / 10),
    rules: clamp((rules(cols, b - a) + rules(body, width)) / 5),
  };
}

// Local background from the median luminance in each 14 x 12 tile.
// Interpolate between tile centres so an illumination ramp is not
// counted as a run of full-height strokes.
function background(data: Raster['data'], positions: Int32Array, width: number, height: number) {
  const cols = 8,
    rows = 6;
  const tones = new Float32Array(cols * rows * 3);
  const xs = width / cols,
    ys = height / rows;
  const histogram = new Uint16Array(64);
  const tone = (p: number) => (data[p] + data[p + 1] * 2 + data[p + 2]) >> 4;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      histogram.fill(0);
      for (let j = 0; j < ys; j++)
        for (let i = 0; i < xs; i++) histogram[tone(positions[(ys * y + j) * width + xs * x + i])]++;
      let k = 0,
        n = 0;
      while (n + histogram[k] < xs * ys * 0.5) n += histogram[k++];
      const z = (x + y * cols) * 3;
      let samples = 0;
      for (let j = 0; j < ys; j++)
        for (let i = 0; i < xs; i++) {
          const p = positions[(ys * y + j) * width + xs * x + i];
          if (Math.abs(tone(p) - k) > 2) continue;
          for (let c = 0; c < 3; c++) tones[z + c] += data[p + c];
          samples++;
        }
      for (let c = 0; c < 3; c++) tones[z + c] /= samples;
    }
  return (i: number, j: number, p: number) => {
    const x = clamp((i + 0.5) / xs - 0.5, 0, cols - 1),
      y = clamp((j + 0.5) / ys - 0.5, 0, rows - 1);
    const x0 = Math.floor(x),
      y0 = Math.floor(y);
    const a = (x0 + y0 * cols) * 3,
      b = x0 < cols - 1 ? 3 : 0,
      d = y0 < rows - 1 ? cols * 3 : 0;
    const u = x - x0,
      v = y - y0;
    let delta = 0;
    for (let c = 0; c < 3; c++) {
      const top = tones[a + c] * (1 - u) + tones[a + c + b] * u;
      const bottom = tones[a + c + d] * (1 - u) + tones[a + c + d + b] * u;
      delta = Math.max(delta, Math.abs(data[p + c] - ((1 - v) * top + v * bottom)));
    }
    return delta;
  };
}

// Profile strokes on a common grid after undoing perspective. Distances
// from the dominant surface colour work for both chalk and dark print.
export function boardFeatures(image: Raster, candidate: Candidate, compensate = false) {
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
  const local = compensate ? background(data, positions, width, height) : undefined;
  const rows = new Uint8Array(height),
    cols = new Uint8Array(width);
  const mask = new Uint8Array(count);
  const tiles = new Uint16Array(8 * 6);
  const colour = new Int32Array(256),
    strength = new Int32Array(256);
  let ink = 0,
    details = 0,
    soft = 0,
    transitions = 0,
    twoWay = 0,
    narrow = 0;
  for (let j = 0; j < height; j++) {
    let prev = false;
    for (let i = 0; i < width; i++) {
      const p = positions[j * width + i];
      const d = Math.max(Math.abs(data[p] - r), Math.abs(data[p + 1] - g), Math.abs(data[p + 2] - b));
      colour[Math.floor(d)]++;
      strength[Math.max(difference(data, p, p + 4), difference(data, p, p + w * 4))]++;
      const marked = d >= 34 && (!local || local(i, j, p) >= 34);
      if (marked) {
        mask[j * width + i] = 1;
        rows[j]++;
        cols[i]++;
        ink++;
      } else if (d >= 18) soft++;
      const xEdge = difference(data, p - 4, p + 4) > 32,
        yEdge = difference(data, p - 4 * w, p + 4 * w) > 32;
      if (xEdge || yEdge) details++;
      if (xEdge && yEdge) twoWay++;
      if (ridge(data, p, 8) > 24 || ridge(data, p, 8 * w) > 24) {
        narrow++;
        tiles[Math.floor(i / 14) + 8 * Math.floor(j / 12)]++;
      }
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
  const gaps = (spread - active) / height;
  return {
    bands: clamp(bands / 5),
    divider: Number(compensate && divider(data, positions, width, height)),
    gaps,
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
    frameFocus: focusRatio,
    fineFocus: clamp(upper(strength, count * 0.003) / Math.max(30, upper(colour, count * 0.01))),
    narrow: clamp((narrow * 20) / count),
    cells: tiles.filter((c) => c >= 3).length / tiles.length,
    junctions: twoWay,
    detailRatio: twoWay / Math.max(details, 1),
    // Fine strokes produce local ridges. Broad marker strokes can instead
    // leave sharp edges with well separated lines of writing.
    inkShape: Math.max(clamp(narrow / Math.max(details, 1)), gaps * focusRatio * strengthRatio),
    wide: clamp((candidate.ratio - 0.72) / 0.85),
    tilt: clamp(tilt * 10),
    ...structure(mask, rows, width),
    pageTone: context.paper * Math.max(clamp((0.42 - candidate.area) * 5), context.outside),
    pagePrint: context.outside * clamp(context.paper * 4),
  };
}
export type BoardFeatures = ReturnType<typeof boardFeatures>;
