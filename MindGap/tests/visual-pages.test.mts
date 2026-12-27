import { test } from 'node:test';
import { projectionSearch } from '../studio/src/photo/partial.ts';
import assert from 'node:assert/strict';
import {
  describe,
  findPages,
  pageSearch,
  visualHeight as h,
  visualWidth as w,
} from '../studio/src/photo/visual.ts';

function random(seed: number) {
  let state = seed;
  return () => (state = (1664525 * state + 1013904223) >>> 0) / 4294967296;
}

// A miniature, unlabelled deck drawn directly into pixels. Charts share
// the entire banner, caption, prose, axes and legend, not just a palette.
type RGB = [number, number, number];
const navy: RGB = [26, 53, 91],
  gold: RGB = [241, 163, 43],
  teal: RGB = [26, 136, 146];
function canvas(background: RGB = [255, 255, 255]) {
  const data = new Uint8ClampedArray(w * h * 4);
  function box(x: number, y: number, width: number, height: number, color: RGB) {
    for (let j = y; j < y + height; j++)
      for (let i = x; i < x + width; i++) {
        const p = 4 * (j * w + i);
        data[p] = color[0];
        data[p + 1] = color[1];
        data[p + 2] = color[2];
        data[p + 3] = 255;
      }
  }
  box(0, 0, w, h, background);
  return { data, box };
}
function slide(seed: number) {
  const { box, data } = canvas();
  box(0, 0, w, 19, navy);
  box(0, 19, w, 2, gold);
  box(0, 111, w, 9, navy);
  for (let x = 9; x < 112; x += 8) box(x, 6, x % 3 === 0 ? 3 : 6, 7, [236, 240, 255]);
  box(145, 5, 10, 10, teal);
  if (seed < 0) return data;
  const rand = random(32);
  for (let y = 37; y < 92; y += 7)
    for (let x = 9; x < 31 + rand() * 21; x += 4)
      box(x, y, 1 + Math.floor(rand() * 3), 2 + Math.floor(rand() * 2), navy);
  box(56, 94, 96, 1, navy);
  box(56, 31, 1, 63, navy);
  for (let i = 0; i < 4; i++) box(68 + 20 * i, 100, 13, 2, i % 2 ? teal : gold);
  const height = random(seed);
  for (let x = 61; x < 150; x += 10) {
    const bar = 5 + Math.floor(height() * 55);
    box(x, 94 - bar, 7, bar, height() < 0.5 ? gold : teal);
  }
  return data;
}

function network(seed: number) {
  const { box, data } = canvas(navy);
  const rand = random(seed);
  const points = Array.from({ length: 10 }, (_, i) => ({
    x: 16 + Math.floor(i / 2) * 28 + Math.floor(rand() * 19),
    y: 23 + (i % 2) * 42 + Math.floor(rand() * 27),
  }));
  for (let i = 0; i < 9; i++) {
    const a = points[i],
      b = points[i + 1];
    const n = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    for (let j = 0; j < n; j++)
      box(Math.round(a.x + ((b.x - a.x) * j) / n), Math.round(a.y + ((b.y - a.y) * j) / n), 1, 1, teal);
  }
  for (const { x, y } of points) box(x - 4, y - 4, 9, 9, gold);
  return data;
}

function article(seed: number) {
  const { box, data } = canvas();
  const r = random(seed);
  for (let i = 0; i < 9; i++) box(8 + i * 7, 10, 5, 6, teal);
  for (let y = 27; y < 104; y += 8) {
    const l = 48 + Math.floor(r() * 96);
    for (let x = 12; x < l; x += 3) box(x, y, 1 + Math.floor(r() * 2), 1 + Math.floor(r() * 3), navy);
  }
  return data;
}

