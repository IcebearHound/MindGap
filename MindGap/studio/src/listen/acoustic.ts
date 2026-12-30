import { N as length, reverse, spectrum } from '../perception/fft.ts';

// 20 ms stride, 32 ms Hann windows at 16 kHz. Store changes in spectral
// energy, not the waveform. Local differences suppress steady gain and EQ.
const step = 320;
export const fps = 50;
const edges = [
  5, 7, 9, 11, 13, 16, 19, 22, 26, 30, 34, 38, 43, 48, 54, 60, 67, 74, 82, 91, 101, 112, 124, 137, 152,
];
export const bands = edges.length - 1;
const taper = Float32Array.from({ length }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (length - 1)));

export interface Print {
  n: number;
  signs: Uint32Array;
  contrast: Int8Array;
  db: Int8Array;
}

export function analyse(duration: number) {
  // A tenth like 4.4 s may multiply to 220.00000000000003. Count to the
  // nearest physical sample so a bookmark never gains an empty frame.
  const n = Math.ceil(Math.round(duration * 16000) / step);
  if (!Number.isSafeInteger(n) || n < 1 || n > fps * 60 * 180) throw Error('请使用 3 小时以内的录音。');
  const data: Print = {
    n,
    signs: new Uint32Array(n),
    contrast: new Int8Array(n * bands),
    db: new Int8Array(n).fill(-120),
  };
  const re = new Float32Array(length),
    im = new Float32Array(length),
    window = new Float32Array(length);
  const previous = new Float32Array(bands * 3),
    delta = new Float32Array(bands);
  let frame = 0,
    used = 0,
    seen = 0;
  function transform() {
    let energy = 0;
    for (let i = 0; i < length; i++) {
      const v = window[i];
      energy += v * v;
      re[reverse[i]] = v * taper[i];
    }
    im.fill(0);
    spectrum(re, im);
    data.db[frame] = Math.round(10 * Math.log10(1e-12 + energy / length));
    const slot = (frame % 3) * bands;
    let mean = 0;
    for (let i = 0; i < bands; i++) {
      let e = 0;
      for (let b = edges[i]; b < edges[i + 1]; b++) e += re[b];
      const level = Math.log(1e-8 + e / (edges[i + 1] - edges[i]));
      mean += delta[i] = Math.max(-6, Math.min(6, level - previous[slot + i]));
      previous[slot + i] = level;
    }
    mean /= bands;
    if (++seen <= 3 || energy < 1e-7) return;
    let bits = 0,
      power = 0;
    for (let i = 0; i < bands; i++) {
      // Keep a little common amplitude motion to distinguish speech onsets.
      const x = delta[i] - 0.65 * mean;
      if (x > 0) bits |= 1 << i;
      if (i < 8 && delta[3 * i] > delta[3 * i + 2]) bits |= 1 << (24 + i);
      delta[i] = x;
      power += x * x;
    }
    if (power < 1.2) return;
    data.signs[frame] = bits;
    const norm = 120 / Math.sqrt(power);
    for (let i = 0; i < bands; i++) data.contrast[frame * bands + i] = Math.round(delta[i] * norm);
  }
  function push(samples: Float32Array, time: number) {
    if (!Number.isFinite(time) || time < 0) throw Error('录音时间无效。');
    const start = Math.round(time * 16000);
    if (Math.abs(start - (frame * step + used)) > 1) {
      frame = Math.ceil(start / step);
      used = seen = 0;
    }
    let pos = used === 0 ? Math.max(0, frame * step - start) : 0;
    while (pos < samples.length && frame < n) {
      const take = Math.min(length - used, samples.length - pos);
      window.set(samples.subarray(pos, pos + take), used);
      used += take;
      pos += take;
      if (used === length) {
        transform();
        frame++;
        window.copyWithin(0, step);
        used -= step;
      }
    }
  }
  return { push, data };
}

export function ones(x: number) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export interface Peak {
  frame: number;
  score: number;
  groups: number;
  review?: number;
}

