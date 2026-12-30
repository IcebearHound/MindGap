import { hz } from '../handout/pcm.ts';

// Indices in the shared part of A and B at 16 kHz. [first, last) excludes
// the extra speech we leave on either side for listening.
export interface Change {
  first: number;
  last: number;
  part: number;
}
export interface Alignment {
  offset: number;
  change?: Change;
}
const span = hz / 50;
const radius = Math.round(hz * 0.015);
const sections = 17;

function power(x: Int16Array, at: number) {
  let sum = 0;
  for (let i = at; i < at + span; i++) sum += x[i] * x[i];
  return sum;
}

// The first pass locates a candidate on a 20 ms grid. Use a few short,
// energetic windows spread throughout the phrase to refine that estimate.
// Stride the samples, not the lags: offsets are checked one sample at a time.
function refine(a: Int16Array, b: Int16Array, coarse: number) {
  const first = Math.max(0, -coarse) + radius;
  const last = Math.min(a.length, b.length - coarse) - radius;
  if (last - first < 2 * hz) return;
  const anchors = [];
  let peak = 0;
  for (let k = 0; k < sections; k++) {
    const left = first + Math.floor(((last - first) * k) / sections);
    const right = first + Math.floor(((last - first) * (k + 1)) / sections);
    let level = 0,
      pos = left;
    for (let j = left; j + span <= right; j += span) {
      const value = power(a, j);
      if (value > level) {
        pos = j;
        level = value;
      }
    }
    anchors.push({ pos, level });
    peak = Math.max(peak, level);
  }
  const floor = Math.max(span * 48 ** 2, peak * 0.004);
  const usable = anchors.filter((a) => a.level >= floor);
  if (usable.length < 5) return;
  let best = 0,
    shift = coarse;
  const support = new Float64Array(2 * radius + 1);
  for (let lag = coarse - radius; lag <= coarse + radius; lag++) {
    let score = 0;
    for (const { pos } of usable) {
      let aa = 0,
        ab = 0,
        bb = 0;
      for (let j = pos; j < pos + span; j += 5) {
        const x = a[j],
          y = b[j + lag];
        aa += x * x;
        bb += y * y;
        ab += x * y;
      }
      if (aa && bb) score += ab / Math.sqrt(aa * bb);
    }
    support[lag - coarse + radius] = Math.abs(score);
    if (Math.abs(score) > Math.abs(best)) {
      shift = lag;
      best = score;
    }
  }
  if (Math.abs(best) < usable.length * 0.62) return;
  // Repeating tones or competing delays do not give a reliable clock.
  for (let k = 0; k < support.length; k++)
    if (Math.abs(k + coarse - radius - shift) > 12 && support[k] > Math.abs(best) * 0.975) return;
  return { shift, polarity: Math.sign(best), floor };
}

// Find one short run, tolerating a single 20 ms gap. Ignore isolated
// transients. This is a cue to listen, never a judgement about words.
function strongest(weights: Float32Array): Change | undefined {
  let first = 0,
    last = 0,
    best = 2.35;
  for (let k = 0; k < weights.length; k++) {
    if (!weights[k]) continue;
    let at = k,
      total = weights[k],
      n = 1;
    while (at + 1 < weights.length && at - k < 38) {
      if (weights[at + 1]) at++;
      else if (at + 2 < weights.length && weights[at + 2]) at += 2;
      else break;
      total += weights[at];
      n++;
    }
    if (n >= 3 && total > best) {
      first = k;
      last = at + 1;
      best = total;
    }
  }
  if (last > first)
    return {
      first: first * span,
      last: last * span,
      part: Math.floor((2.5 * (first + last)) / weights.length),
    };
}

const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** Recheck only the selected candidate with both local waveforms available.
 * Input and output offsets are in seconds (B time minus A time). No audio
 * modification, new persistent index, or inference from a bookmark. */
export function align(a: Int16Array, b: Int16Array, offset: number): Alignment | undefined {
  if (!Number.isFinite(offset) || Math.abs(offset) > 0.5 || Math.max(a.length, b.length) > 26 * hz) return;
  const fit = refine(a, b, Math.round(offset * hz));
  if (!fit) return;
  const { shift, polarity, floor } = fit;
  const a0 = Math.max(0, -shift),
    b0 = Math.max(0, shift);
  const count = Math.floor(Math.min(a.length - a0, b.length - b0) / span);
  const aa = new Float64Array(count),
    bb = new Float64Array(count),
    ab = new Float64Array(count);
  const ratios: number[] = [],
    matches: number[] = [];
  for (let t = 0; t < count; t++) {
    const at = a0 + t * span;
    let xx = 0,
      xy = 0,
      yy = 0;
    for (let j = at; j < at + span; j++) {
      const x = a[j],
        y = b[j + shift];
      xx += x * x;
      xy += x * y;
      yy += y * y;
    }
    aa[t] = xx;
    bb[t] = yy;
    ab[t] = polarity * xy;
    if (xx > floor && yy > span * 32 ** 2) {
      const correlation = ab[t] / Math.sqrt(xx * yy);
      matches.push(correlation);
      if (correlation > 0.85) ratios.push(Math.sqrt(xx / yy));
    }
  }
  if (matches.length < 12 || ratios.length < 0.56 * matches.length) return;
  const result: Alignment = { offset: shift / hz };
  // Only localise a change if the rest is very similar. Estimate gain from
  // the shared voice; avoid turning different volume or quiet hiss into cues.
  if (median(matches) < 0.947) return result;
  const gain = median(ratios);
  const min = Math.max(floor * 0.6, span * 42 ** 2);
  const weights = new Float32Array(count);
  for (let t = 0; t < count; t++) {
    const energy = aa[t] + bb[t] * gain * gain;
    if (energy <= min) continue;
    const agreement = (2 * ab[t] * gain) / energy;
    if (agreement <= 0.48) {
      const weight = Math.max(0.1, Math.min(1, Math.log2(energy / min) * 0.45));
      weights[t] = weight * (1 - agreement);
    }
  }
  result.change = strongest(weights);
  return result;
}
