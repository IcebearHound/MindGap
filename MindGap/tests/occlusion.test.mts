import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  between,
  blocked,
  freeSpot,
  move,
  nudge,
  overlaps,
  point,
  resize,
  valid,
  visible,
  type Mask,
  type Rect,
  type Corner,
} from '../studio/src/occlusion/geometry.ts';

function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
}
const mask: Mask = { x: 0.25, y: 0.35, w: 0.2, h: 0.1, id: 'one', prompt: '填回公式' };
const original = structuredClone(mask);

test('坐标只依赖原页矩形；手机、横屏、平移、放大和逆向框选得到同一区域', () => {
  for (const paper of [
    { left: 22, top: 56, width: 346, height: 864 },
    { left: 145, top: 88, width: 1100, height: 620 },
    { left: -468, top: -1220, width: 2042, height: 3650 },
  ]) {
    const local = (x: number, y: number) =>
      point(paper, { x: paper.left + paper.width * x, y: paper.top + paper.height * y });
    const box = between(local(0.45, 0.45), local(0.25, 0.35));
    for (const k of ['x', 'y', 'w', 'h'] as const) near(box[k], mask[k]);
    assert.deepEqual(between(local(2, 1.4), local(-0.3, -1)), { x: 0, y: 0, w: 1, h: 1 });
  }
});

test('四角缩放以对角为锚，允许越过锚点，始终限制在原页内', () => {
  for (const corner of ['nw', 'ne', 'sw', 'se'] as Corner[]) {
    const x = corner.includes('w') ? mask.x + mask.w : mask.x;
    const y = corner.includes('n') ? mask.y + mask.h : mask.y;
    for (const p of [
      { x: -5, y: 0.15 },
      { x: 2, y: 1.2 },
      { x: 0.31, y: 0.42 },
    ]) {
      const box = resize(mask, corner, p);
      assert.ok(valid([{ ...mask, ...box }]));
      near(Math.min(Math.abs(x - box.x), Math.abs(x - box.x - box.w)), 0);
      near(Math.min(Math.abs(y - box.y), Math.abs(y - box.y - box.h)), 0);
    }
  }
  assert.deepEqual(mask, original);
});

test('移动保留尺寸，键盘微调移动或调整大小，不能越界或造成负尺寸', () => {
  const view = { left: 0, top: 0, width: 800, height: 520 };
  const moved = move(mask, -2, 3);
  near(moved.x, 0);
  near(moved.y, 0.9);
  near(moved.w, mask.w);
  near(moved.h, mask.h);
  let box: Rect = mask;
  for (let i = 0; i < 400; i++) {
    box = nudge(box, 'ArrowLeft', true, view)!;
    box = nudge(box, 'ArrowUp', false, view)!;
  }
  near(box.w, 6 / 800);
  near(box.y, 0);
  assert.equal(nudge(mask, 'a', false, view), undefined);
});

test('只能在可见范围创建；不覆盖已有区域，允许贴边，满屏时停止添加', () => {
  const view = visible(
    { left: -90, top: -304, width: 400, height: 800 },
    { left: 10, top: 16, width: 200, height: 160 },
  );
  near(view.x, 0.25);
  near(view.y, 0.4);
  near(view.w, 0.5);
  near(view.h, 0.2);
  const first = freeSpot([], view)!;
  const next = freeSpot([{ ...mask, ...first }], view)!;
  assert.ok(
    next.x >= view.x &&
      next.y >= view.y &&
      next.x + next.w <= view.x + view.w &&
      next.y + next.h <= view.y + view.h,
  );
  assert.ok(!overlaps(first, next));
  assert.equal(freeSpot([{ ...mask, ...view }], view), undefined);
  assert.ok(!blocked([mask], { ...mask, x: mask.x + mask.w }));
  assert.ok(blocked([mask], { ...mask, w: 0.01 }));
  assert.ok(!blocked([mask], mask, mask.id));
});

test('过期或损坏的区域不参与编辑：重复标识、越界、非有限值、过长提示', () => {
  assert.ok(valid([mask]));
  assert.ok(!valid([mask, mask]));
  for (const patch of [
    { x: -0.1 },
    { x: 0.96 },
    { w: 0 },
    { y: NaN },
    { h: Infinity },
    { id: '' },
    { prompt: '长'.repeat(161) },
  ]) {
    assert.ok(!valid([{ ...mask, ...patch }]));
  }
});
