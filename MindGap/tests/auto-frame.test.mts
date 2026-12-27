import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFrame } from '../studio/src/photo/autoFrame.ts';
import { oriented, valid } from '../studio/src/photo/geometry.ts';

type RGB = [number, number, number];
type Shape = [number, number][];
const rect = (x: number, y: number, w: number, h: number): Shape => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

// Draw test photos by scan-line filling, independently of the detector
// and of the project's perspective sampler. No camera or external images.
function scene(wall: RGB, width = 480, height = 300) {
  const data = new Uint8ClampedArray(width * height * 4);
  function fill(shape: Shape, color: RGB) {
    for (let y = 0; y < height; y++) {
      const xs = [];
      for (const [i, [x1, y1]] of shape.entries()) {
        const [x2, y2] = shape[(i + 1) % shape.length];
        if (y1 > y + 0.5 !== y2 > y + 0.5) xs.push(x1 + ((y + 0.5 - y1) * (x2 - x1)) / (y2 - y1));
      }
      if (xs.length !== 2) continue;
      for (
        let x = Math.max(0, Math.round(Math.min(...xs)));
        x < Math.min(width, Math.round(Math.max(...xs)));
        x++
      ) {
        const i = (y * width + x) * 4;
        data.set(color, i);
        data[i + 3] = 255;
      }
    }
  }
  function writing(x: number, y: number, ink: RGB) {
    for (let row = 0; row < 6; row++)
      for (let col = 0; col < 20 - (row % 3) * 5; col++) fill(rect(x + 9 * col, y + 16 * row, 5, 7), ink);
  }
  function shade() {
    let seed = 517;
    for (let i = 0; i < data.length; i += 4) {
      seed = (1664525 * seed + 1013904223) >>> 0;
      const change = 25 * (i / data.length - 0.5) + 14 * (seed / 2 ** 32 - 0.5);
      for (let c = 0; c < 3; c++) data[i + c] += change;
    }
  }
  fill(rect(0, 0, width, height), wall);
  return { width, height, data, fill, writing, shade };
}
const light: RGB = [243, 244, 230];
const dark: RGB = [30, 65, 50];
const board: Shape = [
  [53, 62],
  [402, 23],
  [381, 274],
  [89, 224],
];

function check(photo: ReturnType<typeof scene>, shape: Shape, turn = 0) {
  let expected = shape.map(([x, y]) => ({ x: x / photo.width, y: y / photo.height }));
  for (let i = 0; i < turn; i++) {
    expected = expected.map(({ x, y }) => ({ x: 1 - y, y: x }));
    expected.unshift(expected.pop()!);
  }
  const actual = findFrame(photo, turn);
  assert.ok(Array.isArray(actual), String(actual));
  const view = oriented(photo, turn);
  assert.ok(valid(actual, view));
  actual.forEach((p, i) => {
    const error = Math.hypot((p.x - expected[i].x) * view.width, (p.y - expected[i].y) * view.height);
    assert.ok(error < 2, '角 ' + i + ' 误差 ' + error + ' 像素');
  });
}

test('侧拍亮投影、暗板书：光照渐变、噪声和字迹下贴合四角，忽略干扰直线', () => {
  for (const [wall, surface] of [
    [dark, light],
    [light, dark],
  ]) {
    const p = scene(wall);
    p.fill(rect(0, 10, 480, 5), [0, 0, 0]);
    p.fill(rect(431, 0, 7, 300), [255, 255, 255]);
    p.fill(board, surface);
    p.writing(130, 90, wall);
    p.fill(rect(118, 76, 232, 4), wall);
    p.shade();
    check(p, board);
  }
});
test('找框随当前方向转动，四次旋转恢复，图像数据保持原样', () => {
  const p = scene([85, 100, 118], 300, 480);
  const portrait: Shape = [
    [52, 19],
    [232, 39],
    [244, 395],
    [47, 450],
  ];
  p.fill(portrait, light);
  const before = p.data.slice();
  for (let turn = 0; turn <= 4; turn++) check(p, portrait, turn);
  assert.deepEqual(p.data, before);
});
test('小块远景板面旁有浅色告示时，采用边界更清楚的板面', () => {
  const p = scene([200, 198, 183]);
  const far: Shape = [
    [190, 116],
    [302, 104],
    [295, 186],
    [175, 176],
  ];
  p.fill(far, dark);
  p.fill(rect(339, 82, 100, 101), light);
  check(p, far);
});
test('不被更强的外框吸走，经过轻微柔化仍落在板面内沿', () => {
  const p = scene([185, 179, 164]);
  p.fill(rect(41, 38, 390, 215), [85, 70, 60]);
  const inset = rect(48, 45, 376, 201);
  p.fill(inset, dark);
  p.writing(99, 85, light);
  const base = p.data.slice();
  for (let i = 4; i < base.length - 4; i++) p.data[i] = (base[i - 4] + base[i] * 2 + base[i + 4]) / 4;
  p.shade();
  check(p, inset);
});
test('没有图像、太小、空白、噪点或纸上文字及分栏线不移框', () => {
  assert.equal(findFrame({ width: 0, height: 0, data: new Uint8ClampedArray() }), 'unclear');
  assert.equal(findFrame(scene(dark, 32, 32)), 'unclear');
  const p = scene(light);
  assert.equal(findFrame(p), 'unclear');
  p.fill(rect(20, 30, 435, 51), [0, 0, 0]);
  assert.equal(findFrame(p), 'unclear');
  p.fill(rect(28, 19, 425, 250), dark);
  p.fill(rect(31, 22, 419, 244), light);
  p.fill(rect(230, 19, 2, 250), dark);
  p.writing(40, 53, dark);
  p.writing(246, 151, dark);
  p.shade();
  assert.equal(findFrame(p), 'unclear');
  for (let i = 0; i < p.data.length; i++) p.data[i] = (i * 119) % 251;
  assert.equal(findFrame(p), 'unclear');
});
test('黑边、中途断开的边线、裁掉一角或对比太低时，保留原框', () => {
  const black = scene([0, 0, 0]);
  black.fill(rect(60, 40, 360, 220), light);
  black.writing(124, 78, dark);
  assert.equal(findFrame(black), 'unclear');
  const ring = scene(light);
  ring.fill(rect(21, 29, 430, 240), [0, 0, 0]);
  ring.fill(rect(78, 69, 316, 160), light);
  assert.equal(findFrame(ring), 'unclear');
  const p = scene(light);
  p.fill(board, [220, 220, 215]);
  assert.equal(findFrame(p), 'unclear');
  p.fill(rect(40, 33, 365, 219), dark);
  p.fill(rect(100, 0, 200, 70), light);
  assert.equal(findFrame(p), 'unclear');
  p.fill(
    [
      [57, 67],
      [452, -24],
      [359, 240],
      [54, 210],
    ],
    dark,
  );
  assert.equal(findFrame(p), 'unclear');
});
test('标题和正文有明显分界、两侧边仍延伸时，不把正文单独当作板面', () => {
  const p = scene([136, 142, 156]);
  p.fill(rect(58, 39, 359, 211), light);
  p.fill(rect(58, 39, 359, 48), [32, 55, 153]);
  p.writing(104, 131, dark);
  p.shade();
  assert.equal(findFrame(p), 'unclear');
});
test('两个可信板面相近时让人选择，不自动选其一或合并', () => {
  const p = scene([100, 106, 112]);
  p.fill(rect(25, 42, 203, 130), light);
  p.fill(
    [
      [255, 55],
      [434, 33],
      [451, 173],
      [255, 182],
    ],
    [208, 198, 228],
  );
  assert.equal(findFrame(p), 'several');
});