// Forward model after imperfect corner selection: residual framing error,
// soft focus, colour cast, uneven lighting, block quantisation and noise.
function shot(data: Uint8ClampedArray, dx = 3.2, dy = -2.6, sx = 1.035, sy = 0.96) {
  const out = canvas().data;
  const rand = random(781);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = Math.round((x - w / 2) * sx + w / 2 + dx + (y - h / 2) * 0.014);
      const v = Math.round((y - h / 2) * sy + h / 2 + dy);
      const light = 0.5 + (0.12 * x) / w - (0.14 * y) / h;
      const block = ((Math.floor(x / 8) + Math.floor(y / 8)) % 3) * 1.4;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let j = v - 1; j <= v + 1; j++)
          for (let i = u - 1; i <= u + 1; i++)
            if (i >= 0 && i < w && j >= 0 && j < h) sum += data[(j * w + i) * 4 + c];
        const exposure = (sum / 9) * light * (0.84 + c * 0.12) + (22 - c * 6) + block;
        out[4 * (y * w + x) + c] = Math.round(exposure / 5) * 5 + rand() * 8 - 4;
      }
    }
  return out;
}
const page = (page: number, data: Uint8ClampedArray) => ({ page, visual: describe(data) });
const none = { status: 'none', pages: [] };

test('图示不同、标题和正文相同：偏暗偏色、缩放错位和失焦后仍能找到原页', () => {
  const pages = [0, 64, 2, 9, 12, 29].map((n) => page(n, slide(n)));
  for (const n of [0, 64, 9, 29]) {
    const q = describe(shot(slide(n)));
    assert.deepEqual(findPages(q, pages), { status: 'single', pages: [n] });
  }
});
test('重复页、相邻展开步骤不能强判为唯一页；候选按画面相似度排列', () => {
  const a = slide(8),
    b = a.slice();
  for (let y = 44; y < 48; y++) for (let x = 109; x < 124; x++) b.set(navy, (y * w + x) * 4);
  const query = describe(a);
  assert.deepEqual(findPages(query, [page(2, b), page(9, a), page(31, a), page(55, slide(18))]), {
    status: 'several',
    pages: [9, 31, 2],
  });
  assert.deepEqual(
    findPages(
      query,
      [0, 1, 2, 3].map((n) => page(n, a)),
    ),
    none,
  );
  assert.deepEqual(findPages(query, [page(3, a), page(3, a)]), { status: 'single', pages: [3] });
});
test('自动填页比候选列表保守：重复的整页或只有局部证据时不能代选', () => {
  const query = describe(slide(8));
  const picked = pageSearch(query);
  picked.add(0, query);
  assert.equal(picked.distinctPage(), 0);
  picked.add(6, query);
  assert.equal(picked.distinctPage(), undefined);
  const part = pageSearch(query);
  part.add(4, describe(slide(5)), { score: 0.99, region: { left: 0, top: 0, right: 0.62, bottom: 1 } });
  assert.equal(part.result().status, 'single');
  assert.equal(part.distinctPage(), undefined);
});

