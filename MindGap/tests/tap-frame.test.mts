import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { frame, rectangle, original, type Quad } from '../studio/src/photo/geometry.ts';
import { distinctFrames, inside, middle, turned } from '../studio/src/photo/tapFrame.ts';

const size = { width: 480, height: 300 };
const left = rectangle({ x: 0.047, y: 0.21 }, { x: 0.467, y: 0.67 });
const right = rectangle({ x: 0.53, y: 0.21 }, { x: 0.947, y: 0.67 });
test('Parallel boards are independent targets, not a crop of two boards together', () => {
  const before = structuredClone([left, right]);
  const hints = distinctFrames(size, [right, left, left, frame(0.08)]);
  assert.deepEqual(hints, [left, right]);
  assert.deepEqual([left, right], before);
  assert.deepEqual(distinctFrames(size, []), []);
  assert(!inside(left, { x: 0.5, y: 0.42 }));
  assert(inside(left, left[2]));
});
test('Reject clipped, tiny and overlapping hints; order by long axis and cap the UI at three', () => {
  const clipped: Quad = [{ x: -0.05, y: 0.2 }, ...left.slice(1)] as Quad;
  const small = rectangle({ x: 0.55, y: 0.65 }, { x: 0.58, y: 0.68 });
  const dup = rectangle({ x: 0.544, y: 0.21 }, { x: 0.949, y: 0.65 });
  const stacked = [0, 1, 2, 3].map((i) =>
    rectangle({ x: 0.15, y: i * 0.25 + 0.02 }, { x: 0.85, y: i * 0.25 + 0.24 }),
  );
  assert.deepEqual(distinctFrames(size, [clipped, small, dup, right]), [dup]);
  assert.deepEqual(
    distinctFrames(size, [stacked[2], stacked[0], stacked[1], stacked[3]]),
    stacked.slice(0, 3),
  );
});
test('The highlighted target survives all rotations in a skewed mobile capture', () => {
  const q: Quad = [
    { x: 0.14, y: 0.26 },
    { x: 0.48, y: 0.18 },
    { x: 0.4, y: 0.83 },
    { x: 0.11, y: 0.72 },
  ];
  for (let n = 0; n <= 4; n++) {
    const view = turned(q, n);
    assert(inside(view, middle(view)));
    assert(!inside(view, middle(turned(right, n))));
    const raw = original(view, n);
    for (const [i, p] of raw.entries()) {
      const expected = q[(i + 4 - n) % 4];
      assert(Math.hypot(p.x - expected.x, p.y - expected.y) < 1e-9);
    }
  }
});
