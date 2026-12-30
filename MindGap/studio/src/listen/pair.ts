import { hz, wave } from '../handout/pcm.ts';
import type { Change } from './align.ts';

// Compare equal lengths on the common part of two timelines. B comes from
// a card-ready region snapped to tenths, the audio match to 20 ms. Correct
// for both rounding directions before splitting into five audition ranges.
export function pair(a: Int16Array, b: Int16Array, offset: number, part: number, change?: Change) {
  const shift = Math.round(offset * hz);
  const a0 = Math.max(0, -shift),
    b0 = Math.max(0, shift);
  const usable = Math.min(a.length - a0, b.length - b0);
  if (
    !Number.isSafeInteger(shift) ||
    !Number.isInteger(part) ||
    part < 0 ||
    part > 4 ||
    usable < 5 ||
    usable > 26 * hz
  )
    return;
  // Overlap prevents a syllable on a boundary from disappearing on both sides.
  const shoulder = Math.round(hz * 0.18);
  let start = Math.max(0, Math.floor((usable * part) / 5) - shoulder);
  let end = Math.min(usable, Math.floor((usable * (part + 1)) / 5) + shoulder);
  if (change) {
    const { first, last } = change;
    if (
      change.part !== part ||
      !Number.isInteger(first) ||
      !Number.isInteger(last) ||
      first < 0 ||
      first >= last ||
      last > usable
    )
      return;
    // A change may straddle the boundary between two parts. Keep its
    // complete extent and just enough speech for context on either side.
    const context = Math.min(Math.round(hz * 0.45), Math.round(usable * 0.06));
    start = Math.max(0, first - context);
    end = Math.min(usable, last + context);
  }
  const count = end - start,
    rest = Math.round(0.36 * hz);
  const wav = wave((count * 2 + rest) / hz);
  const samples = new Int16Array(wav.buffer, 44);
  samples.set(a.subarray(a0 + start, a0 + end));
  samples.set(b.subarray(b0 + start, b0 + end), count + rest);
  return {
    a: { from: (a0 + start) / hz, to: (a0 + end) / hz },
    b: { from: (b0 + start) / hz, to: (b0 + end) / hz },
    clip: new Blob([wav], { type: 'audio/wav' }),
    seconds: count / hz,
    secondAt: (count + rest) / hz,
  };
}
