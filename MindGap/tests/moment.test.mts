import test from 'node:test';
import assert from 'node:assert/strict';
import { newLesson, type Note, type Lesson } from '../studio/src/core/model.ts';
import { pageAt, pageOf, segmentAt } from '../studio/src/core/timeline.ts';
import { around, frameAt, placement } from '../studio/src/moment/window.ts';

function note(time: number, id = '当前问题'): Note {
  return { id, time, type: 'question', text: id, created: '2026-12-27', updated: 0, star: false };
}
function visits(n: Note): Lesson {
  const slides = ['图层', '标注', '坐标'].map((title) => ({ title, text: '' }));
  return {
    ...newLesson('制图', '课堂', slides, 'jade', '2026-12-27'),
    duration: 62,
    audio: 'recording',
    notes: [n],
    projection: [
      { page: 0, start: 0 },
      { page: 1, start: 15.5 },
      { page: 0, start: 24.6254 },
      { page: 2, start: 26 },
      { page: 1, start: 40 },
    ],
  };
}

test('同一句跨两次回翻，显示投影顺序而不改写锁页照片或当前阅读位置', () => {
  const n = { ...note(20), pinnedPage: 2 };
  const l = visits(n);
  const picture: Note = { ...note(24.6254, '实验原图'), type: 'photo', pinnedPage: 1, file: 'original' };
  l.notes.push(picture, note(11, '补充'), note(9.999, '早'), note(40, '后'));
  l.cues = [
    { start: 7, end: 10, text: '早' },
    { start: 8, end: 25, text: '跨页原文' },
    { start: 11, end: 12, text: '插话' },
    { start: 40, end: 41, text: '后段' },
  ];
  const snapshot = structuredClone(l);
  const clip = around(l, n);
  assert.deepEqual([clip.start, clip.end], [10, 40]);
  assert.deepEqual(
    clip.events.map((e) => [e.at, e.key]),
    [
      [10, 'c1'],
      [11, 'c2'],
      [11, 'n补充'],
      [15.5, 'p1'],
      [24.6254, 'p2'],
      [24.6254, 'n实验原图'],
      [26, 'p3'],
    ],
  );
  assert.equal(pageAt(l, n.time), 1);
  assert.equal(pageOf(l, n), 2);
  assert.equal(pageAt(l, picture.time), 0);
  assert.equal(pageOf(l, picture), 1);
  assert.equal(pageAt(l, frameAt(clip, 40)), 2);
  assert.equal(pageAt(l, frameAt(clip, 24.6254)), 0);
  assert.equal(placement(l, segmentAt(l, 25)), '翻页轨迹');
  assert.deepEqual(l, snapshot);
});

test('最后一秒和开头不捏造前后时长；同刻的另一条记录仍然保留', () => {
  const n = note(62);
  const l = visits(n);
  l.notes.push(note(62, '收尾'));
  assert.deepEqual(around(l, n), {
    start: 52,
    end: 62,
    events: [{ at: 62, kind: 'note', key: 'n收尾', note: l.notes[1] }],
  });
  const f = around(l, note(0));
  assert.equal(f.start, 0);
  assert.equal(f.end, 20);
  assert.equal(frameAt(f, -1), 0);
  assert.ok(frameAt(f, 20) < 20);
});

test('仅字幕的短课可读，弱匹配与手工固定分开标示', () => {
  const n = note(3.007);
  const l = visits(n);
  delete l.projection;
  delete l.audio;
  l.duration = 7;
  l.anchors = { 1: 4 };
  l.cues = [
    { start: 3.007, end: 5, text: '一条字幕' },
    { start: 3.007, end: 4, text: '同时发言' },
  ];
  const clip = around(l, n);
  assert.equal(clip.end, 7);
  assert.equal(clip.events.filter((e) => e.at === n.time && e.kind === 'cue').length, 2);
  const row = segmentAt(l, 4);
  assert.equal(placement(l, row), '固定起点');
  assert.equal(placement(l, { ...row, method: 'text', confidence: 0.54 }), '弱匹配');
  assert.equal(placement(l, { ...row, method: 'text', confidence: 0.55 }), '按文字推测');
});
