// Exercise every slider setting in the standalone lab. Rebuild the index
// after each edit so a splice can never borrow a frame from the original.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fps, judge } from '../../studio/src/listen/acoustic.ts';
import { readBookmark } from '../../studio/src/listen/bookmark.ts';
import { changedExample, tick } from '../../studio/src/listen/clip.ts';
import { align } from '../../studio/src/listen/align.ts';
import { bookmark, findBookmark } from '../../studio/src/listen/marks.ts';
import { hz } from '../../studio/src/handout/pcm.ts';
import { example, profile } from './sample.mts';

const { track, phrase, noisy } = await example(
  readFileSync(new URL('../../assets/lecture.wav', import.meta.url)),
);
const mark = readBookmark(bookmark(phrase));
const changed = changedExample(phrase, track.subarray(48 * hz));
const clips = [phrase, noisy, changed];
const probes = clips.map(profile);
const labels = ['原声', '加噪声', '换一小段', '声音书签'];
const counts = labels.map(() => ({ found: 0, multiple: 0, missing: 0 }));

for (let cut = 0; cut <= 400; cut++) {
  const one = track.subarray(cut * tick, 675 * tick);
  const twice = new Int16Array(2 * one.length);
  twice.set(one);
  twice.set(one, one.length);
  for (const [pass, signal] of [one, twice].entries()) {
    const index = profile(signal);
    const answers = [...probes.map((q) => judge(index, q)), findBookmark(index, mark)];
    const start = (330 - cut) / 10;
    const expected = start < 0 ? [] : pass === 0 ? [start] : [start, start + one.length / hz];
    const kind = expected.length === 0 ? 'missing' : pass === 0 ? 'found' : 'multiple';
    for (const [i, answer] of answers.entries()) {
      const context = `${labels[i]} · 剪掉 ${cut / 10} 秒 · 播放 ${pass + 1} 遍`;
      assert.equal(answer.kind, kind, context);
      const peaks = answer.peaks.sort((a, b) => a.frame - b.frame);
      assert.equal(peaks.length, expected.length, context);
      for (const [k, peak] of peaks.entries()) {
        assert.ok(Math.abs(peak.frame / fps - expected[k]) < 0.021, context);
        assert.equal(peak.review, i === 2 ? 2 : undefined, context);
        if (i < clips.length) {
          const offset = Math.round((peak.frame * hz) / fps);
          const fit = align(clips[i], signal.subarray(offset, offset + phrase.length), 0);
          assert.ok(fit, context);
          assert.equal(offset + Math.round(fit.offset * hz), Math.round(expected[k] * hz), context);
          assert.equal(fit.change?.part, i === 2 ? 2 : undefined, context);
          if (fit.change) {
            assert.equal(fit.change.first, 3 * hz, context);
            assert.ok(fit.change.last <= 3.26 * hz, context);
          }
        }
      }
      counts[i][kind]++;
    }
  }
  if (cut % 100 === 0) console.log(`已检查到 ${cut / 10} 秒`);
}
console.table(counts.map((row, i) => ({ 场景: labels[i], ...row })));