export function anchors(clip: Print) {
  // Pick distinct, audible probes distributed across the query.
  const probe: number[] = [];
  const levels = clip.db.slice().sort();
  const low = levels[Math.floor(0.15 * clip.n)],
    high = levels[Math.floor(0.92 * clip.n)];
  const threshold = Math.max(-85, high - 29, Math.min(high - 9, low + 5));
  for (let t = 4; t < clip.n - 1; t++) if (clip.signs[t] && clip.db[t] > threshold) probe.push(t);
  if (probe.length < Math.max(45, clip.n * 0.17) || new Set(probe.map((t) => clip.signs[t])).size < 24)
    return [];
  return probe;
}

export function centers(scores: Float32Array) {
  const picks: number[] = [];
  for (let t = 0; t < scores.length; t++) {
    if (scores[t] < 0.065 || (t > 0 && scores[t - 1] >= scores[t]) || scores[t + 1] > scores[t]) continue;
    if (picks.length === 48 && scores[picks[47]] >= scores[t]) continue;
    let i = picks.length;
    while (i && scores[picks[i - 1]] < scores[t]) {
      picks[i] = picks[i - 1];
      i--;
    }
    picks[i] = t;
    if (picks.length > 48) picks.pop();
  }
  return picks;
}
export function search(full: Print, clip: Print) {
  const probe = anchors(clip);
  if (!probe.length) return { quiet: true, peaks: [] as Peak[] };
  const count = Math.min(56, probe.length);
  const idx = Array.from({ length: count }, (_, i) => probe[Math.floor(((i + 0.5) * probe.length) / count)]);
  const scores = new Float32Array(Math.max(0, full.n - clip.n + 1));
  for (let t = 0; t < scores.length; t++) {
    let total = 0;
    for (let p = 0; p < count; p++) {
      const i = idx[p],
        x = full.signs[t + i];
      if (x) total += 16 - ones(x ^ clip.signs[i]);
    }
    scores[t] = total / (16 * count);
  }
  const picks = centers(scores);
  const peaks: Peak[] = [];
  for (const center of picks) {
    for (let shift = -1; shift <= 1; shift++) {
      const t = center + shift;
      if (t < 0 || t >= scores.length) continue;

      let total = 0;
      for (let i = 0; i < probe.length; i++) {
        const q = probe[i] * bands,
          x = t * bands + q;
        let dot = 0;
        for (let b = 0; b < bands; b++) dot += full.contrast[x + b] * clip.contrast[q + b];
        total += dot;
      }
      const norm = 1 / (120 * 120 * probe.length);
      peaks.push({ frame: t, score: total * norm, groups: 0 });
    }
  }
  peaks.sort((a, b) => b.score - a.score);
  const out: Peak[] = [];
  for (const p of peaks) {
    if (out.every((x) => Math.abs(x.frame - p.frame) > fps * 0.4)) out.push(p);
    if (out.length === 5) break;
  }
  return { quiet: false, peaks: out };
}

