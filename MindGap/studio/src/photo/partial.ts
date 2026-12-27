import {
  describe,
  pageSearch,
  sample,
  visualWidth,
  visualHeight,
  type Descriptor,
  type LocalMatch,
} from './visual.ts';

export type Frame = { pixels: Uint8ClampedArray; aspect: number };
const w = visualWidth / 2,
  h = visualHeight / 2;

// A phone may capture only a side or a corner of the projected page.
// Fit a bounded set of sizes once per page shape, not at every position.
function fit(photo: Frame, cols: number, rows: number) {
  const out = new Uint8ClampedArray(visualWidth * visualHeight * 4);
  const stepX = w / cols,
    stepY = h / rows;
  for (let y = 0; y < visualHeight; y++) {
    const v = Math.max(0, Math.min(visualHeight - 1, (y + 0.5) * stepY - 0.5));
    const y0 = Math.floor(v),
      y1 = Math.min(y0 + 1, visualHeight - 1);
    for (let x = 0; x < visualWidth; x++) {
      const u = Math.max(0, Math.min(visualWidth - 1, (x + 0.5) * stepX - 0.5));
      const x0 = Math.floor(u),
        x1 = Math.min(x0 + 1, visualWidth - 1);
      for (let c = 0; c < 3; c++) {
        const i = (y0 * visualWidth + x0) * 4 + c,
          j = (y1 * visualWidth + x0) * 4 + c;
        const dx = 4 * (x1 - x0);
        const a = photo.pixels[i] * (1 - u + x0) + photo.pixels[i + dx] * (u - x0);
        const b = photo.pixels[j] * (1 - u + x0) + photo.pixels[j + dx] * (u - x0);
        out[(y * visualWidth + x) * 4 + c] = a * (1 - v + y0) + b * (v - y0);
      }
    }
  }
  return { detail: describe(out).detail, cols, rows };
}

type Tile = ReturnType<typeof fit>;
type Offset = { x: number; y: number };
type Pose = Offset & { sx: number; sy: number };

// A cheap luminance pass nominates one location per scale. Intersect the
// interior of both views so common title and footer strips cannot vote.
function propose({ cols, rows, detail }: Tile, page: Descriptor): Offset | undefined {
  let best = 0;
  let candidate: Offset | undefined;
  for (let y = 0; y <= h - rows; y++) {
    const top = Math.max(2, 16 - y),
      bottom = Math.min(rows - 2, h - 10 - y);
    if (bottom - top < 9) continue;
    for (let x = 0; x <= w - cols; x++) {
      const left = Math.max(2, 6 - x),
        right = Math.min(cols - 2, w - 6 - x);
      if (right - left < 12 || (right - left) * (bottom - top) < 400) continue;
      const shift = (y * w + x) * 3;
      let xx = 0,
        xy = 0,
        yy = 0;
      for (let j = top; j < bottom; j += 3) {
        const end = (j * w + right) * 3;
        for (let i = (j * w + left) * 3; i < end; i += 9) {
          const a = detail[i],
            b = page.detail[i + shift];
          xx += a * a;
          xy += a * b;
          yy += b * b;
        }
      }
      const score = xy / Math.sqrt((xx + 0.25) * (yy + 0.25));
      if (score > best) {
        best = score;
        candidate = { x, y };
      }
    }
  }
  return candidate;
}

// A one-cell displacement can completely shift a line of thin text. Refine
// a *single* transformation for all the strokes, then compare all channels.
function verify({ cols, rows, detail }: Tile, page: Descriptor, at: Offset): LocalMatch {
  const left = Math.max(2, 6 - at.x),
    right = Math.min(cols - 2, w - 6 - at.x);
  const top = Math.max(2, 16 - at.y),
    bottom = Math.min(rows - 2, h - 10 - at.y);
  function similarity({ x, y, sx, sy }: Pose) {
    let xx = 0,
      xy = 0,
      yy = 0;
    for (let j = top; j < bottom; j++) {
      const v = j + y + sy * ((2 * j + 1) / rows - 1),
        iy = Math.floor(v);
      if (iy < 0 || iy >= h - 1) continue;
      for (let i = left; i < right; i++) {
        const u = i + x + sx * ((2 * i + 1) / cols - 1),
          ix = Math.floor(u);
        if (ix < 0 || ix >= w - 1) continue;
        for (let c = 0; c < 3; c++) {
          const a = detail[3 * (j * w + i) + c];
          const b = sample(page.detail, 3 * (iy * w + ix) + c, 3, 3 * w, u - ix, v - iy);
          xx += a * a;
          xy += a * b;
          yy += b * b;
        }
      }
    }
    return Math.min(xx, yy) < 32 ? 0 : xy / Math.sqrt(xx * yy);
  }
  let pose: Pose = { ...at, sx: 0, sy: 0 };
  let best = similarity(pose);
  if (best < 0.38) return { score: 0 };
  for (const step of [0.65, 0.35, 0.15]) {
    for (const k of ['y', 'x', 'sy', 'sx'] as const) {
      const center = pose[k];
      for (const d of [-step, step]) {
        const next: Pose = { ...pose, [k]: center + d };
        const score = similarity(next);
        if (score > best) {
          pose = next;
          best = score;
        }
      }
    }
  }
  const { x, y, sx, sy } = pose;
  // Covering only a portion of a slide and searching more positions both
  // call for stronger evidence than the full-page comparison.
  return {
    score: best - 0.08,
    region: {
      left: Math.max(0, (x - sx) / w),
      right: Math.min(1, (x + cols + sx) / w),
      top: Math.max(0, (y - sy) / h),
      bottom: Math.min(1, (y + rows + sy) / h),
    },
  };
}

export function projectionSearch(photo: Frame) {
  const search = pageSearch(describe(photo.pixels));
  let aspectKey = 0;
  let tiles: Tile[] = [];
  function add(page: number, reference: Descriptor, aspect: number) {
    const ratio = photo.aspect / aspect;
    const fraction = Math.min(ratio, 1 / ratio);
    let local: LocalMatch | undefined;
    if (fraction >= 0.36 && fraction <= 0.82) {
      if (aspectKey !== aspect) {
        aspectKey = aspect;
        tiles = [];
        for (const scale of [1, 0.95, 0.9, 0.85, 0.8]) {
          if (fraction * scale * scale < 0.3) break;
          tiles.push(
            fit(
              photo,
              Math.round(w * Math.min(ratio, 1) * scale),
              Math.round(h * Math.min(1 / ratio, 1) * scale),
            ),
          );
        }
      }
      for (const tile of tiles) {
        const pos = propose(tile, reference);
        if (!pos) continue;
        const match = verify(tile, reference, pos);
        if (!local || match.score > local.score) local = match;
      }
    }
    search.add(page, reference, local);
  }
  return { add, result: search.result, distinctPage: search.distinctPage };
}
