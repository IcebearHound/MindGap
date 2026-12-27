import assert from 'node:assert/strict';
import test from 'node:test';
import { align } from '../studio/src/alignment/index.ts';
import type { Slide, Cue } from '../studio/src/core/model.ts';

const slides: Slide[] = [
  { title: '观察任务', text: '地点' },
  { title: '选定枝条', text: '树冠' },
  { title: '标记样本', text: '白线' },
  { title: '测量方法', text: '卷尺两端如何摆放' },
  { title: '汇总情况', text: '分布' },
];
const lines = [
  '观察任务。',
  '今天不进教室。',
  '大家跟我来。',
  '来了吗？',
  '选定枝条。',
  '找到了吗？',
  '别都去那边。',
  '很好。',
  '标记样本。',
  '写上名字。',
  '分给同桌一份。',
  '可以了。',
  '假设咱们要知道它长了多少。',
  '用什么好？',
  '我带了个东西。',
  '注意卷尺两端如何摆放。',
  '汇总情况。',
  '你看看我的。',
  '差得多吗？',
  '下课。',
];
const sequence = (words = lines) => words.map((text, i) => ({ start: 3 * i, end: 3 * (i + 1), text }));
const replace = (at: string, i: number) => sequence(lines.map((s, k) => (k === i ? at : s)));

test('先设问后展示工具，估计从设问开始，回听依据仍是原话', () => {
  const rows = align(slides, sequence());
  assert.deepEqual(
    rows.map((r) => r.start),
    [0, 12, 24, 36, 48],
  );
  assert.equal(rows[3].evidenceAt, 45);
  assert.match(rows[3].reason, /推测.*卷尺两端如何摆放/);
  assert.ok(rows[3].confidence < 0.55);
  assert.equal(rows[3].method, 'text');
  assert.equal(align(slides, sequence(), { anchors: { 3: 43.2 } })[3].start, 43.2);
  const anchored = align(slides, sequence(), { anchors: { 2: 38.5 } });
  assert.equal(anchored[2].start, 38.5);
  assert.equal(anchored[3].start, 45);
});

test('没有引入线索，不为等分挪动讲解；不跨越预告、准备、旧页证据和长停顿', () => {
  const pause = sequence().map((c, i) => (i < 14 ? c : { ...c, start: c.start + 7, end: c.end + 7 }));
  for (const input of [
    replace('还是一样的。', 12),
    replace('大家先拿出卷尺。', 13),
    replace('稍后再讲位置。', 13),
    replace('标记样本的白线是粗的。', 13),
    replace('测量方法很简单。', 15),
    pause,
  ])
    assert.equal(align(slides, input)[3].start, input[15].start);
  const silent = sequence(lines.map(() => '没听清楚。'));
  assert.ok(
    align(slides, silent).every((r) => r.method === 'estimate' && r.confidence === 0 && r.evidenceAt == null),
  );
});

test('两页空白图示夹在讲解之间，等分不能把匹配依据切给空白页', () => {
  const deck = [
    { title: '课前安排', text: '入座。' },
    { title: '曝光参数', text: '测光，快门，光圈，感光度，直方图。' },
    { title: '分组', text: '' },
    { title: '室外', text: '' },
    { title: '注意事项', text: '出口。' },
  ];
  const cues = [
    { start: 0, end: 5, text: '课前安排。' },
    { start: 5, end: 12, text: '先调曝光参数。' },
    { start: 12, end: 17, text: '再调一次曝光参数。' },
    { start: 17, end: 22, text: '曝光参数包括快门、光圈和感光度。' },
    { start: 22, end: 30, text: '注意事项。' },
  ];
  const rows = align(deck, cues);
  assert.equal(rows[1].start, 5);
  assert.equal(rows[1].evidenceAt, 17);
  assert.ok(rows[1].end > 17);
  assert.equal(rows[2].method, 'estimate');
  assert.equal(rows[3].method, 'estimate');
  assert.equal(rows[4].start, 22);
  const opening = align(deck.slice(1), cues.slice(1));
  assert.equal(opening[0].start, 0);
  assert.equal(opening[0].evidenceAt, 17);
  assert.ok(opening[0].end > 17);
});

test('口述有回顾、漏页、同起点字幕和手动锚点时，所有页面单调，依据仍在对应页内', () => {
  let seed = 117;
  const draw = (n: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  for (let trial = 0; trial < 150; trial++) {
    const count = 5 + draw(13);
    const deck = Array.from({ length: count }, (_, i) => ({
      title: 'Station' + i,
      text: '记录 Sample' + i + ' 的变化。',
    }));
    const cues: Cue[] = [];
    const anchors: Record<string, number> = {};
    let t = 0;
    for (let p = 0; p < count; p++) {
      if (draw(9) === 1) anchors[p] = t + 0.1;
      const length = 1 + draw(10);
      for (let i = 0; i < length; i++) {
        const end = t + 1 + draw(6);
        const text = [
          '假设换一个位置。',
          '讨论一下。',
          '请先拿出笔。',
          '继续。',
          '很好。',
          '稍后再讲 ' + deck[p].title,
          deck[p].title,
          deck[draw(count)].title,
          '测量 Sample' + p + '。',
        ][draw(9)];
        cues.push({ start: t, end, text });
        if (draw(11) === 1) cues.push({ start: t, end: end + 1, text: '看这里。' });
        t = end + draw(5) / 4;
      }
    }
    const rows = align(deck, cues, { anchors, duration: t });
    for (const [p, row] of rows.entries()) {
      assert.ok(row.start < row.end, 'empty page trial ' + trial + ' at ' + p);
      assert.equal(row.end, rows[p + 1]?.start ?? t);
      if (anchors[p] != null) {
        assert.equal(row.start, anchors[p]);
        assert.equal(row.method, 'manual');
      }
      if (row.evidenceAt != null) {
        assert.ok(
          row.start <= row.evidenceAt && row.evidenceAt < row.end,
          'lost cue trial ' + trial + ' at ' + p,
        );
        assert.ok(cues.some((c) => c.start === row.evidenceAt));
      }
    }
  }
});
