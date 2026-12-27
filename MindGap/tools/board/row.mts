// A second renderer for stress checks only. Brush paths, inverse mapping
// and light fall-off here are independent of slate.py and the model fit.
import { project, type Quad } from '../../studio/src/photo/geometry.ts';

export const targets = ['back', 'dust', 'shadow', 'panel', 'glare'] as const;
export const distractors = ['vacant', 'curtain', 'schedule', 'leaf', 'shared'] as const;
type Scene = (typeof targets)[number] | (typeof distractors)[number];

function random(seed: number) {
  return () => {
    seed = Math.imul(seed, 1664525) + 1013904223;
    return (seed >>> 0) / 4294967296;
  };
}

// Draw short strokes rather than typeset characters. The texture map
// represents deposited chalk, not RGB, and can later be partly wiped.
function brush(kind: Scene, r: () => number, exam: boolean) {
  const w = 640,
    h = 240,
    mask = new Uint8Array(w * h);
  function path(x: number, y: number, u: number, v: number, thickness = 2) {
    const n = Math.ceil(Math.hypot(u - x, v - y));
    for (let k = 0; k <= n; k++) {
      const i = Math.floor(x + ((u - x) * k) / Math.max(n, 1) + 0.35 * r());
      const j = Math.floor(y + ((v - y) * k) / Math.max(n, 1) + 0.35 * r());
      for (let b = 0; b < thickness; b++)
        for (let a = 0; a < thickness; a++) {
          if (i + a < 0 || i + a >= w || j + b < 0 || j + b >= h) continue;
          mask[(j + b) * w + i + a] = 135 + 120 * r();
        }
    }
  }
  if (kind === 'schedule') {
    for (let i = 84; i < w; i += 94) path(i, 0, i, h, 3);
    for (let j = 32; j < h; j += 38) path(0, j, w, j, 3);
  } else if (kind === 'curtain') {
    for (let x = 12; x < w; x += 15 + Math.floor(r() * 8)) path(x, 0, x + 1, h, 7);
  } else if (kind !== 'vacant') {
    const step = exam ? 34 : 44;
    for (let y = 18; y < h - step * 0.6; y += step) {
      for (let x = 21; x < r() * 122 + 344; x += 23 + r() * 12) {
        if (r() < 0.14) continue;
        const left = x + r() * 4,
          top = y + r() * 6,
          scale = 11 + r() * 7;
        path(left, top + 3, left + scale, top + 1);
        const style = Math.floor(r() * 5);
        if (exam) path(left + scale * 0.5, top, left + 2, top + scale);
        if (style === 0 || style === 1) path(left, top + 10, left + scale, top + 11);
        if (style > 1) path(left + scale, top + 1, left + scale, top + scale);
        if (style !== 0) path(left + scale * 0.4, top - 2, left + scale * 0.4, top + scale);
        if (style === 2 || style === 3) path(left, top + scale, left + scale, top + scale - 1);
        if (style === 4) path(left, top + scale, left + scale, top + 6);
      }
    }
    path(486, 35, 485, 192);
    path(427, 144, 606, 142);
    for (let j = 0; j < 155; j += 3) {
      const f = (k: number) => (exam ? 110 + 53 * Math.sin(k / 20) : 178 - 0.005 * (k - 10) ** 2);
      path(443 + j, f(j), 446 + j, f(j + 3));
    }
  }
  return (u: number, v: number) => {
    const x = Math.min(w - 2, u * (w - 1)),
      y = Math.min(h - 2, v * (h - 1));
    const a = Math.floor(x),
      b = Math.floor(y),
      i = b * w + a;
    const d = x - a,
      e = y - b;
    return (
      ((mask[i] * (1 - d) + mask[i + 1] * d) * (1 - e) + (mask[i + w] * (1 - d) + mask[i + w + 1] * d) * e) /
      255
    );
  };
}

