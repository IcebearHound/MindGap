const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.window = {};
require('../lecture.js');
const { readDeck, readTranscript, parseTranscript, align, pageAt } = window.MGLecture;

test('local slides preserve page order and split plain text or markdown', async () => {
  const md = await readDeck(new File(['# 课程\n例子\n## 练习\n换题'], '课件.md'));
  assert.equal(md.title, '课件');
  assert.deepEqual(md.slides.map(s => s.title), ['课程', '练习']);
  const txt = await readDeck(new File(['第 1 页\r\n---\r\n第 2 页\f第 3 页'], '课堂.TXT'));
  assert.equal(txt.slides.length, 3);
  await assert.rejects(readDeck(new File(['plain text'], 'corrupt.lens')), /课程包/);
});

test('SRT, WebVTT, and timestamped notes use seconds and keep multi-line cues', async () => {
  const srt = '1\r\n00:01:15,300 --> 00:01:20,000\r\n第一句\r\n第二句\r\n';
  const vtt = 'WEBVTT\n\nintro\n01:15.300 --> 01:20.000 align:start\n<i>第一句</i>\n第二句\n';
  const expected = [{ start: 75.3, end: 80, text: '第一句 第二句' }];
  assert.deepEqual(await readTranscript(new File([srt], '1.srt')), expected);
  assert.deepEqual(parseTranscript(vtt), expected);
  const cues = parseTranscript('[01:00:05] 课堂记录\n接续\n01:00:25 收尾');
  assert.deepEqual(cues[0], { start: 3605, end: 3625, text: '课堂记录 接续' });
  assert.throws(() => parseTranscript('没有时间标记的段落'), /时间戳/);
  assert.throws(() => parseTranscript('00:30.500 --> 00:20.000\n逆序'), /结束时间/);
});

test('text anchors, unmatched interpolation, and recording boundaries agree', () => {
  const slides = ['选课记录', '复习图示', '课程号去重', 'COUNT统计'].map(title => ({ title }));
  const cues = parseTranscript('[00:00] 选课记录\n[00:08] 其他\n[00:40] 课程号去重\n[00:50] COUNT统计');
  const timeline = align(slides, cues, { duration: 90 });
  assert.deepEqual(timeline.map(r => r.start), [0, 20, 40, 50]);
  assert.deepEqual(timeline.map(r => r.method), ['text', 'estimate', 'text', 'text']);
  assert.equal(timeline[1].confidence, 0);
  assert.equal(pageAt(timeline, 39.99), 1);
  assert.equal(pageAt(timeline, 40), 2);
  assert.equal(pageAt(timeline, 90), 3);
  assert.equal(pageAt(timeline, 91), -1);
  assert.equal(align(slides, cues).at(-1).method, 'text');
});

test('pinned starts override matching, conflicting pins cannot silently move notes', () => {
  const slides = ['导言', '归纳', '练习'].map(title => ({ title }));
  const cues = parseTranscript('00:00 导言\n00:10 归纳\n00:40 练习');
  const timeline = align(slides, cues, { anchors: { 0: 3, 1: 24 }, duration: 60 });
  assert.equal(pageAt(timeline, 2), -1);
  assert.equal(timeline[1].method, 'manual');
  assert.deepEqual(timeline.map(t => t.start), [3, 24, 40]);
  assert.deepEqual(align(slides, [], { duration: 90 }).map(t => t.start), [0, 30, 60]);
  assert.throws(() => align(slides, cues, { anchors: { 0: 12, 1: 5 } }), /冲突/);
  assert.throws(() => align(slides, cues, { duration: 10, anchors: { 2: 22 } }), /冲突/);
});
