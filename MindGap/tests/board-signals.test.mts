import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { detectBoard } from '../studio/src/photo/board.ts';
import { findFrame } from '../studio/src/photo/autoFrame.ts';

const width = 432,
  height = 288;
const light = 232,
  dark = 51;
const lesson = { x: 55, y: 58, w: 322, h: 177, skew: 17 };

// A separate renderer for the thin strokes in this regression. Draw the
// axes, parabola and two marked points directly in board coordinates.
function graph(u: number, v: number) {
  const a = u - 0.48,
    b = v - 0.47;
  if (u < 0.13 || u > 0.84 || v < 0.24 || v > 0.81) return false;
  if (Math.abs(a) < 0.004 || Math.abs(b) < 0.006) return true;
  if (Math.abs(b - 0.25 + 4.2 * a * a) < 0.008) return true;
  return Math.abs(b) < 0.034 && Math.abs(Math.abs(a) - 0.244) < 0.017;
}
function photo(background = 126) {
  const data = new Uint8ClampedArray(4 * width * height).fill(background);
  for (let p = 3; p < data.length; p += 4) data[p] = 255;
  function paint({ x, y, w, h, skew }: typeof lesson, tone: (u: number, v: number) => number) {
    for (let i = 0; i < height; i++)
      for (let j = 0; j < width; j++) {
        const v = (i + 0.5 - y) / h,
          u = (j + 0.5 - x - v * skew) / w;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        const k = 4 * (i * width + j);
        const noise = ((i * 113 + j * 29 + i * j) % 9) - 4;
        const value = tone(u, v) + noise + Math.round(15 * v);
        data[k] = data[k + 1] = data[k + 2] = value;
        data[k + 3] = 255;
      }
  }
  return { data, width, height, paint };
}
function expectLesson(p: ReturnType<typeof photo>) {
  const q = detectBoard(p);
  assert.ok(Array.isArray(q), String(q));
  const { x, y, w, h, skew } = lesson;
  const corners = [
    [x, y],
    [x + w, y],
    [x + w + skew, y + h],
    [x + skew, y + h],
  ];
  q.forEach((pt, i) =>
    assert.ok(Math.hypot(pt.x * width - corners[i][0], pt.y * height - corners[i][1]) < 2),
  );
}
test('深浅板面上只有细线坐标图，也能保留完整四边', () => {
  for (const [base, pen] of [
    [light, dark],
    [dark, light],
  ]) {
    const p = photo();
    p.paint(lesson, (u, v) => (graph(u, v) ? pen : base));
    expectLesson(p);
  }
});
test('自动候选恢复通栏标题，不裁掉标题或仅取标题，手动入口保持原判定', () => {
  const p = photo();
  p.paint(lesson, (u, v) => (v < 0.18 ? dark : graph(u, v) ? dark : light));
  assert.equal(findFrame(p), 'unclear');
  expectLesson(p);
});
test('亮度不一的双板也应交给用户选择', () => {
  const p = photo(116);
  for (const x of [19, 231]) {
    const base = x < 100 ? 236 : 162;
    p.paint({ x, y: 76, w: 174, h: 111, skew: 0 }, (u, v) => (graph(u, v) ? dark : base));
  }
  assert.equal(detectBoard(p), 'several');
});
test('标题下方还有低对比度正文，不截取带文字的标题条', () => {
  const p = photo();
  p.paint({ x: 101, y: 25, w: 209, h: 231, skew: 0 }, (u, v) => {
    if (v < 0.36) return graph(u, v / 0.36) ? light : dark;
    return v > 0.5 && v < 0.65 && u > 0.14 && u < 0.67 ? dark : 140;
  });
  const q = detectBoard(p);
  assert.ok(!Array.isArray(q) || q[2].y > 0.8);
});
test('黑色衬边、窗格与空面不能仅凭边缘强度自动框选', () => {
  for (const kind of ['matte', 'window', 'blank']) {
    const p = photo(kind === 'matte' ? 0 : 126);
    p.paint({ ...lesson, skew: 0 }, (u, v) => {
      if (kind === 'matte') return graph(u, v) ? dark : light;
      if (kind === 'window' && (Math.abs(u - 0.47) < 0.027 || Math.abs(v - 0.63) < 0.035)) return dark;
      return light;
    });
    assert.ok(!Array.isArray(detectBoard(p)), kind);
  }
});
test('空数据与超规格缩略图直接放弃', () => {
  for (const size of [0, -1, 600, 3000, NaN]) {
    assert.equal(detectBoard({ width: size, height: size, data: new Uint8ClampedArray() }), 'unclear');
  }
});
test('照明不均且有噪声的空白板不移动选框', () => {
  const p = photo();
  let state = 12;
  p.paint(lesson, (u, v) => {
    state = (1664525 * state + 1013904223) >>> 0;
    return 164 + 37 * u - 28 * v + (state / 2 ** 32 - 0.5) * 32;
  });
  assert.equal(detectBoard(p), 'unclear');
});
