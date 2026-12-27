import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { boardAssessment } from '../studio/src/photo/board.ts';

// Independent pixel fixtures: equations on one half, a curve on the other.
const width = 448,
  height = 299;
const board = { left: 43, top: 51, width: 360, height: 194 };
function sample(
  style: 'chalk' | 'white' | 'faint' | 'normal',
  content: 'lesson' | 'blank' | 'split' | 'cut' = 'lesson',
) {
  const data = new Uint8ClampedArray(width * height * 4);
  const dark = style === 'chalk';
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = (x - board.left + (content === 'cut' ? 86 : 0)) / board.width,
        v = (y - board.top) / board.height;
      let value = style === 'faint' ? 182 : 126;
      if (u >= 0 && u < 1 && v >= 0 && v < 1) {
        value =
          style === 'faint'
            ? 206
            : style === 'normal'
              ? 219
              : (dark ? 22 : 162) + 69 * u + 9 * Math.sin(7 * v);
        if (content !== 'blank') {
          const cell = (u - 0.11) * 13,
            row = (v - 0.14) * 5;
          const h = cell - Math.floor(cell),
            k = row - Math.floor(row);
          const bars =
            cell >= 0 &&
            cell < 4.6 &&
            row >= 0 &&
            row < 3.5 &&
            ((h < 0.56 && Math.abs(k - 0.27) < 0.04) ||
              (Math.floor(cell) !== Math.floor(row) && h > 0.22 && h < 0.32 && k < 0.52));
          const wave = u > 0.52 && u < 0.9 && Math.abs(v - 0.5 - 0.19 * Math.sin(29 * u)) < 0.009;
          if (bars || wave) value = dark ? 216 : 31;
        }
        if (content === 'split' && Math.abs(u - 0.485) < 0.008) value = 48;
      }
      const p = 4 * (y * width + x);
      data[p] = data[p + 1] = data[p + 2] = value + ((x * 37 + y * 13) % 3) - 1;
      data[p + 3] = 255;
    }
  return { width, height, data };
}
test('明暗不均与弱边：在原判定放弃时，恢复板面四角', () => {
  const { left: x, top: y, width: w, height: h } = board;
  for (const style of ['chalk', 'white', 'faint'] as const) {
    const { first, result, route } = boardAssessment(sample(style));
    assert.equal(first, 'unclear', style);
    assert.equal(route, style === 'faint' ? 'faint' : 'lighting', style);
    assert.ok(Array.isArray(result), style);
    const corners = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
    result.forEach((p, i) =>
      assert.ok(Math.hypot(p.x * width - corners[i][0], p.y * height - corners[i][1]) < 2, style),
    );
  }
});
test('弱边重试不把空面、残缺板面、两块共框面板当作一块板', () => {
  for (const content of ['blank', 'split', 'cut'] as const)
    assert.ok(!Array.isArray(boardAssessment(sample('faint', content)).result), content);
});
test('首轮已有把握时保持原来的四角', () => {
  const { first, result } = boardAssessment(sample('normal'));
  assert.ok(Array.isArray(first));
  assert.equal(first, result);
});
