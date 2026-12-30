import { hz, wave } from '../handout/pcm.ts';
export const tick = hz / 10;
export function pcmSamples(buffer: ArrayBuffer) {
  // Only called with 16 kHz 16-bit mono WAV returned by our local clip worker.
  return new Int16Array(buffer, 44);
}
export function clipFile(pcm: Int16Array, exercise = false) {
  if (!pcm.length || pcm.length > 26 * hz) throw Error('请重新选择不超过 26 秒的声音。');
  const output = wave((pcm.length / hz) * (exercise ? 3 : 1));
  const view = new Int16Array(output.buffer, 44);
  view.set(pcm);
  // One sample-exact file for listen → recite → check. No background
  // timers, recorder, second automatic play call or accumulated seek error.
  if (exercise) view.set(pcm, pcm.length * 2);
  return new Blob([output], { type: 'audio/wav' });
}

// The in-app trial and the offline example edit the same copy. Only the
// resulting WAV is sent to the locator, never the edit position or the answer.
export function changedExample(phrase: Int16Array, other: Int16Array) {
  const count = Math.round(0.26 * hz);
  if (phrase.length !== 64 * tick || other.length < count) throw Error('请重新下载完整示例录音。');
  const edited = phrase.slice();
  edited.set(other.subarray(0, count), 3 * hz);
  return edited;
}

export function testSignal(pcm: Int16Array) {
  let seed = 479;
  return clipFile(
    pcm.map((x) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.round(x * 0.42 + (seed / 4294967296 - 0.5) * 200);
    }),
  );
}
