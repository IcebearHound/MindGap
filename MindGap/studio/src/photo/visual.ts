export const visualWidth = 160;
export const visualHeight = 120;
const width = visualWidth / 2,
  height = visualHeight / 2;
const cols = width / 2,
  rows = height / 2;

export type Descriptor = { readonly detail: Float32Array; readonly shape: Float32Array };
type Reference = { page: number; visual: Descriptor };
// Fractions of the reference slide, prior to any user zoom.
export type Region = { left: number; top: number; right: number; bottom: number };
export type LocalMatch = { score: number; region?: Region };
export type Matches = {
  status: 'single' | 'several' | 'none';
  pages: number[];
  regions?: Record<number, Region>;
};

// Keep title bars, page numbers and edge shadows out of the body check.
const body = (x: number, y: number) => x >= 6 && y >= 16 && x < width - 6 && y < height - 10;

// The caller supplies two full-page, unpadded views. Compare local changes,
// not brightness: the projector and the camera each change the white point.
export function describe(rgba: Uint8ClampedArray): Descriptor {
  if (rgba.length !== visualWidth * visualHeight * 4) throw new RangeError('请使用 160 × 120 的整页缩略图。');
  const detail = new Float32Array(width * height * 3);
  const shape = new Float32Array(cols * rows);
  // One summed-area table per channel, in units of 2x2 source pixels.
  // Mix fine strokes and a softer centre before subtracting the surround.
  const stride = width + 1;
  const sum = new Uint32Array(stride * (height + 1));
  function mean(x: number, y: number, r: number) {
    const l = Math.max(0, x - r),
      t = Math.max(0, y - r),
      b = Math.min(height, y + r + 1),
      right = Math.min(width, x + r + 1);
    return (
      (sum[b * stride + right] - sum[t * stride + right] + sum[t * stride + l] - sum[b * stride + l]) /
      (4 * (b - t) * (right - l))
    );
  }
  for (let c = 0; c < 3; c++) {
    for (let y = 0; y < height; y++) {
      let line = 0;
      for (let x = 0; x < width; x++) {
        const pos = (2 * y * visualWidth + 2 * x) * 4 + c;
        const below = pos + visualWidth * 4;
        line += rgba[pos] + rgba[pos + 4] + rgba[below] + rgba[below + 4];
        sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1] + line;
      }
    }
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        detail[(y * width + x) * 3 + c] = 0.35 * mean(x, y, 0) + 0.65 * mean(x, y, 1) - mean(x, y, 5);
  }
  // Soft-limit strong contrast so a solid banner cannot drown out text.
  // Register on lightness; keep colour differences for the final comparison.
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3,
        r = detail[i],
        g = detail[i + 1],
        b = detail[i + 2];
      const l = (r + 2 * g + b) / 4,
        u = (r - g) / 3,
        v = (b - g) / 3;
      const k = 1 / Math.sqrt(20 * 20 + l * l + u * u + v * v);
      detail[i] = l * k;
      detail[i + 1] = u * k;
      detail[i + 2] = v * k;
      shape[(y >> 1) * cols + (x >> 1)] += l * k * (body(x, y) ? 0.25 : 0.12);
    }
  return { detail, shape };
}

type Transform = { dx: number; dy: number; sx: number; sy: number };
const shifts = [0, -1, 1, -2, 2]; // Prefer no shift when a repeating pattern ties.
function position(i: number, size: number, shift: number, stretch: number) {
  return i + shift + stretch * (i - (size - 1) / 2);
}
export function sample(a: Float32Array, i: number, right: number, down: number, x: number, y: number) {
  return (
    (a[i] * (1 - x) + a[i + right] * x) * (1 - y) + (a[i + down] * (1 - x) + a[i + down + right] * x) * y
  );
}