export function rowScene(kind: Scene, seed: number, exam = false) {
  const r = random(seed);
  const width = exam ? 482 : 448,
    height = exam ? 300 : 297;
  const data = new Uint8ClampedArray(width * height * 4);
  const wide = kind === 'back' ? 136 + r() * 69 : kind === 'leaf' ? 189 + r() * 77 : 245 + r() * 119;
  const high = Math.min(height * 0.5, wide / (1.76 + r() * 1.51));
  const cx = width * (0.465 + 0.07 * r()),
    cy = height * (0.42 + 0.16 * r());
  const rise = wide * (r() - 0.5) * (exam ? 0.235 : 0.154);
  const scale = 0.67 + r() * 0.58;
  const skew = (r() - 0.5) * Math.min(high * 0.36, width * 0.93 - wide - 12);
  const points: Quad = [
    { x: cx - wide / 2, y: cy - high / 2 - rise / 2 },
    { x: cx + wide / 2, y: cy - (scale * high) / 2 + rise / 2 },
    { x: cx + wide / 2 + skew, y: cy + (scale * high) / 2 + rise / 2 },
    { x: cx - wide / 2 + skew * 0.51, y: cy + high / 2 - rise / 2 },
  ];
  const t = project(points);
  const colour = kind === 'panel' || kind === 'shadow';
  const base = 45 + r() * 52;
  const wall = kind === 'leaf' ? 229 : colour ? base + r() * 24 : 142 + r() * 68;
  const ink = brush(kind, r, exam);
  const left = kind === 'shadow' ? 50 : 19;
  const contrast = kind === 'dust' ? 44 + r() * 26 : 78 + r() * 48;
  const glow = kind === 'glare' ? 87 : 18;
  const grain = (exam ? 8 : 4) + r() * 9;
  const rail = kind === 'panel' ? 0 : kind === 'shadow' ? 3 : 1 + r() * 6;
  const fleck = kind === 'vacant' ? 18 : 7;
  const stripe = r() * 5;
  const obstruction = kind === 'glare' || kind === 'dust';
  // Evaluate the inverse projection per pixel. Keep board light independent
  // of the wall; the panel group has a similar luminance but a distinct tint.
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const x = i + 0.5,
        y = j + 0.5;
      const a = t.a - x * t.g,
        b = t.b - x * t.h,
        c = t.d - y * t.g,
        d = t.e - y * t.h;
      const u = ((x - t.c) * d - (y - t.f) * b) / (a * d - b * c);
      const v = ((y - t.f) * a - (x - t.c) * c) / (a * d - b * c);
      let value = wall + 4 * Math.sin(x * 0.028) + 3 * Math.sin(y * 0.03),
        tint = kind === 'leaf' ? 0 : colour ? 17 : 7;
      if (kind === 'leaf') {
        if (i % 12 < 8 && j % 19 < 6 && r() > 0.47) value = 81;
      } else {
        if (y > height * 0.83) value = 75 + 36 * Math.cos(Math.floor(x / 50));
        if (Math.abs(x * 0.045 + y - 39) < 3) value = 95;
        if (x < width * 0.14 && y > 56 && y < height * 0.8) value = 152 + 38 * Math.floor((x % 29) / 21);
      }
      if (0 <= u && u < 1 && 0 <= v && v < 1) {
        const streak = 3.3 * Math.sin(21 * u + stripe + 3 * v);
        const pool = glow * Math.exp(-10 * ((u - 0.72) ** 2 + (v - 0.34) ** 2));
        const light = left * (u - 0.52) + 18 * (v - 0.45) + streak + pool;
        const marks =
          ink(u, v) * 0.55 +
          ink(Math.max(0, u - 0.62 / wide), v) * 0.2 +
          ink(u, Math.max(0, v - 0.62 / high)) * 0.25;
        value = base + light + contrast * marks + fleck * Math.sin(20 * v + 5 * u) * Math.sin(15 * u + v);
        tint = -(colour ? 25 : 12) * (1 - marks);
        if (kind === 'shared' && Math.abs(u - 0.49) < 0.012) {
          value = 186;
          tint = 0;
        }
      } else if (Math.max(-u * wide, (u - 1) * wide, -v * high, (v - 1) * high) < rail) {
        value = kind === 'shadow' ? 123 : 59 + 21 * Math.sin(stripe);
        tint = 0;
      }
      if (obstruction && x > cx + wide * 0.17 && x < cx + wide * 0.3 && y > cy + high * 0.38) {
        value = 37;
        tint = 3;
      }
      value += (r() + r() - 1) * grain;
      const k = (j * width + i) * 4;
      data[k] = value + tint;
      data[k + 1] = value - tint * 0.42;
      data[k + 2] = value - tint * 0.16;
      data[k + 3] = 255;
    }
  const truth = targets.some((s) => s === kind)
    ? (points.map(({ x, y }) => ({ x: x / width, y: y / height })) as Quad)
    : null;
  return { data, width, height, kind, seed, truth, split: exam ? 'row-exam' : 'row-study' };
}

export function* rowGroup(exam: boolean) {
  const kinds = [...targets, ...distractors];
  for (let i = 0; i < (exam ? 20 : 8); i++)
    for (const [j, kind] of kinds.entries())
      yield rowScene(kind, Math.imul((exam ? 433 : 239) + i * kinds.length + j, 2654435761) >>> 0, exam);
}
