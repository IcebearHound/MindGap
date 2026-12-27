import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { boardAssessment, detectBoard } from '../studio/src/photo/board.ts';
import { slateHints } from '../studio/src/photo/boardSlate.ts';
import { clipped } from '../studio/src/photo/boardCandidates.ts';
import { checkSurface } from '../studio/src/photo/boardSurface.ts';
import { findFrame } from '../studio/src/photo/autoFrame.ts';
import { pixels, rectangle, type Quad } from '../studio/src/photo/geometry.ts';

const width = 472,
  height = 304;
type Panel = {
  x: number;
  y: number;
  w: number;
  h: number;
  light?: boolean;
  style?: 'empty' | 'split' | 'grid';
};
const distant = { x: 163, y: 103, w: 94, h: 44 };
function fixture(panels: Panel[], page = false) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      // Chairs and the lower wall match the slate, but are not contiguous.
      let tone = page ? 245 : y > 207 ? 47 + (x % 43 < 4 ? 36 : 0) : 160 + 0.05 * y;
      for (const panel of panels) {
        const { x: left, y: top, w, h, style, light } = panel,
          u = x - left,
          v = y - top;
        if (u < 0 || u >= w || v < 0 || v >= h) continue;
        const row = Math.floor(v / 11),
          column = u - 5 - row * 2;
        const glyph =
          column > 0 &&
          column < w * 0.54 &&
          ((column % 9 === 2 && v % 11 >= 3 && v % 11 < 9) || (v % 11 === 5 && column % 9 < 7));
        const curve =
          u > w * 0.62 && u < w * 0.92 && Math.abs(v - h * (0.46 + 0.24 * Math.cos(u * 0.28))) < 0.91;
        const mark = style === 'empty' ? false : style === 'grid' ? u % 19 < 2 || v % 11 < 2 : glyph || curve;
        tone = 42 + (15 * u) / w + (7 * v) / h + (mark ? (light ? 105 : 52) : 0);
        if (style === 'split' && Math.abs(u - w * 0.49) < 3) tone = 206;
        if (light) tone = 255 - tone;
      }
      const p = (y * width + x) * 4;
      data[p] = data[p + 1] = data[p + 2] = tone + ((x * 13 + y * 7) % 3) - 1;
      data[p + 3] = 255;
    }
  return { width, height, data };
}
function expected(p: Panel) {
  return rectangle({ x: p.x / width, y: p.y / height }, { x: (p.x + p.w) / width, y: (p.y + p.h) / height });
}
function verify(q: Quad, p: Panel) {
  const target = pixels(expected(p), { width, height });
  for (const [i, a] of pixels(q, { width, height }).entries())
    assert.ok(Math.hypot(a.x - target[i].x, a.y - target[i].y) < 2);
}
test('远景板面四周有界，远处同色桌椅不应挡住它', () => {
  const im = fixture([distant]),
    old = im.data.slice();
  assert.equal(boardAssessment(im).result, 'unclear');
  assert.equal(findFrame(im), 'unclear');
  assert.deepEqual(slateHints(im), []);
  const result = detectBoard(im);
  assert.ok(Array.isArray(result));
  verify(result, distant);
  assert.deepEqual(im.data, old);
});
test('亮面深色笔画也可通过；贯穿的金属分栏不能当作字迹', () => {
  const p = { x: 82, y: 53, w: 292, h: 138, light: true };
  const im = fixture([p]),
    candidate = { points: expected(p), score: 1, area: (p.w * p.h) / width / height, ratio: p.w / p.h };
  const result = checkSurface(im, 'unclear', [candidate]);
  assert.ok(Array.isArray(result));
  verify(result, p);
  assert.ok(!Array.isArray(checkSurface(fixture([{ ...p, style: 'split' }]), candidate.points, [candidate])));
});
test('第二块板即使偏在画面边缘，也不能自动替用户做选择', () => {
  const rival = { ...distant, x: 352 };
  const im = fixture([distant, rival]);
  assert.ok(!Array.isArray(detectBoard(im)));
  assert.equal(checkSurface(im, 'several', []), 'several');
});
test('相邻白板只拍到一半，侧面深色笔迹也应触发放弃', () => {
  const partial = { ...distant, x: 328, y: 94, w: 189, h: 67, light: true };
  const im = fixture([distant, partial]);
  assert.ok(!Array.isArray(detectBoard(im)));
});
test('板面直接延伸到照片外时需保留原图', () => {
  const im = fixture([distant]);
  for (let y = distant.y; y < distant.y + distant.h; y++)
    for (let x = 0; x < distant.x; x++) {
      const p = (y * width + x) * 4;
      im.data[p] = im.data[p + 1] = im.data[p + 2] = 45;
    }
  const p = distant,
    c = { points: expected(p), score: 1, area: (p.w * p.h) / width / height, ratio: p.w / p.h };
  assert.ok(!Array.isArray(checkSurface(im, 'unclear', [c])));
  assert.ok(!Array.isArray(detectBoard(im)));
});
test('两条侧边越过顶部时，仅靠强对比不能裁去标题区', () => {
  const p = distant,
    im = fixture([p]);
  // A heading bar, open above. A single crop at its lower edge would
  // have four sharp sides and writing in the centre.
  for (let y = 0; y < p.y; y++)
    for (let x = p.x; x < p.x + p.w; x++) {
      const k = (y * width + x) * 4;
      im.data[k] = im.data[k + 1] = im.data[k + 2] = 119;
    }
  const c = { points: expected(p), score: 1, area: (p.w * p.h) / width / height, ratio: p.w / p.h };
  assert.ok(clipped(im, pixels(c.points, im)));
  assert.ok(!Array.isArray(checkSurface(im, 'unclear', [c])));
});
test('完整的标题条不是窄边框，若采用则不能只取正文', () => {
  const p = { x: 132, y: 94, w: 194, h: 90 },
    top = p.y - 24,
    im = fixture([p]);
  for (let y = top; y < p.y; y++)
    for (let x = p.x; x < p.x + p.w; x++) {
      const k = (y * width + x) * 4;
      im.data[k] = im.data[k + 1] = im.data[k + 2] = 119;
    }
  const c = { points: expected(p), score: 1, area: (p.w * p.h) / width / height, ratio: p.w / p.h };
  assert.ok(clipped(im, pixels(c.points, im)));
  const q = checkSurface(im, 'unclear', [c]);
  assert.ok(!Array.isArray(q) || q[0].y * height < top + 2);
});
test('远景空面、窗格和纸上的小图宁可放弃', () => {
  for (const im of [
    fixture([{ ...distant, style: 'empty' }]),
    fixture([{ ...distant, style: 'grid' }]),
    fixture([distant], true),
  ])
    assert.ok(!Array.isArray(detectBoard(im)));
});
