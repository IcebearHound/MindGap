import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  destination,
  drag,
  frame,
  map,
  oriented,
  original,
  pixels,
  project,
  rectangle,
  rotate,
  valid,
  type Point,
  type Quad,
  type Size,
} from '../studio/src/photo/geometry.ts';
import { contrast, rectify, region } from '../studio/src/photo/sample.ts';
import { dimensions, checkSize } from '../studio/src/photo/limits.ts';

const close = (a: number, b: number, tol = 1e-8) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b);
const size = { width: 1600, height: 1000 };
function camera(u: number, v: number, yaw: number, pitch: number): Point {
  // Independent pinhole projection of a physical 1.6 m x 0.9 m board.
  const a = 1.6 * (u - 0.5),
    b = 0.9 * (v - 0.5);
  const x = 0.04 + Math.cos(yaw) * a + Math.sin(yaw) * Math.sin(pitch) * b;
  const y = -0.04 + Math.cos(pitch) * b;
  const z = 2.6 - Math.sin(yaw) * a + Math.cos(yaw) * Math.sin(pitch) * b;
  return { x: 0.5 + (1200 * x) / z / size.width, y: 0.5 + (1200 * y) / z / size.height };
}
test('三维矩形在不同视角的投影：屏幕四角、网格和自动宽高比', () => {
  for (const yaw of [-0.58, -0.3, 0.29, 0.62])
    for (const pitch of [-0.32, 0.24]) {
      const q = frame(0).map((p) => camera(p.x, p.y, yaw, pitch)) as Quad;
      assert.ok(valid(q, size));
      const m = project(q);
      for (let i = 0; i <= 10; i++)
        for (let j = 0; j <= 6; j++) {
          const a = map(m, i / 10, j / 6),
            b = camera(i / 10, j / 6, yaw, pitch);
          close(a.x, b.x);
          close(a.y, b.y);
        }
      const out = destination(q, size, 'auto');
      close(out.width / out.height, 16 / 9, 0.008);
      const turned = destination(rotate(q), oriented(size, 1), 'auto');
      assert.equal(out.width, turned.height);
      assert.equal(out.height, turned.width);
    }
});
test('选框拒绝折叠、交叉和出界；整体移动不变形；四次旋转回到原图', () => {
  const q = frame(0.1),
    tight = rectangle({ x: 0.1, y: 0.2 }, { x: 0.101, y: 0.9 });
  assert.equal(valid(tight, size), false);
  assert.equal(valid([q[2], q[1], q[0], q[3]], size), false);
  assert.equal(valid([{ x: 0, y: -1 }, q[1], q[2], q[3]], size), false);
  assert.equal(valid([{ x: NaN, y: 0 }, q[1], q[2], q[3]], size), false);
  assert.throws(() => destination(tight, size, 'screen'));
  for (let corner = 0; corner < 4; corner++) {
    for (const [dx, dy] of [
      [1, 1],
      [-1, -1],
      [0, 5],
      [0.65, -0.75],
      [-0.9, 0.9],
    ]) {
      assert.ok(valid(drag(q, corner, dx, dy, size), size));
    }
  }
  const shifted = drag(q, -1, 5, -1, size);
  close(shifted[0].y, 0);
  close(shifted[2].x, 1);
  close(shifted[1].x - shifted[0].x, 0.8);
  let p: Quad = [
    { x: 0.1, y: 0.22 },
    { x: 0.8, y: 0.1 },
    { x: 0.93, y: 0.7 },
    { x: 0.13, y: 0.8 },
  ];
  const before = structuredClone(p);
  for (let i = 0; i < 4; i++) p = rotate(p);
  p.forEach((point, i) => {
    close(point.x, before[i].x);
    close(point.y, before[i].y);
  });
});
function raster(width: number, height: number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i + 1) % 4 === 0 ? 255 : (i * 47) % 251;
  return { width, height, data };
}
test('按像素中心重采样：全图无偏移，旋转不镜像，裁剪不串入外框', () => {
  const src = raster(57, 38);
  const out = raster(57, 38);
  out.data.fill(0);
  rectify(src, pixels(frame(0), src), out);
  assert.deepEqual(out.data, src.data);
  const turn = raster(38, 57);
  rectify(src, pixels(original(frame(0), 1), src), turn);
  for (let row = 0; row < turn.height; row++)
    for (let col = 0; col < turn.width; col++) {
      const s = ((src.height - col - 1) * src.width + row) * 4,
        t = (row * turn.width + col) * 4;
      assert.deepEqual(turn.data.slice(t, t + 4), src.data.slice(s, s + 4));
    }
  const crop = raster(20, 22);
  rectify(src, rectangle({ x: 5, y: 3 }, { x: 25, y: 25 }), crop);
  for (let y = 0; y < 22; y++) {
    const start = 4 * ((y + 3) * src.width + 5);
    assert.deepEqual(crop.data.slice(y * 80, y * 80 + 80), src.data.slice(start, start + 80));
  }
});
test('原图局部保真与大图预算：手机小框使用相机像素，整图受限，预设比例可控', () => {
  const big = { width: 6000, height: 4000 };
  const q = rectangle({ x: 0.2, y: 0.4 }, { x: 0.3, y: 0.5 });
  assert.deepEqual(destination(q, big, 'auto'), { width: 600, height: 400 });
  const r = region(q, big);
  assert.deepEqual(r.work, { width: 602, height: 402 });
  const whole = region(frame(0), big);
  assert.ok(whole.work.width * whole.work.height <= 4800000);
  for (const mode of ['auto', 'slide', 'screen', 'paper'] as const) {
    const d = destination(frame(0), big, mode);
    assert.ok(Math.max(d.width, d.height) <= 3000 && d.width * d.height <= 3200000);
    close(d.width / d.height, { auto: 1.5, slide: 4 / 3, screen: 16 / 9, paper: Math.SQRT1_2 }[mode], 0.002);
  }
});
test('增强保留透明度并提高浅色字与深色底的局部反差', () => {
  const out = raster(80, 64);
  for (let i = 0; i < 80 * 64; i++) {
    const x = i % 80,
      v = x === 40 ? 135 : 75;
    out.data.fill(v, i * 4, i * 4 + 3);
  }
  contrast(out);
  const pos = (32 * 80 + 40) * 4;
  assert.ok(out.data[pos] - out.data[pos - 4] > 80);
  assert.equal(out.data[pos + 3], 255);
});
test('解码前检查伪造大画布、损坏 JPEG 与常见图片头', () => {
  const png = new ArrayBuffer(24),
    view = new DataView(png);
  view.setUint32(0, 0x89504e47);
  view.setUint32(12, 0x49484452);
  view.setUint32(16, 6000);
  view.setUint32(20, 4000);
  assert.doesNotThrow(() => checkSize(dimensions(png)));
  view.setUint32(20, 9000);
  assert.throws(() => checkSize(dimensions(png)), /分辨率/);
  const jpeg = new Uint8Array([
    255, 216, 255, 225, 0, 4, 0, 0, 255, 192, 0, 17, 8, 1, 144, 3, 32, 0, 0, 0, 0, 0, 0, 0,
  ]);
  assert.deepEqual(dimensions(jpeg.buffer), { width: 800, height: 400 });
  jpeg[5] = 0;
  assert.throws(() => dimensions(jpeg.buffer), /尺寸/);
  assert.throws(() => dimensions(new ArrayBuffer(10)), /尺寸/);
});
