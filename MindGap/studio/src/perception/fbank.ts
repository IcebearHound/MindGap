import { N, reverse, spectrum } from './fft.ts';
// Icefall's input is a matrix of Kaldi-style 80-bin log mel powers. The
// model consumes samples in [-1, 1], with dither disabled, no CMVN.
const windowSize = 400,
  hop = 160,
  bands = 80;
const windowFn = Float32Array.from(
  { length: windowSize },
  (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (windowSize - 1))) ** 0.85,
);
const mel = (hz: number) => 1127 * Math.log1p(hz / 700);
const filters = Array.from({ length: bands }, (_, i) => {
  const step = (mel(7600) - mel(20)) / (bands + 1);
  const center = mel(20) + (i + 1) * step;
  const weights: number[] = [];
  let first = 0;
  for (let k = 0; k < N / 2; k++) {
    const w = 1 - Math.abs(mel((k * 16000) / N) - center) / step;
    if (w <= 0) continue;
    if (!weights.length) first = k;
    weights.push(w);
  }
  return { first, weights };
});

export function features(pcm: Float32Array) {
  const frames = Math.floor((pcm.length + hop / 2) / hop);
  const result = new Float32Array(frames * bands);
  const re = new Float32Array(N),
    im = new Float32Array(N);
  const frame = new Float32Array(windowSize);
  for (let f = 0; f < frames; f++) {
    const start = f * hop + (hop - windowSize) / 2;
    let mean = 0;
    for (let i = 0; i < windowSize; i++) {
      const j = start + i;
      const pos = j < 0 ? -j - 1 : j >= pcm.length ? pcm.length * 2 - j - 1 : j;
      mean += frame[i] = pcm[pos] || 0;
    }
    mean /= windowSize;
    re.fill(0);
    im.fill(0);
    let prev = frame[0] - mean;
    for (let i = 0; i < windowSize; i++) {
      const v = frame[i] - mean;
      re[reverse[i]] = (v - 0.97 * prev) * windowFn[i];
      prev = v;
    }
    spectrum(re, im);
    for (let i = 0; i < bands; i++) {
      const { first, weights } = filters[i];
      let power = 0;
      for (let k = 0; k < weights.length; k++) power += re[first + k] * weights[k];
      result[f * bands + i] = Math.log(Math.max(1.1920928955078125e-7, power));
    }
  }
  return result;
}
