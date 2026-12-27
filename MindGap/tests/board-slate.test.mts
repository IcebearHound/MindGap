import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { boardAssessment, detectBoard } from '../studio/src/photo/board.ts';
import { slateHints } from '../studio/src/photo/boardSlate.ts';
import { findFrame } from '../studio/src/photo/autoFrame.ts';
import { pixels, type Quad } from '../studio/src/photo/geometry.ts';

const width = 456,
  height = 300;
type Style = 'distant' | 'colour' | 'pair' | 'blank' | 'paper' | 'grid';
function scene(style: Style) {
  const data = new Uint8ClampedArray(width * height * 4);
  const w = style === 'colour' ? 336 : 172,
    h = style === 'colour' ? 64 : 76;
  const left = style === 'pair' ? [28, 256] : [(width - w) / 2];
  const top = 102;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = 4 * (x + y * width);
      const wall = style === 'paper' ? 233 : 153;
      let r = wall,
        g = wall,
        b = wall;
      if (style === 'colour') {
        r = 120;
        g = 60;
        b = 52;
      }
      const start = left.find((l) => x >= l && x < l + w);
      if (start !== undefined && y >= top && y < top + h) {
        const u = x - start,
          v = y - top;
        const a = Math.floor(v / 16),
          z = u - (9 + 4 * a),
          cell = Math.floor(z / 11);
        const mark =
          z > 0 &&
          z < Math.min(w * 0.56, 156) &&
          ((v % 16 === 6 && z % 11 < 8) ||
            (z % 11 === 5 && v % 16 > 3 && v % 16 < 9 + a) ||
            (cell % 3 === 1 && v % 16 === 10 && z % 11 < 6));
        const curve = u > w * 0.64 && u < w * 0.94 && Math.abs(v - h * 0.51 - 13 * Math.sin(0.18 * u)) < 0.95;
        const grid = u % 37 < 2 || v % 19 < 2;
        const ink = style === 'blank' ? 0 : style === 'grid' ? (grid ? 96 : 0) : mark || curve ? 25 : 0;
        const light = style === 'colour' ? 0 : (14 * u) / w + (8 * v) / h;
        r = 44 + light + ink;
        g = 82 + light + ink;
        b = 78 + light + ink;
      }
      const grain = ((11 * x + 35 * y) % 5) - 2;
      data[i] = r + grain;
      data[i + 1] = g + grain;
      data[i + 2] = b + grain;
      data[i + 3] = 255;
    }
  return { image: { data, width, height }, left, w, h, top };
}
function accurate(q: Quad, s: ReturnType<typeof scene>, left: number) {
  const expected = [
    [left, s.top],
    [left + s.w, s.top],
    [left + s.w, s.top + s.h],
    [left, s.top + s.h],
  ];
  for (const [i, p] of pixels(q, s.image).entries())
    assert.ok(Math.hypot(p.x - expected[i][0], p.y - expected[i][1]) < 2);
}

test('远处的细粉笔字：沿用已有几何四角，弱字不等于空板', () => {
  const s = scene('distant'),
    { image } = s;
  const original = image.data.slice();
  assert.equal(boardAssessment(image).result, 'unclear');
  const previous = findFrame(image),
    current = detectBoard(image);
  assert.ok(Array.isArray(previous) && Array.isArray(current));
  accurate(current, s, s.left[0]);
  accurate(previous, s, s.left[0]);
  const hints = slateHints(image);
  assert.equal(hints.length, 1);
  accurate(hints[0], s, s.left[0]);
  assert.deepEqual(image.data, original);
});

test('木墙和宽黑板亮度几乎相同，使用色差轮廓；手动几何行为不变', () => {
  const s = scene('colour'),
    { image } = s;
  assert.equal(findFrame(image), 'unclear');
  assert.equal(boardAssessment(image).result, 'unclear');
  const result = detectBoard(image);
  assert.ok(Array.isArray(result));
  accurate(result, s, s.left[0]);
  const hints = slateHints(image);
  assert.equal(hints.length, 1);
  accurate(hints[0], s, s.left[0]);
});

test('双板只给两条人工候选，不替用户选择、不把两板合框', () => {
  const s = scene('pair');
  assert.equal(detectBoard(s.image), 'several');
  const hints = slateHints(s.image).sort((a, b) => a[0].x - b[0].x);
  assert.equal(hints.length, 2);
  hints.forEach((q, i) => accurate(q, s, s.left[i]));
});

test('不把空板、纸上插图、完整表格当作粉笔板；非法缩略图没有候选', () => {
  for (const kind of ['blank', 'paper', 'grid'] as const) {
    const { image } = scene(kind);
    assert.ok(!Array.isArray(detectBoard(image)), kind);
    assert.deepEqual(slateHints(image), [], kind);
  }
  for (const [width, height] of [
    [0, 0],
    [128, 128],
    [100000, 100000],
  ]) {
    const image = { data: new Uint8ClampedArray(0), width, height };
    assert.equal(detectBoard(image), 'unclear');
    assert.deepEqual(slateHints(image), []);
  }
});
