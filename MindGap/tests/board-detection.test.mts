import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectBoard } from '../studio/src/photo/board.ts';
import { findFrame } from '../studio/src/photo/autoFrame.ts';

type RGB = [number, number, number];
type Vertex = [number, number];
const green: RGB = [28, 62, 51],
  white: RGB = [243, 241, 236],
  wall: RGB = [136, 138, 140];
const width = 480,
  height = 300;
const flat = (x: number, y: number, w: number, h: number): Vertex[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const tilted: Vertex[] = [
  [42, 59],
  [431, 31],
  [407, 256],
  [62, 231],
];

// Independent rasterisation by intersections with the four supporting lines.
function photo(background: RGB) {
  const data = new Uint8ClampedArray(width * height * 4);
  function fill([a, b, c, d]: Vertex[], sample: (x: number, y: number) => RGB | undefined) {
    const at = (k: number, p: Vertex, q: Vertex, s: number) =>
      p[1 - k] + ((q[1 - k] - p[1 - k]) * (s - p[k])) / (q[k] - p[k]);
    for (let j = 0; j < height; j++)
      for (let i = 0; i < width; i++) {
        const x = i + 0.5,
          y = j + 0.5;
        const l = at(1, a, d, y),
          r = at(1, b, c, y),
          t = at(0, a, b, x),
          bottom = at(0, d, c, x);
        if (x < l || x >= r || y < t || y >= bottom) continue;
        const v = sample((x - l) / (r - l), (y - t) / (bottom - t));
        if (v) {
          const k = (j * width + i) * 4;
          data.set(v, k);
          data[k + 3] = 255;
        }
      }
  }
  fill(flat(0, 0, width, height), () => background);
  return { width, height, data, fill };
}
function lines(base: RGB, text: RGB) {
  return (u: number, v: number) => {
    if (u > 0.09 && u < 0.5 && v > 0.1 && v < 0.16) return text;
    if (u > 0.09 && u < 0.79 && v > 0.22 && v < 0.235) return text;
    if (u < 0.1 || v < 0.32 || v > 0.84) return base;
    const row = Math.floor((v - 0.32) / 0.14);
    return u < 0.84 - (row % 2) * 0.25 && (v - 0.32) % 0.14 < 0.04 && u % 0.11 < 0.085 ? text : base;
  };
}
test('有内容的投影、深色板面及白板沿四边定位，不截掉标题', () => {
  for (const [q, base, ink] of [
    [tilted, white, green],
    [tilted, green, white],
    [flat(58, 49, 352, 200), white, green],
  ] as const) {
    const p = photo(wall);
    p.fill(q, lines(base, ink));
    const result = detectBoard(p);
    assert.ok(Array.isArray(result), String(result));
    result.forEach(({ x, y }, j) => assert.ok(Math.hypot(x * width - q[j][0], y * height - q[j][1]) < 2));
  }
});
test('空面与竖格窗户的边界虽清楚，也不自动裁剪，手动找框仍可用', () => {
  for (const window of [false, true]) {
    const p = photo(wall);
    p.fill(tilted, (u, v) => (window && u > 0.47 && u < 0.51 && v > 0.08 && v < 0.92 ? green : white));
    assert.ok(Array.isArray(findFrame(p)));
    assert.equal(detectBoard(p), 'unclear');
  }
});
test('侧面的浅色公告不是包围板面的白纸，远处深色板面仍可定位', () => {
  const p = photo([195, 193, 186]);
  p.fill(flat(174, 107, 126, 76), lines(green, white));
  p.fill(flat(340, 72, 91, 100), lines(white, green));
  const q = detectBoard(p);
  assert.ok(Array.isArray(q), String(q));
  assert.ok(Math.abs(q[0].x * width - 174) < 1 && Math.abs(q[2].x * width - 300) < 1);
});
test('图片内的分栏表格与横向百叶窗不触发自动裁剪', () => {
  for (const grid of [true, false]) {
    const p = photo(wall);
    p.fill(flat(54, 45, 372, 210), (u, v) => {
      if (u > 0.055 && u < 0.945 && v > 0.08 && v < 0.91) {
        if (v % 0.125 < 0.019 || (grid && u % 0.18 < 0.011)) return green;
      }
      return white;
    });
    assert.equal(detectBoard(p), 'unclear');
  }
});
test('同一块有字的小图放在纸面或课件中央时，避免丢掉外围内容', () => {
  for (const nested of [false, true]) {
    const p = photo(nested ? wall : white);
    if (nested) p.fill(flat(42, 24, 396, 252), () => green);
    p.fill(flat(135, 87, 210, 126), nested ? lines(white, green) : lines(green, white));
    assert.ok(Array.isArray(findFrame(p)));
    assert.equal(detectBoard(p), 'unclear');
  }
});
test('两块等价的有效投影保持歧义；模糊照片不接受静态强边缘', () => {
  const pair = photo(wall);
  for (const x of [20, 260]) pair.fill(flat(x, 75, 198, 120), lines(white, green));
  assert.equal(detectBoard(pair), 'several');
  const p = photo(wall);
  p.fill(flat(56, 45, 368, 210), lines(white, green));
  for (let i = 0; i < 8; i++)
    for (const stride of [4, width * 4]) {
      const data = p.data.slice();
      for (let k = stride; k < data.length - stride; k++)
        p.data[k] = (data[k - stride] + data[k + stride] + 2 * data[k]) / 4;
    }
  assert.equal(detectBoard(p), 'unclear');
});
