import test from 'node:test';
import assert from 'node:assert/strict';
import { newLesson, type Lesson } from '../studio/src/core/model.ts';
import { photoPoints, sameTimeline } from '../studio/src/photo/anchors.ts';

function lesson(): Lesson {
  return {
    ...newLesson(
      '语文',
      '文章结构',
      ['开头', '结尾', '补充'].map((title) => ({ title, text: '' })),
      'jade',
      '2026-12-27',
    ),
    duration: 40,
    projection: [
      { page: 0, start: 0 },
      { page: 1, start: 12.25 },
      { page: 0, start: 21.5625 },
      { page: 1, start: 34 },
    ],
    cues: [
      { start: 3, end: 5, text: '起笔' },
      { start: 12, end: 15, text: '跨页的一句话' },
      { start: 19, end: 20, text: '收束' },
      { start: 21.5625, end: 24, text: '回到开头', origin: 'asr' },
      { start: 25, end: 26, text: '对照一下' },
      { start: 34, end: 35, text: '两次结尾' },
    ],
  };
}
test('照片的候选时间跟随具体访次，跨页句不伪造起点，边界由下一段接手', () => {
  const l = lesson();
  assert.deepEqual(
    photoPoints(l, 0).map(({ visit, time, cue }) => [visit, time, cue?.text]),
    [
      [0, 0, undefined],
      [0, 3, '起笔'],
      [0, 12, '跨页的一句话'],
      [1, 21.5625, '回到开头'],
      [1, 25, '对照一下'],
    ],
  );
  assert.deepEqual(
    photoPoints(l, 1).map(({ visit, time, cue }) => [visit, time, cue?.text]),
    [
      [0, 12.25, undefined],
      [0, 19, '收束'],
      [1, 34, '两次结尾'],
    ],
  );
  assert.deepEqual(photoPoints(l, 2), []);
  assert.equal(photoPoints(l, 0)[3].cue?.origin, 'asr');
});
test('没有字幕时仍可选实际翻页时刻；更换录音、字幕或轨迹使旧选择失效', () => {
  const l = lesson();
  assert.deepEqual(photoPoints({ ...l, cues: [] }, 0), [
    { time: 0, visit: 0 },
    { time: 21.5625, visit: 1 },
  ]);
  assert.equal(sameTimeline(l, { ...l, pos: 20, page: 1 }), true);
  for (const changed of [
    { cues: l.cues.slice(1) },
    { audio: 'new' },
    { projection: undefined },
    { duration: 39 },
    { slides: l.slides.slice(1) },
  ])
    assert.equal(sameTimeline(l, { ...l, ...changed }), false);
});
