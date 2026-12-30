// Compare the first-pass spectral cue and the follow-up waveform cue on
// the same generated queries. No recording, speech model or runtime I/O
// apart from the bundled, synthetic lesson.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hz } from '../../studio/src/handout/pcm.ts';
import { align } from '../../studio/src/listen/align.ts';
import { judge, fps } from '../../studio/src/listen/acoustic.ts';
import { tick } from '../../studio/src/listen/clip.ts';
import { example, profile } from './sample.mts';

const { track } = await example(readFileSync(new URL('../../assets/lecture.wav', import.meta.url)));
const full = profile(track);
const trials = 480;
let state = 817221;
function random() {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return state / 4294967296;
}
const modes = ['原句', '降低音量并加噪', '添加回声', '替换 0.26 秒'] as const;
const counts = modes.map(() => ({
  miss: 0,
  wrong: 0,
  initial: 0,
  marked: 0,
  other: 0,
  none: 0,
  zoom: 0,
  outside: 0,
}));
for (let n = 0; n < trials; n++) {
  const length = (43 + Math.floor(39 * random())) * tick;
  // No synchronisation to an FFT frame or to the tenth shown by the player.
  const first = Math.floor(hz + random() * (track.length - length - 2 * hz));
  const original = track.slice(first, first + length);
  const part = n % 5;
  const middle = Math.floor(((part + 0.2 + 0.6 * random()) / 5) * length);
  const size = Math.round(0.26 * hz);
  const start = middle - size / 2;
  let other = Math.floor(random() * (track.length - size));
  if (other < first + length && other + size > first) other = (other + 30 * hz) % (track.length - size);
  assert.ok((other >= first + length || other + size <= first) && start >= 0 && start + size <= length);
  const replacement = original.slice();
  replacement.set(track.subarray(other, other + size), start);
  const noise = original.map((x) => Math.round(x * 0.6 + (random() - 0.5) * 170));
  const echo = original.map((x, i) =>
    Math.round(0.5 * (x + 0.37 * (original[i - 350] ?? 0) + 0.2 * (original[i - 780] ?? 0))),
  );
  for (const [index, query] of [original, noise, echo, replacement].entries()) {
    const varied = query === replacement;
    const stats = counts[index];
    const result = judge(full, profile(query));
    const hit = result.peaks[0];
    if (!hit) {
      stats.miss++;
      continue;
    }
    const time = hit.frame / fps;
    if (Math.abs(time - first / hz) > 0.08) {
      stats.wrong++;
      continue;
    }
    const at = Math.round(time * 10) * tick;
    const chosen = track.subarray(at, at + length);
    const aligned = align(query, chosen, time - at / hz);
    if (!index) {
      assert.ok(aligned);
      assert.equal(at + Math.round(aligned.offset * hz), first);
    }
    const spot = aligned?.change;
    const hint = spot?.part ?? hit.review;
    if (hit.review !== undefined && (!varied || hit.review === part)) stats.initial++;
    if (hint === undefined) stats.none++;
    else if (!varied || hint === part) stats.marked++;
    else stats.other++;
    if (aligned && spot) {
      stats.zoom++;
      const mark = (spot.first + spot.last) / 2 + Math.max(0, -Math.round(aligned.offset * hz));
      if (!varied || Math.abs(mark - middle) > size / 2) stats.outside++;
    }
  }
}
console.table(
  counts.map((r, i) => ({
    输入: modes[i],
    未匹配: r.miss,
    时间偏离: r.wrong,
    初次提示: r.initial,
    复核后提示: r.marked,
    提示其他段: r.other,
    无提示: r.none,
    可缩小范围: r.zoom,
    中心在替换外: r.outside,
  })),
);
console.log('每组', trials, '条。前三组没有替换，提示均计为干扰。最后一组只统计落在预设分段的提示。');
for (const c of counts) {
  assert.equal(c.miss + c.wrong + c.marked + c.other + c.none, trials);
  assert.equal(c.wrong, 0);
}
assert.equal(counts[0].zoom, 0);
assert.ok(counts[3].marked >= counts[3].initial && counts[3].zoom > trials * 0.7);
