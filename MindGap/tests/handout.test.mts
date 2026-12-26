import assert from 'node:assert/strict';
import test from 'node:test';
import { newLesson, type Lesson, type Note, type Attachment } from '../studio/src/core/model.ts';
import { plan, limit, stamp, nameOf, type Choices } from '../studio/src/handout/plan.ts';
import { wave, append, hz } from '../studio/src/handout/pcm.ts';

const day = '2026-12-26';
function note(id: string, time: number): Note {
  return {
    id,
    time,
    created: day,
    updated: 1,
    type: 'note',
    text: '记录 ' + time,
    star: false,
    ocr: 'privateOCR',
    refs: [{ kind: '课件', time: 0, page: 0, lesson: 'l', label: 'privateLabel', quote: 'privateQuote' }],
  };
}
function file(id: string, kind: Attachment['kind']): Attachment {
  return { id, kind, name: 'privateFilename', type: 'application/octet-stream', size: 3200 };
}
function sample(): Lesson {
  const pages = ['第一阶段：先数清楚。\n演讲者备注：privateRemarks', 'privatePage', '第三页'].map((text) => ({
    title: 'privateHeading',
    text,
    source: 'privateSource',
  }));
  const l = newLesson('privateCourse', 'privateTitle', pages, 'iris', day);
  l.duration = 85;
  l.audio = 'audio';
  l.projection = [
    { page: 0, start: 0 },
    { page: 1, start: 19 },
    { page: 0, start: 30 },
    { page: 2, start: 65 },
  ];
  l.notes = [
    note('a', 5),
    { ...note('b', 21), text: 'privateUnselected' },
    { ...note('c', 32), type: 'photo', file: 'picture' },
    note('d', 38),
    note('e', 80),
  ];
  l.files = [file('audio', 'audio'), file('picture', 'photo'), file('deck', 'deck')];
  l.deck = 'deck';
  l.cues = [{ text: 'privateTranscript', start: 0, end: 4 }];
  return l;
}
const chosen = (ids: string[], options: Partial<Choices> = {}): Choices => ({
  ids: new Set(ids),
  photos: false,
  audio: false,
  slides: false,
  title: '我的讲义',
  ...options,
});

test('最少范围：未勾选不能导出；只取正文、类型和定位，不自动附引文、OCR、照片、录音或课件', () => {
  const l = sample();
  assert.throws(() => plan(l, chosen([])), /勾选/);
  assert.throws(() => plan(l, chosen(['unknown'])), /重新选择/);
  const x = plan(l, chosen(['c', 'a']));
  assert.equal(x.total, 2);
  assert.equal(x.images.size, 0);
  assert.equal(x.chapters.length, 1);
  assert.deepEqual(
    x.chapters[0].notes.map((n) => [n.text, n.visit]),
    [
      ['记录 5', 1],
      ['记录 32', 2],
    ],
  );
  assert.equal(x.chapters[0].point, '');
  assert.deepEqual(x.clips, []);
  assert.ok(!JSON.stringify(x).includes('private'));
  assert.ok(!nameOf('a/file\\b.\u202eexe:*?"<>|').match(/[\\/:*?"<>|\u202e]/));
});
test('显式配图和摘录仅取勾选页，排除演讲者备注；固定页不假装是一次翻页', () => {
  const l = sample();
  l.notes.push({ ...note('pinned', 40), pinnedPage: 2 });
  const x = plan(l, chosen(['c', 'pinned'], { slides: true, photos: true }));
  assert.deepEqual([...x.images], [['picture', false]]);
  assert.deepEqual(
    x.chapters.map((c) => [c.page, c.point]),
    [
      [0, '第一阶段：先数清楚。'],
      [2, '第三页'],
    ],
  );
  assert.equal(x.chapters[1].notes[0].visit, undefined);
  assert.ok(!JSON.stringify(x).includes('private'));
  assert.equal(x.clips.length, 0);
});
test('片段只拼接已披露时间，并保留重叠、翻回原页和录音尾端的独立播放位置', () => {
  const l = sample();
  const x = plan(l, chosen(['a', 'c', 'd', 'e'], { audio: true }));
  assert.deepEqual(x.clips, [
    { from: 2, to: 17, at: 0 },
    { from: 29, to: 50, at: 15 },
    { from: 77, to: 85, at: 36 },
  ]);
  assert.equal(x.duration, 44);
  assert.equal(x.whole, false);
  assert.deepEqual(
    x.chapters.flatMap((c) => c.notes.map((n) => n.clip?.at)),
    [0, 15, 21, 36],
  );
  assert.equal(stamp(59.9999), '01:00');
  assert.equal(stamp(61.45), '01:01.45');
  // A full recording must request an additional confirmation in the sheet.
  l.duration = 10;
  l.projection = [{ page: 0, start: 0 }];
  l.notes = [note('a', 1)];
  assert.equal(plan(l, chosen(['a'], { audio: true })).whole, true);
});
test('无录音、错配附件、超长文字、超大原图与片段超限均不会回退到未筛选文件', () => {
  const l = sample();
  delete l.audio;
  delete l.projection;
  assert.equal(plan(l, chosen(['a'])).total, 1);
  assert.throws(() => plan(l, chosen(['a'], { audio: true })), /没有可用录音/);
  l.notes[2].file = 'deck';
  assert.throws(() => plan(l, chosen(['c'], { photos: true })), /附件/);
  l.notes[2].file = 'picture';
  l.files[1].size = limit.photo + 1;
  assert.throws(() => plan(l, chosen(['c'], { photos: true })), /32 MB/);
  l.notes[0].text = '文'.repeat(limit.chars + 1);
  assert.throws(() => plan(l, chosen(['a'])), /文字/);
  l.audio = 'audio';
  l.duration = 900;
  l.notes = Array.from({ length: 13 }, (_, i) => note('u' + i, 15 + 22 * i));
  assert.throws(
    () =>
      plan(
        l,
        chosen(
          l.notes.map((n) => n.id),
          { audio: true },
        ),
      ),
    /3 分钟/,
  );
  l.files[0].size = limit.audio + 1;
  assert.throws(() => plan(l, chosen(['u0'], { audio: true })), /300 MB/);
});
test('WAV 边界：解码包跨两个片段时，前后及间隙的高振幅样本不进入文件；帧数、单声道和小端头可独立核对', () => {
  const d = wave(2);
  const source = new Float32Array(5 * 48000).fill(0.96);
  source.fill(0.25, 48000, 2 * 48000);
  source.fill(-0.25, 3 * 48000, 4 * 48000);
  append(d, { from: 1, to: 2, at: 0 }, 0, 48000, source);
  append(d, { from: 3, to: 4, at: 1 }, 0, 48000, source);
  assert.equal(d.getUint16(22, true), 1);
  assert.equal(d.getUint32(24, true), 16000);
  assert.equal(d.getUint32(40, true), 64000);
  assert.equal(d.byteLength, 64044);
  for (let i = 0; i < hz * 2; i++) assert.equal(d.getInt16(44 + 2 * i, true), i < hz ? 8192 : -8192);
  assert.throws(() => wave(limit.seconds + 0.2), /时长/);
});
