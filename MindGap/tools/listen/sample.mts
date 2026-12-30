import { analyse } from '../../studio/src/listen/acoustic.ts';
import { pcmSamples, testSignal } from '../../studio/src/listen/clip.ts';
import { append, hz, wave } from '../../studio/src/handout/pcm.ts';

export function profile(pcm: Int16Array) {
  const signal = analyse(pcm.length / hz);
  for (let i = 0; i < pcm.length; i += hz) {
    signal.push(
      Float32Array.from(pcm.subarray(i, i + hz), (x) => x / 32768),
      i / hz,
    );
  }
  return signal.data;
}

/** Only the fixed, synthetic example published with the client. */
export async function example(wav: Buffer) {
  if (
    wav.toString('ascii', 0, 4) !== 'RIFF' ||
    wav.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
    wav.readUInt16LE(20) !== 1 ||
    wav.readUInt16LE(22) !== 1 ||
    wav.readUInt32LE(24) !== 22050 ||
    wav.readUInt16LE(34) !== 16 ||
    wav.toString('ascii', 36, 40) !== 'data' ||
    wav.readUInt32LE(40) !== wav.length - 44
  )
    throw Error('请核对示例录音。');
  const samples = new Int16Array(wav.buffer, wav.byteOffset + 44, (wav.length - 44) / 2);
  const duration = samples.length / 22050;
  const output = wave(duration);
  append(
    output,
    { from: 0, to: duration, at: 0 },
    0,
    22050,
    Float32Array.from(samples, (x) => x / 32768),
  );
  const track = pcmSamples(output.buffer);
  const phrase = track.slice(33 * hz, 39.4 * hz);
  const noisy = pcmSamples(await testSignal(phrase).arrayBuffer());
  return { track, phrase, noisy };
}
