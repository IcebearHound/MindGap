// Measure the actual decoded sample. A peak doesn't establish that the
// speaker was audible: the review step is always a manual listening check.
export function samplePeaks(input: Float32Array) {
  const bars = 40;
  if (input.length < bars) return;
  const peaks = Array<number>(bars).fill(0);
  let hot = 0;
  for (let i = 0; i < input.length; i++) {
    const sample = Math.abs(input[i]);
    if (!Number.isFinite(sample)) return;
    if (sample >= 0.985) hot++;
    const bar = Math.floor((i * bars) / input.length);
    peaks[bar] = Math.max(peaks[bar], Math.min(1, sample));
  }
  const level = Math.max(...peaks) < 0.001 ? 'quiet' : hot / input.length >= 0.005 ? 'high' : 'other';
  return { level, peaks } as const;
}