test('暗底细线连图和白底微小字行，倾斜和裁边后仍可区分；流式比对不依赖之前的缩略图', () => {
  for (const draw of [network, article]) {
    const q = describe(shot(draw(4), 6, -4, 1, 1));
    const deck = [1, 3, 4, 9, 10].map((n) => page(n, draw(n)));
    const expected = findPages(q, deck);
    assert.deepEqual(expected, { status: 'single', pages: [4] });
    const search = pageSearch(q);
    assert.deepEqual(search.result(), none);
    for (const { page, visual } of deck.reverse()) {
      search.add(page, visual);
      visual.detail.fill(0);
      visual.shape.fill(0);
    }
    const first = search.result();
    search.add(0, describe(draw(4)));
    assert.deepEqual(first, expected);
    assert.deepEqual(search.result(), { status: 'several', pages: [0, 4] });
  }
});
test('颜色也是图示证据：方块位置和亮度相同，示意色互换', () => {
  const matrix = (swap: number) => {
    const { data, box } = canvas([175, 175, 175]);
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 5; x++)
        box(19 + x * 26, 32 + y * 22, 17, 16, (x + y + swap) % 2 ? [238, 39, 39] : [39, 39, 238]);
    return data;
  };
  const q = describe(shot(matrix(1)));
  assert.deepEqual(findPages(q, [page(12, matrix(0)), page(18, matrix(1))]), {
    status: 'single',
    pages: [18],
  });
});
test('不靠页眉页脚猜页：正文空白、无关画面、库内没有的同模板图表', () => {
  const deck = [2, 7, 14, 25, 38, 42].map((n) => page(n, slide(n)));
  const other = canvas();
  for (let i = 0; i < 13; i++) other.box(24 + 8 * i, 8 + 5 * i, 28, 28, i % 2 ? teal : navy);
  for (const data of [slide(-1), other.data, canvas().data, slide(33)])
    assert.deepEqual(findPages(describe(shot(data)), deck), none);
  assert.deepEqual(findPages(describe(shot(slide(-1))), [page(0, slide(-1))]), none);
});
function crop(data: Uint8ClampedArray, x: number, y: number, width: number, height: number) {
  const pixels = new Uint8ClampedArray(data.length);
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const src =
        (Math.floor(y + ((r + 0.5) * height) / h) * w + Math.floor(x + ((c + 0.5) * width) / w)) * 4;
      pixels.set(data.subarray(src, src + 4), (r * w + c) * 4);
    }
  return { pixels, aspect: width / height };
}
test('画面只有投影的半边：核对真正匹配的区域，不靠标题、不把局部当成整页', () => {
  const deck = [2, 7, 11, 14, 25, 38, 42].map((n) => page(n, network(n)));
  for (const [x, y, width, height] of [
    [0, 0, w, h / 2],
    [0, 48, w, 56],
    [56, 0, 72, h],
    [0, 0, w / 2, h],
    [20, 6, 92, 108],
    [0, 10, 144, 68],
  ] as const) {
    const q = projectionSearch(crop(network(11), x, y, width, height));
    for (const { page, visual } of deck) q.add(page, visual, w / h);
    const { pages, regions } = q.result();
    assert.deepEqual(pages, [11], [x, y, width, height].join(','));
    const region = regions?.[11];
    assert.ok(region);
    assert.ok(Math.abs(region.left - x / w) < 0.02 && Math.abs(region.top - y / h) < 0.02);
    assert.ok(Math.abs(region.right - region.left - width / w) < 0.02);
    assert.ok(Math.abs(region.bottom - region.top - height / h) < 0.02);
  }
});
test('四个相同局部、没有目标、只有标题和过窄一条都应放弃', () => {
  const picture = network(11);
  const q = projectionSearch(crop(picture, 40, 0, 80, h));
  for (const v of [7, 14, 33, 45]) q.add(v, describe(network(v)), w / h);
  assert.deepEqual(q.result(), none);
  for (let i = 0; i < 4; i++) q.add(i, describe(picture), w / h);
  assert.deepEqual(q.result(), none);
  const banner = projectionSearch(crop(slide(-1), 0, 0, w, 60));
  banner.add(1, describe(slide(-1)), w / h);
  assert.deepEqual(banner.result(), none);
  const thin = projectionSearch(crop(picture, 0, 0, w, 12));
  thin.add(0, describe(picture), w / h);
  assert.deepEqual(thin.result(), none);
});
test('空库、无效页、像素长度不符、缺少对比度', () => {
  assert.throws(() => describe(new Uint8ClampedArray(w * h)), RangeError);
  const a = slide(5);
  const q = describe(a);
  assert.deepEqual(findPages(q, []), none);
  assert.deepEqual(findPages(q, [page(-1, a), page(NaN, a), page(2.5, a), page(3, canvas().data)]), none);
  const blank = describe(canvas([92, 93, 94]).data);
  assert.deepEqual(findPages(blank, [{ page: 0, visual: blank }]), none);
});
test('80 页的描述符占用和检索；保留稀疏的零基原页号', (t) => {
  const pages = Array.from({ length: 80 }, (_, i) => page(3 * i, slide(i)));
  const bytes = Object.values(pages[0].visual).reduce(
    (sum, a) => sum + (ArrayBuffer.isView(a) ? a.byteLength : 0),
    0,
  );
  assert.ok(bytes > 0 && bytes < 100 * 1024);
  const q = describe(shot(slide(47), -4, 3, 0.95, 1.04));
  const start = performance.now();
  const result = findPages(q, pages);
  t.diagnostic(`80 pages: ${(performance.now() - start).toFixed(1)} ms, ${bytes} B/page`);
  assert.deepEqual(result, { status: 'single', pages: [141] });
});
