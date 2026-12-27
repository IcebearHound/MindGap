// Recompute comparisons from time codes only. No transcript, slide, media or network access.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const total = (xs) => xs.reduce((a, b) => a + b, 0);
function increasing(xs, end) {
  assert.ok(xs.length > 0 && xs[0] === 0);
  xs.forEach((v, i) => assert.ok(Number.isFinite(v) && v < (xs[i + 1] ?? end)));
}
function pageAt(points, t) {
  return points.findLastIndex((s) => s <= t);
}
function measure({ id, clip, pages, frames, cues, predictions }) {
  const length = clip[1] - clip[0];
  const n = pages.length;
  assert.equal(frames.length, n - 1);
  assert.ok(n > 1 && length > 0);
  const truth = [
    0,
    ...frames.map(([before, after]) => {
      assert.ok(before < after);
      assert.ok(
        !cues.some((t) => before < clip[0] + t && clip[0] + t < after),
        'cue between consecutive frames',
      );
      return after - clip[0];
    }),
  ];
  increasing(truth, length);
  increasing(cues, length);
  const even = truth.map((_, i) => (i * length) / n);
  const reports = [];
  for (const [version, { start, strong }] of Object.entries({
    even: { start: even, strong: [] },
    ...predictions,
  })) {
    increasing(start, length);
    assert.equal(start.length, n);
    assert.ok(strong.every((i) => Number.isInteger(i) && i >= 2 && i <= n));
    const offset = start.map((s, i) => s - truth[i]);
    const delta = offset.slice(1).map(Math.abs);
    const coincide = start.map((s, i) =>
      Math.max(0, Math.min(truth[i + 1] ?? length, start[i + 1] ?? length) - Math.max(s, truth[i])),
    );
    const wrong = cues.flatMap((t, i) => (pageAt(truth, t) === pageAt(start, t) ? [] : [i + 1]));
    const result = {
      id,
      version,
      cues: cues.length - wrong.length + '/' + cues.length,
      samePage: ((100 * total(coincide)) / length).toFixed(2) + '%',
      mae: (total(delta) / (n - 1) / 1000).toFixed(3),
      exact: delta.filter((d) => d === 0).length + '/' + (n - 1),
      within5: delta.filter((d) => d <= 5000).length + '/' + (n - 1),
      strongWrong: strong.filter((p) => offset[p - 1] !== 0).length + '/' + strong.length,
      strongOver5: strong.filter((p) => Math.abs(offset[p - 1]) > 5000).length + '/' + strong.length,
    };
    if (process.argv.includes('--detail')) {
      result.offsetMs = offset.slice(1).map(Math.round);
      result.wrongCues = wrong;
    }
    if (version === 'even') result.strongWrong = result.strongOver5 = '—';
    reports.push(result);
  }
  return reports;
}
const cases = JSON.parse(readFileSync(new URL('timings.json', import.meta.url), 'utf8'));
const reports = cases.flatMap(measure);
if (process.argv.includes('--detail')) console.log(JSON.stringify(reports, null, 2));
else console.table(reports);
