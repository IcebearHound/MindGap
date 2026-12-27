import assert from 'node:assert/strict';
import test from 'node:test';
import { align } from '../studio/src/alignment/index.ts';
import { spokenEnglish } from '../studio/src/alignment/english.ts';
import { indexPages } from '../studio/src/alignment/evidence.ts';
import type { Cue } from '../studio/src/core/model.ts';

const slides = [
  { title: 'Before you start', text: 'Pencil, eraser. Mark a vanishing point.' },
  {
    title: 'What we can do',
    text: 'Horizon line, eye position, alley edges, parallel walls, railway sleepers.',
  },
  { title: 'Sketch a spiral', text: 'Find a shell, draw its shape.' },
];
const timed = (lines: string[], seconds = 8): Cue[] =>
  lines.map((text, i) => ({ text, start: i * seconds, end: (i + 1) * seconds }));
const lines = [
  'Start in pencil with an eraser beside you.',
  'What do we do if we think it is not going to work?',
  'We can use what we have.',
  'Try joining the horizon line.',
  'Are you holding it up?',
  'Please try without looking down.',
  'Come a bit closer. We need some light.',
  'The horizon line and eye position are both important to the edges of parallel walls.',
  'Sketch a spiral. Now we can follow the shape of the shell.',
];

test('常用英语虚词不抢页；转写原件、照片索引和代码课互不影响', () => {
  const cues = timed(lines);
  const original = structuredClone(cues);
  assert.equal(spokenEnglish(cues), true);
  const index = indexPages(slides, true);
  assert.deepEqual(index.search('What we can do'), []);
  assert.equal(index.search('important')[0], undefined);
  assert.equal(index.quote(1, 'Can we find the horizon?'), '「horizon」');
  assert.equal(indexPages(slides).search('What we can do')[0].page, 1);
  const grammarOnly = timed([
    'Before you start with the pencil.',
    lines[1],
    lines[2],
    'All that we can do with it.',
    lines[8],
  ]);
  assert.equal(align(slides, grammarOnly)[1].method, 'estimate');
  assert.deepEqual(cues, original);
});

test('连续长字幕允许回找两处独立内容词，不把共现当作精确的换页时间', () => {
  const cues = timed(lines);
  const row = align(slides, cues)[1];
  assert.equal(row.start, cues[3].start);
  assert.equal(row.evidenceAt, cues[7].start);
  assert.ok(row.confidence < 0.55);
  assert.match(row.reason, /horizon|line/i);
  assert.equal(align(slides, cues, { anchors: { 1: 44 } })[1].start, 44);
  const unconnected = timed(lines, 15);
  assert.equal(align(slides, unconnected)[1].start, unconnected[7].start);
  const competitor = timed(lines.map((s, i) => (i === 5 ? 'Mark a vanishing point in pencil.' : s)));
  assert.equal(align(slides, competitor)[1].start, competitor[7].start);
  const single = timed(lines.map((s, i) => (i === 3 ? 'I will show you a railway.' : s)));
  assert.equal(align(slides, single)[1].start, single[7].start);
});

test('中文夹英文、短标识符或关键字列表不启用英语过滤', () => {
  const mixed = timed([
    '先看 SELECT，再看 COUNT。',
    '用 WHERE 把不合条件的那几行先过滤掉。',
    'LEFT JOIN 会保留谁？',
    '现在说 ORDER BY。',
  ]);
  assert.equal(spokenEnglish(mixed), false);
  const code = timed(['LEFT JOIN ON ORDER BY', 'SELECT COUNT FROM WHERE', 'CASE WHEN THEN ELSE END']);
  assert.equal(spokenEnglish(code), false);
  const sql = [
    { title: 'COUNT', text: '' },
    { title: 'WHERE', text: '' },
    { title: 'ORDER BY', text: '' },
  ];
  assert.equal(align(sql, mixed)[1].start, 8);
});
