// Run from MindGap/ with Node 24. Benchmark only the in-memory matching step,
// separately from decoding and UI. No recordings are fetched, saved or sent.
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { performance } from 'node:perf_hooks';
import { analyse, judge, fps, type Print } from '../../studio/src/listen/acoustic.ts';
import { readBookmark } from '../../studio/src/listen/bookmark.ts';
import { bookmark, findBookmark } from '../../studio/src/listen/marks.ts';
import { hz } from '../../studio/src/handout/pcm.ts';
import { example, profile } from './sample.mts';

const duration = Number(process.argv[2] ?? 2700);
if (!Number.isSafeInteger(duration) || duration < 60 || duration > 10800)
  throw Error('用法  node tools/listen/check.mts [60 到 10800 之间的整数秒数]');
const { track, phrase, noisy } = await example(
  readFileSync(new URL('../../assets/lecture.wav', import.meta.url)),
);
const code = bookmark(phrase);
const mark = readBookmark(code);
const probe = profile(noisy);

function bytes(p: Print) {
  return p.signs.byteLength + p.contrast.byteLength + p.db.byteLength;
}

function verify(label: string, database: Print, expected: number[]) {
  const start = performance.now();
  const fromClip = judge(database, probe);
  const split = performance.now();
  const fromCode = findBookmark(database, mark);
  const end = performance.now();
  const found = [fromClip, fromCode].map((result) => {
    assert.equal(
      result.kind,
      expected.length === 0 ? 'missing' : expected.length === 1 ? 'found' : 'multiple',
    );
    const actual = result.peaks.map((p) => p.frame / fps).sort((a, b) => a - b);
    assert.equal(actual.length, expected.length);
    actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 0.021));
    return actual;
  });
  console.log(
    JSON.stringify({
      case: label,
      seconds: expected,
      clip: found[0],
      bookmark: found[1],
      clipMs: Math.round(split - start),
      bookmarkMs: Math.round(end - split),
    }),
  );
}

verify('原件', profile(track), [33]);
verify('删除所在段', profile(track.subarray(0, 25 * hz)), []);
const cut = track.slice(7.5 * hz, 67.5 * hz);
const twice = new Int16Array(cut.length * 2);
twice.set(cut);
twice.set(cut, cut.length);
verify('裁掉 7.5 秒，连放两遍', profile(twice), [25.5, 85.5]);

// Build only one second of deterministic background at a time. The query is
// made from a different signal, and the matcher gets no insertion coordinate.
let seed = 41337;
const start = performance.now();
const at = Math.floor((duration - 10) * 0.93) + 0.36;
const insert = Math.round(at * hz);
const first = analyse(duration);
const scratch = new Float32Array(hz);
for (let s = 0; s < duration; s++) {
  for (let i = 0; i < hz; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const k = s * hz + i - insert;
    const background = (seed / 4294967296 - 0.5) * 0.002;
    scratch[i] = (k >= 0 && k < phrase.length ? phrase[k] / 32768 : 0) + background;
  }
  first.push(scratch, s);
}
console.log(
  JSON.stringify({
    seconds: duration,
    bookmarkBytes: Buffer.byteLength(code),
    frames: first.data.n,
    arraysBytes: bytes(first.data),
    analysisMs: Math.round(performance.now() - start),
  }),
);
verify('确定性底噪中插入一处原声', first.data, [at]);
