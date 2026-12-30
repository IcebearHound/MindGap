import {
  analyse,
  anchors,
  centers,
  bands,
  ones,
  fps,
  type Decision,
  type Peak,
  type Print,
} from './acoustic.ts';
import { bins, width, pack, readBookmark, rhythm, follows, type Bookmark, type Point } from './bookmark.ts';

const short = '这段声音变化太少，请选取有连续讲话的片段。';
export function summarize(clip: Print, ticks: number) {
  if (!Number.isSafeInteger(ticks) || ticks < 30 || ticks > 260 || ticks * 5 !== clip.n)
    throw Error('请选取 3 到 26 秒，再生成声音书签。');
  const probes: Point[] = [];
  for (const frame of anchors(clip)) {
    let mask = 0;
    for (const b of bins) if (Math.abs(clip.contrast[frame * bands + b]) >= 15) mask |= 1 << b;
    if (ones(mask) >= 4) probes.push({ frame, mask, signs: clip.signs[frame] & mask });
  }
  if (probes.length < width) throw Error(short);
  const points = Array.from(
    { length: width },
    (_, i) => probes[Math.floor(((i + 0.5) * probes.length) / width)],
  );
  const counts = [0, 0, 0, 0, 0];
  for (const p of points) counts[Math.floor(p.frame / ticks)]++;
  if (counts.filter((v) => v >= 3).length < 3) throw Error(short);
  const code = pack({ ticks, points, rhythm: rhythm(clip.db) });
  try {
    readBookmark(code);
  } catch {
    throw Error(short);
  }
  return code;
}

export function bookmark(pcm: Int16Array) {
  const profile = analyse(pcm.length / 16000);
  profile.push(
    Float32Array.from(pcm, (x) => x / 32768),
    0,
  );
  return summarize(profile.data, pcm.length / 1600);
}

// A high edge rhythm bit alone is sensitive to rounding and background
// noise. Reject the edge only when it is silent over an entire cell and
// the nearest spectral probe also disagrees.
function clippedCell(expected: string, data: Int8Array, tail: boolean) {
  const loud = tail ? parseInt(expected[15], 32) & 1 : parseInt(expected[0], 32) & 16;
  if (!loud) return false;
  const size = data.length / 80;
  const edge = tail ? data.subarray(Math.floor(data.length - size), -1) : data.subarray(0, Math.floor(size));
  return edge.length >= 3 && edge.every((db) => db <= -84);
}

// Ternary projections keep strong increases and decreases. Compare the
// surviving signs in one pass, then verify the local spectral agreement of
// each proposed interval against the full 24-band contrast in memory.
export function compareMark(full: Print, mark: Bookmark) {
  const { ticks, points } = mark;
  const offsets = Uint16Array.from(points, (p) => p.frame);
  const mask = Uint32Array.from(points, (p) => p.mask);
  const signs = Uint32Array.from(points, (p) => p.signs);
  const count = Uint8Array.from(points, (p) => ones(p.mask));
  const bits = count.reduce((a, b) => a + b, 0);
  const scores = new Float32Array(Math.max(0, full.n - ticks * 5 + 1));
  for (let t = 0; t < scores.length; t++) {
    let total = 0;
    for (let i = 0; i < width; i++) {
      const x = full.signs[t + offsets[i]];
      if (x) total += count[i] - 2 * ones((x ^ signs[i]) & mask[i]);
    }
    scores[t] = total / bits;
  }
  const matches: Peak[] = [];
  let strongest = 0;
  for (const center of centers(scores)) {
    for (let t = center - 1; t <= center + 1; t++) {
      if (t < 0 || t >= scores.length) continue;
      const hits = [0, 0, 0, 0, 0],
        totals = [0, 0, 0, 0, 0];
      let total = 0,
        agree = 0,
        disagree = 0,
        run = 0,
        bad = false;
      const grouped = [0, 0, 0, 0, 0];
      const windows = [0, 0, 0, 0];
      for (let i = 0; i < width; i++) {
        const x = (t + offsets[i]) * bands;
        let dot = 0;
        for (const b of bins) {
          if (mask[i] & (1 << b)) dot += signs[i] & (1 << b) ? full.contrast[x + b] : -full.contrast[x + b];
        }
        const value = dot / (120 * Math.sqrt(count[i]));
        const g = Math.floor(offsets[i] / ticks);
        totals[g]++;
        grouped[g] += value;
        windows[Math.floor(i / 10)] += value;
        if (value < 0.1) disagree++;
        run = value < 0.24 ? run + 1 : 0;
        if (run >= 4) bad = true;
        if (
          value < 0.24 &&
          (i === 0 || i === width - 1) &&
          clippedCell(mark.rhythm, full.db.subarray(t, t + ticks * 5), i !== 0)
        )
          bad = true;
        if (value > 0.26) {
          hits[g]++;
          agree++;
        }
        total += value;
      }
      const groups = hits.filter((h, g) => h >= Math.max(2, 0.52 * totals[g])).length;
      const conflict =
        hits.some((h, g) => totals[g] >= 3 && (h < 0.45 * totals[g] || grouped[g] < 0.25 * totals[g])) ||
        windows.some((sum) => sum < 2.7) ||
        disagree > 4 ||
        bad;
      const score = total / width;
      strongest = Math.max(strongest, score);
      if (
        !conflict &&
        (ticks >= 40 || score >= 0.61) &&
        groups >= 3 &&
        agree >= width * 0.75 &&
        follows(mark.rhythm, full.db.subarray(t, t + ticks * 5))
      )
        matches.push({ frame: t, score, groups });
    }
  }
  matches.sort((a, b) => b.score - a.score);
  // Never silently promote a weaker match when the strongest is inconsistent.
  if (matches.length && strongest > matches[0].score + 0.025) return [];
  const peaks: Peak[] = [];
  for (const m of matches) {
    if (peaks.every((p) => Math.abs(p.frame - m.frame) > fps * 0.4)) peaks.push(m);
    if (peaks.length === 5) break;
  }
  return peaks;
}

export function findBookmark(full: Print, mark: Bookmark): { kind: Decision; peaks: Peak[] } {
  const candidates = compareMark(full, mark);
  const best = candidates[0];
  if (!best || best.score < 0.45) return { kind: 'missing', peaks: [] };
  const peaks = candidates.filter(
    (c) => c.score >= 0.428 && (c.score >= best.score - 0.13 || c.score > 0.46),
  );
  return { kind: peaks.length > 1 ? 'multiple' : 'found', peaks };
}
