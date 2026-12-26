export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Quad = [Point, Point, Point, Point];
export type Ratio = 'auto' | 'screen' | 'slide' | 'paper';
export type Project = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  g: number;
  h: number;
};

export const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(x, hi));
export function rectangle(a: Point, b: Point): Quad {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y),
    r = Math.max(a.x, b.x),
    s = Math.max(a.y, b.y);
  return [
    { x, y },
    { x: r, y },
    { x: r, y: s },
    { x, y: s },
  ];
}
export const frame = (inset = 0.055) => rectangle({ x: inset, y: inset }, { x: 1 - inset, y: 1 - inset });
export function oriented(size: Size, turn: number): Size {
  return turn % 2 ? { width: size.height, height: size.width } : size;
}

// On a quarter-turn, rotate all points and put the new upper-left corner
// first. To sample the original image, undo only the point rotation.
export function rotate(q: Quad): Quad {
  return [q[3], q[0], q[1], q[2]].map(({ x, y }) => ({ x: 1 - y, y: x })) as Quad;
}
export function original(q: Quad, turn: number): Quad {
  return q.map(({ x, y }) => {
    for (let i = 0; i < turn; i++) [x, y] = [y, 1 - x];
    return { x: clamp(x), y: clamp(y) };
  }) as Quad;
}
export const pixels = (q: Quad, s: Size) => q.map((p) => ({ x: p.x * s.width, y: p.y * s.height })) as Quad;
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

// Closed-form projective map from the unit square, clockwise. The inverse
// sampling direction covers every output pixel, including very slanted edges.
export function project([a, b, c, d]: Quad): Project {
  const u = b.x - c.x,
    v = d.x - c.x,
    w = b.y - c.y,
    z = d.y - c.y;
  const rx = a.x - b.x + c.x - d.x,
    ry = a.y - b.y + c.y - d.y;
  const det = u * z - v * w;
  if (Math.abs(det) < 1e-12) throw Error('请展开选框的四个角。');
  const g = (rx * z - v * ry) / det,
    h = (u * ry - rx * w) / det;
  return {
    a: b.x * (1 + g) - a.x,
    b: d.x * (1 + h) - a.x,
    c: a.x,
    d: b.y * (1 + g) - a.y,
    e: d.y * (1 + h) - a.y,
    f: a.y,
    g,
    h,
  };
}
export function map(m: Project, x: number, y: number): Point {
  const k = 1 / (1 + m.g * x + m.h * y);
  return { x: (m.a * x + m.b * y + m.c) * k, y: (m.d * x + m.e * y + m.f) * k };
}

export function valid(q: Quad, size: Size) {
  if (!q.every(({ x, y }) => x >= 0 && x <= 1 && y >= 0 && y <= 1)) return false;
  const ps = pixels(q, size);
  for (let i = 0; i < 4; i++) {
    const a = ps[i],
      b = ps[(i + 1) % 4],
      c = ps[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const ab = distance(a, b);
    if (ab < 20 || cross < Math.max(160, 0.06 * ab * distance(b, c))) return false;
  }
  const { g, h } = project(ps);
  const den = [1, 1 + g, 1 + h, 1 + g + h];
  return Math.min(...den) > 0.02 * Math.max(...den);
}
export function drag(q: Quad, corner: number, dx: number, dy: number, size: Size): Quad {
  if (corner < 0) {
    const xs = q.map((p) => p.x),
      ys = q.map((p) => p.y);
    dx = clamp(dx, -Math.min(...xs), 1 - Math.max(...xs));
    dy = clamp(dy, -Math.min(...ys), 1 - Math.max(...ys));
    return q.map((p) => ({ x: clamp(p.x + dx), y: clamp(p.y + dy) })) as Quad;
  }
  const next = q.slice() as Quad;
  const { x, y } = q[corner];
  const move = (k: number) => {
    next[corner] = { x: clamp(x + dx * k), y: clamp(y + dy * k) };
  };
  move(1);
  if (!valid(next, size)) {
    let lo = 0,
      hi = 1;
    for (let n = 0; n < 14; n++) {
      const k = (lo + hi) / 2;
      move(k);
      if (valid(next, size)) lo = k;
      else hi = k;
    }
    move(lo);
  }
  return next;
}

export function fit(w: number, h: number, long: number, area: number): Size {
  const k = Math.min(1, long / Math.max(w, h), Math.sqrt(area / (w * h)));
  return { width: Math.max(1, Math.floor(w * k + 1e-7)), height: Math.max(1, Math.floor(h * k + 1e-7)) };
}

// With square sensor pixels and a centred principal point, the two directions
// of a rectangular board are perpendicular in camera coordinates. For a nearly
// parallel edge pair the focal estimate is unstable; use visible lengths.
function estimate(ps: Quad, size: Size, fallback: number) {
  const { a, b, d, e, g, h } = project(ps);
  if (Math.abs(g) < 0.035 || Math.abs(h) < 0.035) return fallback;
  const x = a - (size.width * g) / 2,
    y = d - (size.height * g) / 2;
  const u = b - (size.width * h) / 2,
    v = e - (size.height * h) / 2;
  const f2 = -(x * u + y * v) / (g * h);
  const span = Math.max(size.width, size.height);
  if (f2 < (0.35 * span) ** 2 || f2 > (4 * span) ** 2) return fallback;
  const ratio = Math.sqrt((x * x + y * y + f2 * g * g) / (u * u + v * v + f2 * h * h));
  return ratio > fallback * 0.55 && ratio < fallback * 1.85 ? ratio : fallback;
}

export function destination(q: Quad, size: Size, mode: Ratio): Size {
  if (!valid(q, size)) throw Error('请把四角向外拉开，避免交叉。');
  const ps = pixels(q, size),
    [a, b, c, d] = ps;
  const width = Math.max(distance(a, b), distance(c, d));
  const height = Math.max(distance(a, d), distance(b, c));
  const ratio =
    mode === 'auto'
      ? estimate(ps, size, width / height)
      : mode === 'screen'
        ? 16 / 9
        : mode === 'slide'
          ? 4 / 3
          : 1 / Math.SQRT2;
  const w = Math.sqrt(width * height * ratio);
  const result = fit(w, w / ratio, 3000, 3200000);
  if (Math.min(result.width, result.height) < 20) throw Error('选框太窄，请框住更多内容。');
  return result;
}
