import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { resolve, sep } from 'node:path';

const [mode, input, output, source = '.'] = process.argv.slice(2);
assert.ok(
  ['predict', 'score'].includes(mode) && input && output,
  'node tests/classroom/placement.mjs predict|score <input-dir> <output-prefix> [source-dir]',
);
const dir = pathToFileURL(resolve(input) + sep);
const read = (name) => readFileSync(new URL(name, dir));
const ms = (num) => Math.round(1000 * num);
const save = (ext, obj) => writeFileSync(output + ext, JSON.stringify(obj, null, 2) + '\n', { flag: 'wx' });

async function predict() {
  const root = pathToFileURL(resolve(source) + sep);
  const local = (path) => import(new URL('studio/src/' + path + '.ts', root));
  const { reviewImport } = await local('combined/plan');
  const { newLesson } = await local('core/model');
  const { pageAt, timeline } = await local('core/timeline');
  const w = {};
  runInNewContext(readFileSync(new URL('lecture.js', root), 'utf8'), { window: w });

  // Derive every prediction exclusively from the two pairs of classroom files.
  // Freeze output on disk before opening truth and annotations.
  const predictions = [];
  for (const id of ['A', 'B']) {
    const file = (ext) => new File([read(id + ext)], id + ext);
    const { slides } = await w.MGLecture.readDeck(file('.md'));
    const srt = file('.srt');
    const cues = await w.MGLecture.readTranscript(srt);
    const plan = reviewImport(slides, { caption: { file: srt, cues } });
    const lesson = Object.assign(newLesson('记录', '课堂', slides, 'jade', '2026-12-27'), plan.timing);
    assert.equal(ms(lesson.duration), ms(cues.at(-1).end));
    const rows = timeline(lesson);
    assert.deepEqual(
      plan.pages.map((p) => p.row),
      rows,
    );
    predictions.push({
      id,
      pages: rows.map((r, i) => ({
        page: i + 1,
        start: ms(r.start),
        confidence: r.confidence,
        method: r.method,
        evidenceAt: r.evidenceAt == null ? null : ms(r.evidenceAt),
      })),
      cues: Array.from(cues, (c, i) => ({
        cue: i + 1,
        start: ms(c.start),
        end: ms(c.end),
        page: pageAt(lesson, c.start) + 1,
      })),
      even: Array.from(
        cues,
        (c) => 1 + Math.min(slides.length - 1, Math.floor((c.start / lesson.duration) * slides.length)),
      ),
    });
  }
  save('.predictions.json', predictions);
}

function score() {
  const predictions = JSON.parse(readFileSync(output + '.predictions.json', 'utf8'));
  assert.deepEqual(
    predictions.map((p) => p.id),
    ['A', 'B'],
  );
  const seconds = (text) => text.split(':').reduce((sum, n) => sum * 60 + Number(n.replace(',', '.')), 0);
  const fromTime = (s) => ms(seconds(s));
  const truth = JSON.parse(
    read('truth.json')
      .toString('utf8')
      .replace(/^\uFEFF/, ''),
  );
  assert.equal(truth.pageBase, 1);
  assert.equal(truth.cueBase, 1);
  const sum = (v) => v.reduce((a, b) => a + b, 0);
  const result = [];
  for (const { id, pages, cues, even } of predictions) {
    const reference = truth.materials.find((x) => x.id === id);
    const ref = reference.pageStarts;
    assert.equal(ref.length, pages.length);
    assert.ok(ref.length > 1 && cues.length > 0);
    assert.equal(reference.id, id);
    assert.equal(fromTime(ref[0].start), 0);
    assert.equal(pages[0].start, 0);
    assert.equal(even.length, cues.length);
    ref.forEach((r, i) => {
      assert.equal(r.page, i + 1);
      assert.equal(pages[i].page, i + 1);
      if (i) assert.ok(fromTime(ref[i - 1].start) < fromTime(r.start));
    });
    assert.equal(reference.cues.length, cues.length);
    const timelineEnd = cues.at(-1).end;
    for (const [i, p] of pages.entries()) {
      const end = pages[i + 1]?.start ?? timelineEnd;
      assert.ok(p.start < end && Number.isFinite(p.confidence) && p.confidence >= 0 && p.confidence <= 1);
      if (p.evidenceAt != null) assert.ok(p.start <= p.evidenceAt && p.evidenceAt < end);
    }
    const offsets = pages.map((r, i) => r.start - fromTime(ref[i].start));
    const eqErr = pages.map((r, i) => Math.abs((timelineEnd * i) / pages.length - fromTime(ref[i].start)));
    const wrong = [],
      evenWrong = [];
    for (const [i, c] of cues.entries()) {
      const actual = reference.cues[i];
      assert.equal(c.cue, i + 1);
      assert.equal(c.cue, actual.cue);
      assert.ok(c.end > c.start);
      assert.ok(c.page >= 1 && c.page <= pages.length);
      assert.equal(c.start, fromTime(actual.start));
      // The app compares unrounded times and interpolation can land within
      // half a millisecond of the cue. Accept only this rounding ambiguity.
      assert.ok(pages[c.page - 1].start <= c.start && (pages[c.page]?.start ?? timelineEnd) >= c.start);
      assert.equal(c.end, fromTime(actual.end));
      if (i) assert.ok(cues[i - 1].end <= c.start, 'Cues must be ordered and non-overlapping');
      assert.equal(actual.page, ref.findLast((x) => fromTime(x.start) <= c.start).page);
      if (actual.page !== c.page) wrong.push(i + 1);
      if (actual.page !== even[i]) evenWrong.push(i + 1);
    }
    const strong = pages.filter((r) => r.confidence >= 0.55).length;
    const wrongStrong = offsets.filter((d, i) => d !== 0 && pages[i].confidence >= 0.55).length;
    const exact = offsets.filter((d) => d === 0).length;
    const mae = (v) => Number((sum(v.slice(1).map(Math.abs)) / (pages.length - 1) / 1000).toFixed(3));
    const score = {
      id,
      slides: pages.length,
      exact,
      strong,
      wrongStrong,
      cues: cues.length,
      correct: cues.length - wrong.length,
      evenCorrect: cues.length - evenWrong.length,
      changeMAE: mae(offsets),
      evenChangeMAE: mae(eqErr),
    };
    console.log(JSON.stringify(score));
    result.push({
      ...score,
      exactChanges: exact - 1,
      strongChanges: pages.slice(1).filter((r) => r.confidence >= 0.55).length,
      wrongStrongPages: pages.filter((p, i) => p.confidence >= 0.55 && offsets[i] !== 0).map((p) => p.page),
      offsetMs: offsets,
      wrongCues: wrong,
      evenWrongCues: evenWrong,
    });
  }
  save('.scores.json', result);
}

if (mode === 'predict') await predict();
else score();