// Delta features need a warm-up. A recording spliced into a pause can
// otherwise appear to contain an onset that was actually cut away.
// Require both 80 ms of near-digital silence and two consecutive strong
// frames in the other signal. Skip the trailing incomplete FFT window.
function cutEdge(a: Print, b: Print, i: number, j: number, step: number, strong: number) {
  let run = 0,
    longest = 0;
  for (let k = 0; k < 4; k++) {
    if (a.db[i + k * step] > -84) return false;
    run = b.db[j + k * step] >= strong ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return longest >= 2;
}

// Recheck in both directions on the original timeline. A loud source cannot
// explain a quiet query (and vice versa). Equal-time bins avoid losing a
// mismatched head or tail when a pile of confident features wins the vote.
function checkSpan(full: Print, clip: Print, offset: number) {
  const n = clip.n;
  const levels = (p: Print, at: number) => {
    const sorted = p.db.slice(at, at + n).sort();
    const top = sorted[Math.floor(0.94 * n)];
    const base = sorted[Math.floor(0.14 * n)];
    return {
      gate: Math.max(-90, top - Math.min(25, Math.max(6, (top - base) * 0.75))),
      strong: Math.max(-55, top - 12),
    };
  };
  const { gate: ct, strong: cs } = levels(clip, 0),
    { gate: ft, strong: fs } = levels(full, offset);
  for (const step of [1, -1]) {
    const i = step === 1 ? 0 : n - 2;
    if (cutEdge(full, clip, offset + i, i, step, cs) || cutEdge(clip, full, i, offset + i, step, fs))
      return { supported: 0, conflict: true, share: 0, review: undefined };
  }
  const total = [0, 0, 0, 0, 0],
    hits = [0, 0, 0, 0, 0];
  // Also check bins straddling each boundary. Otherwise half a changed
  // phrase in either bin can be hidden by two strong neighbours.
  const between = [0, 0, 0, 0],
    across = [0, 0, 0, 0];
  // A very local mismatch can fall inside an otherwise strong match. Only
  // suggest a region to audition. Never use this to choose the candidate,
  // infer different words, or promote an otherwise unsupported match.
  const mismatch = new Uint8Array(n);
  let good = 0,
    audible = 0;
  for (let i = 4; i < n - 2; i++) {
    const source = offset + i;
    const a = clip.db[i] > ct,
      b = full.db[source] > ft;
    if (!a && !b) continue;
    const k = Math.floor((5 * i) / n);
    let dot = 0;
    if (a && b)
      for (let f = 0; f < bands; f++) dot += clip.contrast[i * bands + f] * full.contrast[source * bands + f];
    const weight = a && b ? 1 : 0.52;
    const bridge = Math.floor((5 * i) / n - 0.5);
    if (bridge >= 0 && bridge < 4) {
      across[bridge] += weight;
      if (dot > 4608) between[bridge]++;
    }
    total[k] += weight;
    audible += weight;
    if (dot > 4608) {
      hits[k]++;
      good++;
    } else mismatch[i] = 1;
  }
  const supported = hits.filter((v, i) => v >= Math.max(3, 0.47 * total[i])).length;
  const conflict =
    hits.some((v, i) => total[i] >= Math.max(4, n * 0.023) && v < 0.4 * total[i]) ||
    between.some((v, i) => across[i] >= Math.max(6, n * 0.036) && v < 0.41 * across[i]);
  const share = good / Math.max(1, audible);
  // Flag at least 6 divergent frames in 160 ms, only in strong matches.
  // Silence on both sides contributes nothing. A brief pause present only
  // on one side is worth checking just as much as a different sound.
  let review: number | undefined,
    peak = 5,
    sum = 0;
  if (share >= 0.89)
    for (let i = 4; i < n - 2; i++) {
      sum += mismatch[i] - (mismatch[i - 8] ?? 0);
      if (sum > peak && i >= 11) {
        peak = sum;
        review = Math.floor(((i - 3.5) * 5) / n);
      }
    }
  return { supported, conflict, share, review };
}
// Require agreement across the snippet. A single loud onset, a gap or a few
// coinciding frames must not suggest a position in an unrelated recording.
export type Decision = 'quiet' | 'missing' | 'multiple' | 'found';
export function judge(full: Print, clip: Print): { kind: Decision; peaks: Peak[] } {
  const { quiet, peaks } = search(full, clip);
  const plausible = peaks.filter((p) => {
    // A three-second query leaves little context to distinguish repeated
    // fragments. Require stronger local support through the first four seconds.
    if (p.score < (clip.n < 4 * fps ? 0.7 : 0.4)) return false;
    const q = checkSpan(full, clip, p.frame);
    p.groups = q.supported;
    if (q.review !== undefined) p.review = q.review;
    return !q.conflict && q.supported >= 3 && q.share > 0.61;
  });
  if (!plausible.length) return { kind: quiet ? 'quiet' : 'missing', peaks: [] };
  const best = plausible[0];
  if (peaks[0].score > best.score + 0.025) return { kind: 'missing', peaks: [] };
  const choices = plausible.filter((p) => p.score >= best.score - 0.15 || p.score >= 0.64);
  if (choices.length > 1) return { kind: 'multiple', peaks: choices };
  if (best.score < 0.435) return { kind: 'missing', peaks: [] };
  return { kind: 'found', peaks: [best] };
}
