import { limit } from './limits.ts';
import type { Interval } from './plan.ts';

export const hz = 16000;
export function wave(duration: number) {
  const frames = Math.round(duration * hz);
  if (!Number.isSafeInteger(frames) || frames < 1 || frames > limit.seconds * hz)
    throw Error('原声片段时长异常。');
  const bytes = new ArrayBuffer(44 + frames * 2);
  const d = new DataView(bytes);
  function tag(offset: number, value: string) {
    for (let i = 0; i < value.length; i++) d.setUint8(offset + i, value.charCodeAt(i));
  }
  tag(0, 'RIFF');
  d.setUint32(4, bytes.byteLength - 8, true);
  tag(8, 'WAVEfmt ');
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 1, true);
  d.setUint32(24, hz, true);
  d.setUint32(28, hz * 2, true);
  d.setUint16(32, 2, true);
  d.setUint16(34, 16, true);
  tag(36, 'data');
  d.setUint32(40, frames * 2, true);
  return d;
}

/** Decode may return the entire packet straddling a boundary. Clip to the
 * half-open source interval before mixing/resampling. Every destination
 * offset is absolute so per-packet rounding does not drift over time. */
export function append(d: DataView, clip: Interval, start: number, rate: number, mono: Float32Array) {
  // A clip may be decoded directly or selected inside a longer window.
  // Subtracting two large timestamps loses a few low bits. Snap only the
  // resulting floating-point uncertainty at an exact sample boundary, before
  // rounding in either direction. Preserve actual sub-sample offsets.
  const epsilon = 8 * Number.EPSILON * Math.max(1, Math.abs(start), clip.to);
  const sourceError = epsilon * rate;
  const first = Math.max(0, Math.ceil((clip.from - start) * rate - sourceError));
  const last = Math.min(mono.length, Math.ceil((clip.to - start) * rate - sourceError));
  if (last <= first) return 0;
  const offset = Math.round(clip.at * hz);
  const from = Math.max(0, Math.ceil((start - clip.from - epsilon) * hz));
  const to = Math.min(
    Math.round((clip.to - clip.from) * hz),
    Math.ceil((start + mono.length / rate - clip.from - epsilon) * hz),
  );
  const ratio = rate / hz;
  for (let i = from; i < to; i++) {
    const cursor = (clip.from - start) * rate + i * ratio + sourceError;
    const p = Math.min(last - 1, Math.max(first, Math.floor(cursor)));
    const q = Math.min(last, Math.max(p + 1, Math.floor(cursor + ratio)));
    let sum = 0;
    for (let j = p; j < q; j++) sum += mono[j];
    d.setInt16(44 + (offset + i) * 2, Math.round(Math.max(-1, Math.min(1, sum / (q - p))) * 32767), true);
  }
  return Math.max(0, to - from);
}
