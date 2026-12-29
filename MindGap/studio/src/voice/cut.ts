import { encode } from '../handout/media.ts';
import { limit } from '../handout/limits.ts';
import type { Selection } from '../core/voice.ts';

export async function extract(file: Blob, selection: Selection, signal: AbortSignal) {
  if (file.size > limit.audio) throw Error('原录音超过 300 MB，当前设备仅提供本机回听。');
  const from = selection.from / 10;
  const to = selection.to / 10;
  const length = selection.to - selection.from;
  if (to > selection.duration || !(from >= 0 && length >= 4 && length <= 260))
    throw Error('请重新选择播放范围。');
  return encode(
    { kind: 'audio', file, clips: [{ from, to, at: 0 }], duration: length / 10 },
    signal,
    () => {},
  );
}

// Only for the little-endian 16 kHz mono file made by the selection worker.
// Calculate loudness in each displayed column, not from the whole-lesson
// overview which may have only a handful of values in a short utterance.
export async function envelope(wav: Blob, bins = 96) {
  const d = new DataView(await wav.arrayBuffer(), 44);
  const samples = Math.floor(d.byteLength / 2);
  const bars: number[] = [];
  for (let i = 0; i < bins; i++) {
    const start = Math.floor((i * samples) / bins);
    const end = Math.floor(((i + 1) * samples) / bins);
    let power = 0;
    for (let j = start; j < end; j++) {
      const value = d.getInt16(2 * j, true);
      power += value * value;
    }
    bars.push(Math.round(Math.sqrt(power / Math.max(1, end - start))));
  }
  return bars;
}
