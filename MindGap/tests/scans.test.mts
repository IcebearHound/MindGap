import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeScans, needsScan, scanPdf, scanPptx, SCAN_BATCH_SIZE } from '../studio/src/scans/index.ts';
import type { Slide } from '../studio/src/core/model.ts';

// No DOM/PDF decoder is needed for preflight and non-overwrite contracts.
// The real image-only PDF acceptance procedure is in docs/SCANS.md.
const file = new File(['%PDF-1.7\n'], 'lecture.pdf', { type: 'application/pdf' });
const slides: Slide[] = [
  { title: '讲义 · 第 1 页', source: '讲义 · 第 1 页', text: '' },
  { title: '手动标题', text: '' },
  { title: '已有笔记', text: '原内容' },
  { title: '图示', text: '   ' },
];

test('merge at confirmation time: preserve manual edits, provenance and skipped pages', () => {
  const rows = [
    { page: 0, text: '  第一节\n二分查找  ' },
    { page: 1, text: '第二节\n闭区间更新' },
    { page: 2, text: '不要覆盖' },
    { page: 3, text: '低质量文字', warning: '无法识别' },
    { page: 8, text: '越界结果' },
  ];
  const next = mergeScans(slides, rows);
  assert.equal(next.length, slides.length);
  assert.deepEqual(next[0], { title: '第一节', source: '讲义 · 第 1 页', text: '第一节\n二分查找' });
  assert.deepEqual(next[1], { title: '手动标题', text: '第二节\n闭区间更新' });
  assert.equal(next[2], slides[2]);
  assert.equal(next[3], slides[3]);
  assert.equal(slides[0].text, '');
  assert.deepEqual(mergeScans(next, rows), next);
  const latest = [{ ...slides[0], text: '识别期间补充的文字' }];
  assert.equal(mergeScans(latest, rows)[0], latest[0]);
});
test('no-op and skipped pages avoid loading PDF.js and preserve first-request ordering', async () => {
  assert.deepEqual(await scanPdf(file, []), []);
  const states: number[] = [];
  const result = await scanPdf(file, [2, 0, 2], {
    slides: [{ text: '用户手录' }, { text: '' }, { text: '已有文本层' }],
    onProgress: (p) => states.push(p),
  });
  assert.deepEqual(
    result.map((r) => r.page),
    [2, 0],
  );
  assert.ok(result.every((r) => !r.text && r.warning?.includes('保留')));
  assert.equal(states[0], 0);
  assert.equal(states.at(-1), 1);
  assert.ok(states.every((p, i) => p >= 0 && p <= 1 && (!i || p >= states[i - 1])));
});
test('invalid input and oversized batches stop before allocating any page', async () => {
  await assert.rejects(scanPdf(new File([], 'empty.pdf'), [0]), /非空/);
  await assert.rejects(scanPdf(new File(['not a PDF'], 'broken.pdf'), [0]), /文件格式/);
  await assert.rejects(
    scanPdf(
      file,
      Array.from({ length: SCAN_BATCH_SIZE + 1 }, (_, i) => i),
    ),
    /分批/,
  );
  for (const page of [-1, 0.1, 5000, NaN, Infinity]) await assert.rejects(scanPdf(file, [page]), /页码/);
});
test('cancellation is an AbortError, never a successful partial merge', async () => {
  const stop = new AbortController();
  await assert.rejects(
    scanPdf(file, [0, 1], {
      signal: stop.signal,
      slides: [{ text: '已处理' }],
      onProgress: (p) => {
        if (p === 0.5) stop.abort();
      },
    }),
    { name: 'AbortError' },
  );
  await assert.rejects(scanPdf(file, [0], { signal: stop.signal }), { name: 'AbortError' });
});

test('PPTX: add only the reviewed body ahead of notes; do not replace other text or keep a preview', () => {
  const notes = '演讲者备注：\n课前准备\n不可误入识别草稿';
  assert.equal(needsScan(notes, true), true);
  assert.equal(needsScan(notes, false), false);
  assert.equal(needsScan('已有正文\n' + notes, true), false);
  const input = [{ ...slides[1], text: notes }];
  const row = { page: 0, text: '  样本均值  ', hasNotes: true, preview: new Blob(['local only']) };
  const next = mergeScans(input, [row]);
  assert.deepEqual(next, [{ title: '手动标题', text: '样本均值\n' + notes }]);
  assert.equal(mergeScans(next, [row])[0], next[0]);
  assert.equal(mergeScans(input, [{ ...row, hasNotes: false }])[0], input[0]);
  assert.equal(mergeScans(input, [{ ...row, text: '  ' }])[0], input[0]);
  assert.throws(() => mergeScans(input, [{ ...row, text: '字'.repeat(500000) }]), /P1/);
});

test('PPTX: validate selection and cancel before opening the archive', async () => {
  const deck = new File(['PK'], '课件.pptx');
  assert.deepEqual(await scanPptx(deck, []), []);
  await assert.rejects(scanPptx(new File([], '空.pptx'), [0]), /非空/);
  await assert.rejects(scanPptx(deck, [-1]), /页码/);
  await assert.rejects(
    scanPptx(
      deck,
      Array.from({ length: 13 }, (_, i) => i),
    ),
    /分批/,
  );
  const controller = new AbortController();
  await assert.rejects(
    scanPptx(deck, [0], { signal: controller.signal, onProgress: () => controller.abort() }),
    { name: 'AbortError' },
  );
});
