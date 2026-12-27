// Original CPU-only procedural images. The labels and corners are set by
// the scene graph, never by fitting a frame or looking at model output.
export const kinds = [
  'screen',
  'chalk',
  'white',
  'empty',
  'window',
  'page',
  'poster',
  'plot',
  'grid',
  'blur',
  'pair',
  'blinds',
  'inset',
  'dots',
  'formula',
] as const;
export type Kind = (typeof kinds)[number];
type Color = [number, number, number];
type Vertex = { x: number; y: number };
type Panel = [Vertex, Vertex, Vertex, Vertex];

export function scene(kind: Kind, seed: number, novel = false, audit = false) {
  let state = seed;
  function rand() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const range = (a: number, b: number) => a + (b - a) * rand();
  const pick = <T,>(values: T[]) => values[Math.floor(rand() * values.length)];
  const tone = (v: number, tint = 7): Color => [v + range(-tint, tint), v, v + range(-tint, tint)];
  const portrait = rand() < 0.22 && kind !== 'pair';
  const width = audit ? (portrait ? 262 : 410) : portrait ? 232 : novel ? 392 : 336,
    height = audit ? (portrait ? 392 : 234) : portrait ? 340 : novel ? 260 : 212;
  const n = width * height;
  const data = new Uint8ClampedArray(4 * n);
  function paint(points: Vertex[], c: Color) {
    const top = Math.max(0, Math.round(Math.min(...points.map((p) => p.y))));
    const bottom = Math.min(height, Math.round(Math.max(...points.map((p) => p.y))));
    for (let y = top; y < bottom; y++) {
      let x0 = width,
        x1 = 0;
      for (let i = 0; i < points.length; i++) {
        const a = points[i],
          b = points[(i + 1) % points.length];
        if (a.y > y + 0.5 === b.y > y + 0.5) continue;
        const x = Math.round(a.x + ((y + 0.5 - a.y) * (b.x - a.x)) / (b.y - a.y));
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
      }
      for (let x = Math.max(x0, 0); x < Math.min(x1, width); x++) {
        const p = (x + y * width) * 4;
        data[p] = c[0];
        data[p + 1] = c[1];
        data[p + 2] = c[2];
        data[p + 3] = 255;
      }
    }
  }
  function plane([a, b, c, d]: Panel) {
    const at = (u: number, v: number) => ({
      x: (1 - v) * (a.x + u * (b.x - a.x)) + v * (d.x + u * (c.x - d.x)),
      y: (1 - v) * (a.y + u * (b.y - a.y)) + v * (d.y + u * (c.y - d.y)),
    });
    return (x: number, y: number, w: number, h: number, color: Color) =>
      paint([at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)], color);
  }
  const room = plane([
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ]);
  const paper = kind === 'page' || kind === 'grid' || kind === 'inset';
  const dark =
    kind === 'chalk' || kind === 'inset' || (kind !== 'screen' && kind !== 'white' && rand() < 0.4);
  const surface: Color = dark
    ? pick<Color>([tone(range(30, 80)), [24, range(52, 90), range(46, 86)], [31, 50, 89]])
    : tone(range(218, 252), 13);
  const ink = tone(dark ? range(160, 255) : range(18, 108), 18);
  const wall = paper ? tone(range(218, 254)) : tone(dark ? range(137, 239) : range(37, 171), 18);
  room(0, 0, 1, 1, wall);
  if (paper && kind !== 'inset') {
    const step = range(0.035, 0.086);
    for (let y = 0.045; y < 0.975; y += step) {
      for (let x = 0.05; x < 0.84; x += range(0.06, 0.15))
        room(x, y, range(0.035, 0.095), step * range(0.1, 0.36), tone(range(28, 114)));
    }
  } else if (!paper && rand() < 0.6) {
    room(0, 0.88, 1, 0.12, tone(range(65, 170), 27));
    for (let x = 0; x < 1; x += 0.32) room(x, 0.9, 0.28, 0.1, tone(range(30, 139), 33));
  }
  function panel(cx: number, cy: number, w: number, h: number): Panel {
    const skew = rand() < 0.31 || kind === 'inset' ? 0 : 1;
    const dx = skew * range(-0.12, 0.12) * w,
      dy = skew * range(-0.14, 0.14) * h;
    const a = skew * range(-0.11, 0.11) * w,
      b = skew * range(-0.13, 0.13) * h;
    return [
      { x: cx - w / 2 + dx + a, y: cy - h / 2 + dy + b },
      { x: cx + w / 2 + dx - a, y: cy - h / 2 - dy - b },
      { x: cx + w / 2 - dx + a, y: cy + h / 2 - dy + b },
      { x: cx - w / 2 - dx - a, y: cy + h / 2 + dy - b },
    ];
  }
  const ratio = kind === 'poster' ? range(0.69, 1.05) : range(1.18, 2.31);
  const w = Math.min(
    width * range(paper ? 0.28 : portrait ? 0.55 : 0.33, paper ? 0.61 : 0.81),
    height * ratio * 0.72,
  );
  const h = w / ratio;
  const board = panel(
    width / 2 + range(-0.29, 0.29) * (width - w),
    height / 2 + range(-0.31, 0.23) * (height - h),
    w,
    h,
  );
  const rect = plane(board);
  const paintText = (box: ReturnType<typeof plane>) => {
    const rows = Math.floor(range(3, 9)),
      top = range(0.05, 0.15),
      step = (range(0.76, 0.98) - top) / rows;
    const style = novel ? 3 : pick([0, 1, 2]);
    const chart = rand() < 0.22;
    for (let row = 0; row < rows; row++) {
      const y = top + row * step;
      const end = chart ? range(0.28, 0.5) : range(0.43, 0.92);
      const color = row === 0 && rand() < 0.45 ? ((dark ? [254, 191, 77] : [37, 93, 172]) as Color) : ink;
      const th = range(0.16, 0.38) * step;
      if (!style) box(0.1, y, end - 0.1, th, color);
      else if (style === 1) {
        for (let x = 0.08; x < end; x += range(0.07, 0.145)) box(x, y, range(0.035, 0.09), th, color);
      } else {
        for (let x = 0.09; x < end; x += range(0.027, 0.057)) {
          const k = range(0.014, 0.034);
          box(x, y, k * 0.28, th * 1.5, color);
          box(x, y + th * 0.45, k, th * 0.45, color);
          if (style === 3 || rand() < 0.5) box(x + k * 0.68, y, k * 0.26, th * 1.45, color);
          if (style === 3) box(x, y + th * 1.3, k, th * 0.35, color);
        }
      }
    }
    if (rand() < 0.45) box(0.08, top + step * 0.73, range(0.48, 0.81), 0.013, ink);
    if (chart)
      for (let x = 0.63; x < 0.92; x += 0.07) {
        const y = range(0.31, 0.62);
        box(x, y, 0.04, 0.72 - y, tone(range(72, 173), 64));
      }
  };
  if (!paper && kind !== 'pair' && rand() < 0.28) {
    const w0 = range(0.13, 0.25),
      h0 = range(0.15, 0.48);
    const x0 = rand() < 0.5 ? 0.01 : 0.99 - w0,
      y0 = range(0.06, 0.45);
    room(x0, y0, w0, h0, tone(range(226, 251)));
    for (let i = 1; i < 4; i++) room(x0 + 0.02, y0 + (i * h0) / 5, w0 * range(0.4, 0.78), 0.01, tone(56));
  }
  if (kind === 'pair') {
    for (const x of [0.26, 0.74]) {
      const screen = plane(panel(x * width, height * 0.46, width * 0.36, height * 0.36));
      screen(0, 0, 1, 1, surface);
      paintText(screen);
    }
  } else {
    if (rand() < 0.45) rect(-0.017, -0.028, 1.034, 1.056, tone(range(35, 126), 12));
    rect(0, 0, 1, 1, surface);
    if (kind === 'window') {
      const sky: Color = [range(113, 207), range(184, 237), 243];
      rect(0, 0, 1, 1, sky);
      const frame = tone(range(25, 99));
      if (rand() < 0.35) rect(0.48, 0, 0.044, 1, frame);
      else rect(0.48, 0.04, 0.044, 0.92, frame);
      if (rand() < 0.6) rect(0.04, 0.36, 0.92, 0.045, frame);
      if (novel) rect(0, 0.77, 1, 0.23, tone(140, 45));
    } else if (kind === 'formula') {
      for (let j = 0; j < 3; j++) {
        const y = 0.16 + j * 0.205;
        rect(0.09, y, range(0.28, 0.68), range(0.012, 0.034), ink);
        if (novel) rect(0.21, y - 0.035, 0.012, 0.09, ink);
      }
    } else if (kind === 'dots') {
      const gap = range(0.074, 0.15),
        spacing = range(0.04, 0.082),
        end = range(0.72, 0.93);
      for (let x = 0.08; x < 0.91; x += spacing)
        for (let y = 0.08; y < end; y += gap) rect(x, y, spacing * 0.32, gap * 0.42, ink);
    } else if (kind === 'blinds') {
      const pitch = range(0.074, 0.19);
      for (let y = 0.08; y < 0.91; y += pitch) rect(0.045, y, 0.91, range(0.01, 0.039), ink);
    } else if (kind === 'grid') {
      const pad = range(0.06, 0.16);
      for (let j = 1; j < 6; j++) rect(pad, j / 6, 1 - 2 * pad, 0.012, ink);
      for (let j = 1; j < 4; j++) rect(j / 4, pad, 0.009, 1 - 2 * pad, ink);
    } else if (kind === 'plot') {
      for (let x = 0.13; x < 0.85; x += 0.11) {
        const top = range(0.14, 0.64);
        rect(x, top, 0.07, 0.85 - top, tone(range(72, 173), 64));
      }
      rect(0.08, 0.85, 0.84, 0.01, ink);
    } else if (kind !== 'empty') {
      paintText(rect);
      if (kind === 'white')
        for (let j = 0; j < 4; j++)
          rect(range(0.17, 0.64), range(0.14, 0.84), range(0.035, 0.21), 0.012, [166, 22, 51]);
    }
  }
  // Defocus before adding a weak illumination ramp and sensor noise.
  const blur = kind === 'blur' ? pick([6, 9, 13]) : pick([0, 0, 1]);
  if (blur) {
    const tmp = new Uint8ClampedArray(data.length);
    for (let pass = 0; pass < blur; pass++) {
      for (let i = 4; i < 4 * n - 4; i++) tmp[i] = (data[i - 4] + 2 * data[i] + data[i + 4]) / 4;
      for (let i = 4 * width; i < 4 * (n - width); i++)
        data[i] = (tmp[i - 4 * width] + 2 * tmp[i] + tmp[i + 4 * width]) / 4;
    }
  }
  const ramp = range(-21, 21),
    noise = range(1, novel ? 11 : 8);
  for (let i = 0; i < n; i++) {
    const jitter = range(-noise, noise) + ramp * (i / n - 0.5);
    data[4 * i] += jitter;
    data[4 * i + 1] += jitter;
    data[4 * i + 2] += jitter;
  }
  const truth = ['screen', 'chalk', 'white', 'formula'].includes(kind)
    ? board.map((p) => ({ x: p.x / width, y: p.y / height }))
    : null;
  return { width, height, data, truth, kind };
}
