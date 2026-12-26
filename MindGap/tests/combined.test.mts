import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { includeMaterials, reviewImport } from '../studio/src/combined/plan.ts';
import { blank, newAttachment, newLesson, parsePackage, type Cue } from '../studio/src/core/model.ts';
import { originLabel, pageAt, timeline } from '../studio/src/core/timeline.ts';
import { sql } from '../tools/perception/course.ts';

const sample: { duration: number; cues: Cue[]; peaks: number[] } = JSON.parse(
  readFileSync(new URL('../sample.js', import.meta.url), 'utf8')
    .trim()
    .replace(/^window\.MGSample = /, '')
    .replace(/;$/, ''),
);
const audio = {
  file: new File(['wave'], '课堂.wav'),
  wave: { duration: sample.duration, peaks: sample.peaks },
};
const caption = { file: new File(['subtitles'], '字幕.srt'), cues: sample.cues };

function classroom() {
  const deck = new File(['课件'], '数据库.md');
  const source = newAttachment(deck, deck.name, 'deck');
  const base = newLesson('数据库系统', '聚合与分组', sql, 'jade', '2026-12-20');
  base.files.push(source);
  base.deck = source.id;
  const original = blank();
  original.lessons.push(newLesson('另一门课', '原有课堂', [], 'sky', base.date));
  original.active = original.lessons[0].id;
  return { base, original, files: new Map([[source.id, deck]]) };
}

test('确认前不改资料；确认后一课三原件，所有分页和弱匹配与预览一致', () => {
  const { original, base, files } = classroom();
  const before = structuredClone(original);
  const plan = reviewImport(sql, { audio, caption });
  assert.equal(plan.pages.length, 5);
  assert.equal(plan.pages[2].row.start.toFixed(3), '26.346');
  assert.equal(originLabel(plan.pages[2].row), '弱匹配');
  assert.equal(plan.pages[2].first, sample.cues[4].text);
  assert.equal(plan.review, 1);
  const draft = includeMaterials(original, base, files, plan);
  const w = parsePackage(draft.next);
  assert.deepEqual(original, before);
  assert.equal(base.files.length, 1);
  assert.equal(files.size, 1);
  assert.equal(w.lessons.length, 2);
  const [lesson, prior] = w.lessons;
  assert.equal(w.active, lesson.id);
  assert.deepEqual(prior, before.lessons[0]);
  assert.deepEqual(
    lesson.files.map((f) => f.kind),
    ['deck', 'audio', 'caption'],
  );
  assert.deepEqual(
    [...draft.files.keys()],
    lesson.files.map((f) => f.id),
  );
  assert.equal(draft.files.get(lesson.audio!), audio.file);
  assert.equal(draft.files.get(lesson.files[2].id), caption.file);
  assert.deepEqual(
    lesson.cues,
    caption.cues.map((c) => ({ ...c, origin: 'import' })),
  );
  assert.deepEqual(lesson.peaks, sample.peaks);
  assert.deepEqual(
    timeline(lesson),
    plan.pages.map((p) => p.row),
  );
  assert.equal(pageAt(lesson, 26.346), 2);
});

test('仅加录音按时长估算；仅加字幕也能逐页定位，不捏造录音', () => {
  const { original, base, files } = classroom();
  const sound = reviewImport(sql, { audio });
  assert.ok(sound.pages.every((p) => p.row.method === 'estimate'));
  assert.equal(sound.pages[1].row.start, audio.wave.duration / 5);
  const a = includeMaterials(original, base, files, sound);
  assert.equal(a.next.lessons[0].cues.length, 0);
  assert.equal(a.files.size, 2);
  const silent = reviewImport(sql, { caption });
  assert.equal(silent.timing.duration, sample.cues.at(-1)!.end);
  const b = includeMaterials(original, base, files, silent);
  assert.equal(b.files.size, 2);
  assert.equal(b.next.lessons[0].audio, undefined);
  assert.equal(pageAt(b.next.lessons[0], 26.346), 2);
});

test('超时的结束点也会阻止建课，移除或更换录音后按原始字幕重算', () => {
  const long = {
    ...caption,
    cues: [
      { start: 10, end: 80, text: '长段' },
      { start: 15, end: 16, text: '短段' },
    ],
  };
  assert.throws(() => reviewImport(sql, { audio, caption: long }), /第 1 段字幕.*01:20.*超出录音时长/);
  const retry = reviewImport(sql, { caption: long });
  assert.equal(retry.timing.duration, 80);
  assert.equal(retry.overlap, true);
  assert.equal(retry.timing.cues[0].end, 80);
  const exact = { ...audio, wave: { duration: 80, peaks: [] } };
  assert.deepEqual(reviewImport(sql, { audio: exact, caption: long }).timing.cues, retry.timing.cues);
});

test('带时间 TXT 的末段未标结束；换录音、再移除，都不回写上次推定的结束点', () => {
  const txt = { file: new File(['[00:04] 字幕'], '字幕.txt'), cues: [{ start: 4, end: 4, text: '字幕' }] };
  const plan = reviewImport(sql, { audio, caption: txt });
  assert.ok(plan.openEnd);
  assert.equal(plan.timing.cues[0].end, audio.wave.duration);
  assert.equal(reviewImport(sql, { caption: txt }).timing.cues[0].end, 6);
  assert.equal(txt.cues[0].end, 4);
  assert.throws(() => reviewImport(sql, { caption: { ...caption, cues: txt.cues } }), /起止时间相同/);
  assert.throws(
    () => reviewImport(sql, { caption: txt, audio: { ...audio, wave: { duration: 4, peaks: [] } } }),
    /超出录音时长/,
  );
});

test('拒绝不合法时间与超长输入，不裁切成可保存的片段', () => {
  for (const duration of [-1, NaN, Infinity, 0, 604801])
    assert.throws(() => reviewImport(sql, { audio: { ...audio, wave: { duration, peaks: [] } } }));
  for (const [start, end] of [
    [-1, 1],
    [1, 0],
    [NaN, 10],
    [4, Infinity],
    [4, 604801],
  ]) {
    const cues = [{ start, end, text: '不合法' }];
    assert.throws(() => reviewImport(sql, { caption: { ...caption, cues } }));
  }
  assert.throws(() => reviewImport(sql, { caption: { ...caption, cues: [] } }), /没有可用/);
  const merged = { start: 1, end: 2, text: '甲 2 00:00:04,000 --> 00:00:05,000 乙' };
  assert.throws(() => reviewImport(sql, { caption: { ...caption, cues: [merged] } }), /空行/);
  const cues = Array(100001).fill(sample.cues[0]);
  assert.throws(() => reviewImport(sql, { caption: { ...caption, cues } }), /拆分/);
});