// Residual framing errors after manual corner selection. All page features
// must agree on one small translation and stretch, even on repeated layouts.
function register(q: Float32Array, p: Float32Array) {
  const warp: Transform = { dx: 0, dy: 0, sx: 0, sy: 0 };
  // Scan all whole-cell shifts on the 40x30 map without interpolation.
  // The reference window is fixed; only the warped query needs normalising.
  let best = 0;
  for (const dx of shifts)
    for (const dy of shifts) {
      const offset = dy * cols + dx;
      let dot = 0,
        norm = 0;
      for (let y = 2; y < rows - 2; y++)
        for (let i = y * cols + 2; i < (y + 1) * cols - 2; i++) {
          const a = q[i + offset];
          dot += p[i] * a;
          norm += a * a;
        }
      const score = dot / Math.sqrt(norm + 1);
      if (score > best) {
        best = score;
        warp.dx = dx;
        warp.dy = dy;
      }
    }
  // Refine both axes, from two pixels down to one, within ±7.5% stretch.
  function alignment({ dx, dy, sx, sy }: Transform) {
    let dot = 0,
      norm = 0;
    for (let y = 2; y < rows - 2; y++) {
      const v = Math.max(0, Math.min(rows - 1, position(y, rows, dy, sy)));
      const iy = Math.min(rows - 2, Math.floor(v));
      for (let x = 2; x < cols - 2; x++) {
        const u = Math.max(0, Math.min(cols - 1, position(x, cols, dx, sx)));
        const ix = Math.min(cols - 2, Math.floor(u));
        const a = sample(q, iy * cols + ix, 1, cols, u - ix, v - iy);
        dot += p[y * cols + x] * a;
        norm += a * a;
      }
    }
    return dot / Math.sqrt(norm + 1);
  }
  for (const step of [0.5, 0.25])
    for (const key of ['sx', 'sy', 'dx', 'dy'] as const) {
      const initial = warp[key];
      const delta = step * (key === 'sx' || key === 'sy' ? 0.1 : 1);
      for (const d of [-delta, delta]) {
        const score = alignment({ ...warp, [key]: initial + d });
        if (score > best) {
          best = score;
          warp[key] = initial + d;
        }
      }
    }
  return warp;
}

function compare(query: Descriptor, reference: Descriptor) {
  const { dx, dy, sx, sy } = register(query.shape, reference.shape);
  let dot = 0,
    qn = 0,
    pn = 0,
    innerDot = 0,
    innerQ = 0,
    innerP = 0;
  for (let y = 2; y < height - 2; y++) {
    const v = position(y, height, 2 * dy, sy);
    if (v < 1 || v >= height - 2) continue;
    const iy = Math.floor(v);
    for (let x = 2; x < width - 2; x++) {
      const u = position(x, width, 2 * dx, sx);
      if (u < 1 || u >= width - 2) continue;
      const ix = Math.floor(u);
      const interior = body(x, y);
      for (let c = 0; c < 3; c++) {
        const q = sample(query.detail, (iy * width + ix) * 3 + c, 3, 3 * width, u - ix, v - iy);
        const p = reference.detail[(y * width + x) * 3 + c];
        dot += q * p;
        qn += q * q;
        pn += p * p;
        if (interior) {
          innerDot += q * p;
          innerQ += q * q;
          innerP += p * p;
        }
      }
    }
  }
  // Require contrast in both bodies before normalising: blank margins,
  // faint noise and a common header alone must not count as evidence.
  if (Math.min(innerP, innerQ) < 32) return 0;
  const inner = innerDot / Math.sqrt(innerP * innerQ),
    total = dot / Math.sqrt(qn * pn);
  return 0.75 * inner + 0.25 * total;
}

// Only four page numbers and scores survive each add(). A fourth close
// match means that even a full set of three suggestions would be arbitrary.
export function pageSearch(query: Descriptor) {
  // Cosine similarities and a near-tie window, not probabilities.
  const minimum = 0.72,
    near = 0.055;
  const ranked: (LocalMatch & { page: number })[] = [];
  function add(page: number, visual: Descriptor, partial?: LocalMatch) {
    if (!Number.isSafeInteger(page) || page < 0) return;
    const full = compare(query, visual);
    const match = partial && partial.score > full ? partial : { score: full };
    if (!(match.score >= minimum - near)) return;
    const duplicate = ranked.find((r) => r.page === page);
    if (duplicate) {
      if (duplicate.score < match.score) {
        duplicate.score = match.score;
        duplicate.region = match.region;
      }
    } else ranked.push({ page, ...match });
    ranked.sort((a, b) => b.score - a.score || a.page - b.page);
    if (ranked.length > 4) ranked.pop();
  }
  function result(): Matches {
    const best = ranked[0]?.score ?? 0;
    const pages = ranked.filter((r) => r.score >= best - near).map((r) => r.page);
    if (best < minimum || pages.length > 3) return { status: 'none', pages: [] };
    const out: Matches = { status: pages.length > 1 ? 'several' : 'single', pages };
    for (const row of ranked) {
      if (row.region && pages.includes(row.page)) (out.regions ??= {})[row.page] = row.region;
    }
    return out;
  }
  // Showing choices costs little. Preselecting a page in a fresh draft
  // needs a separated whole-page match, not a repeated diagram or a tile.
  function distinctPage() {
    const best = ranked[0];
    if (!best || best.region || best.score < 0.86 || best.score - (ranked[1]?.score ?? 0) < 0.12) return;
    return best.page;
  }
  return { add, result, distinctPage };
}

export function findPages(query: Descriptor, pages: readonly Reference[]): Matches {
  const search = pageSearch(query);
  for (const { page, visual } of pages) search.add(page, visual);
  return search.result();
}
