import { frameCandidates, type Candidate, type Raster } from './autoFrame.ts';
import { pixels, valid, type Quad, type Point } from './geometry.ts';

type Line = {
  slope: number;
  mid: number;
  intercept: number;
  support: Uint16Array;
  energy: Uint16Array;
};
type Peak = { slope: number; mid: number; votes: number };
const steps = 40,
  scale = 64,
  maxLines = 12;

// Both families are measured in local coordinates: x along the side,
// y normal to it. A ridge lies between pixels y-1 and y.
function ridges({ width: w, height: h, data }: Raster, vertical: boolean, weak: boolean) {
  const span = vertical ? h : w,
    depth = vertical ? w : h;
  const jump = vertical ? 4 : 4 * w;
  const ridges = new Uint8Array(span * depth);
  const profile = new Uint8Array(depth);
  const offset = Math.ceil(span / 4);
  const pitch = 2 * offset + Math.ceil(depth / 2);
  const votes = new Uint16Array(pitch * (2 * steps + 1));
  for (let x = 0; x < span; x++) {
    for (let y = 2; y < depth - 1; y++) {
      const p = vertical ? 4 * (x * w + y) : 4 * (y * w + x);
      let d = 0;
      for (let c = p; c < p + 3; c++) {
        d = Math.max(
          d,
          Math.abs(data[c] - data[c - jump]),
          0.74 * Math.abs(data[c + jump] - data[c - 2 * jump]),
        );
      }
      profile[y] = d;
    }
    // Limit votes from a busy slide/room; keep *all* peaks for fitting.
    for (let start = 3; start < depth - 2; start += 14) {
      let best = 0;
      for (let y = start; y < Math.min(start + 14, depth - 2); y++) {
        if (profile[y] < (weak ? 9 : 21) || profile[y] <= profile[y - 1] || profile[y] < profile[y + 1])
          continue;
        ridges[x * depth + y] = profile[y];
        if (profile[y] > profile[best]) best = y;
      }
      if (!best) continue;
      const weight = Math.min(6, 1 + (profile[best] >> 4));
      const dx = (x + 0.5 - span / 2) / scale;
      for (let j = -steps; j <= steps; j++) {
        const bin = offset + Math.floor((best - j * dx) / 2);
        votes[(j + steps) * pitch + bin] += weight;
      }
    }
  }
  const peaks: Peak[] = [];
  for (let j = -steps; j <= steps; j++) {
    for (let y = 1; y < pitch - 1; y++) {
      const k = (j + steps) * pitch + y;
      const v = votes[k];
      if (v < 64 || v < votes[k - 1] || v <= votes[k + 1]) continue;
      if (j > -steps && v < Math.max(votes[k - pitch], votes[k - pitch - 1], votes[k - pitch + 1])) continue;
      if (j < steps && v <= Math.max(votes[k + pitch], votes[k + pitch - 1], votes[k + pitch + 1])) continue;
      peaks.push({ slope: j / scale, mid: 2 * (y - offset) + 1, votes: v });
    }
  }
  return { span, depth, ridges, peaks: peaks.sort((a, b) => b.votes - a.votes) };
}

function lines(image: Raster, vertical: boolean, weak: boolean) {
  const { span, depth, ridges: map, peaks } = ridges(image, vertical, weak);
  const result: Line[] = [];
  const near = (s: number, m: number) =>
    result.some((l) => Math.abs(l.mid - m) + (Math.abs(l.slope - s) * span) / 4 < 4.5);
  // The histogram only proposes lines. Refine the strongest distinct peaks
  // to sub-pixel slopes on actual ridges, trimming off-line votes.
  for (const peak of peaks.slice(0, 96)) {
    let { mid, slope } = peak;
    if (near(slope, mid)) continue;
    let count = 0;
    for (const radius of [3, 2]) {
      let n = 0,
        sx = 0,
        sy = 0,
        sxy = 0,
        sxx = 0;
      count = 0;
      for (let x = 0; x < span; x++) {
        const dx = x + 0.5 - span / 2,
          y = slope * dx + mid;
        let best = 0,
          value = 0;
        for (let j = Math.max(3, Math.ceil(y - radius)); j <= Math.min(depth - 3, y + radius); j++) {
          const v = Math.min(110, map[x * depth + j]) / (1 + 0.4 * Math.abs(j - y));
          if (v > value) {
            value = v;
            best = j;
          }
        }
        if (!value) continue;
        count++;
        n += value;
        sx += dx * value;
        sy += best * value;
        sxy += dx * best * value;
        sxx += dx * dx * value;
      }
      if (count < 30) break;
      slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
      mid = (sy - slope * sx) / n;
    }
    if (count < 30 || near(slope, mid)) continue;
    const intercept = mid - (slope * span) / 2;
    // Prefix sums let all trial intersections share the edge verification.
    const support = new Uint16Array(span + 1),
      energy = new Uint16Array(span + 1);
    for (let x = 0; x < span; x++) {
      const y = slope * (x + 0.5) + intercept;
      let v = 0;
      for (let j = Math.max(3, Math.ceil(y - 1.7)); j <= Math.min(depth - 3, y + 1.7); j++) {
        v = Math.max(v, map[x * depth + j]);
      }
      support[x + 1] = support[x] + Number(v > 0);
      energy[x + 1] = energy[x] + Math.min(110, 1.45 * v);
    }
    result.push({ mid, slope, intercept, support, energy });
    if (result.length >= (weak ? 16 : maxLines)) break;
  }
  return result.sort((a, b) => a.mid - b.mid);
}

function intersection(
  horizontal: Pick<Line, 'slope' | 'intercept'>,
  vertical: Pick<Line, 'slope' | 'intercept'>,
) {
  const x =
    (vertical.intercept + vertical.slope * horizontal.intercept) / (1 - horizontal.slope * vertical.slope);
  return { x, y: horizontal.slope * x + horizontal.intercept };
}

function support(line: Line, start: number, end: number, weak = false) {
  const lo = Math.round(start),
    hi = Math.round(end),
    n = hi - lo;
  if (n < 30 || lo < 3 || hi + 3 >= line.support.length) return 0;
  const outer = Math.round(n / 4);
  const endcap = Math.min(18, outer);
  const total = line.support[hi] - line.support[lo];
  const ends = Math.min(
    line.support[lo + endcap] - line.support[lo],
    line.support[hi] - line.support[hi - endcap],
  );
  if (
    total < 0.73 * n ||
    (ends < endcap * 0.5 && !(weak && total >= 0.84 * n)) ||
    line.support[lo + outer] - line.support[lo] < 0.47 * outer ||
    line.support[hi] - line.support[hi - outer] < 0.47 * outer
  )
    return 0;
  return (line.energy[hi] - line.energy[lo]) / n;
}

function passes(line: Line, x: number, direction: number) {
  const a = Math.round(x) + 5 * direction,
    b = a + direction * 9;
  if (b < 0 || b >= line.support.length) return false;
  return (line.support[b] - line.support[a]) * direction >= 7;
}

const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// Weak colour steps can carry on into the body under a high contrast
// heading even when the individual ridge pixels are too faint to vote.
function carriesOn({ width: w, height: h, data }: Raster, a: Point, b: Point) {
  const d = length(a, b),
    x = (b.x - a.x) / d,
    y = (b.y - a.y) / d;
  const sum = [0, 0, 0];
  for (let j = 9; j <= 21; j += 2) {
    const u = b.x + x * j,
      v = b.y + y * j;
    if (u < 4 || u >= w - 4 || v < 4 || v >= h - 4) return false;
    const p = 4 * (Math.floor(u - 3 * y) + Math.floor(v + 3 * x) * w);
    const q = 4 * (Math.floor(u + 3 * y) + Math.floor(v - 3 * x) * w);
    for (let c = 0; c < 3; c++) sum[c] += Math.max(-32, Math.min(32, data[p + c] - data[q + c]));
  }
  return sum.some((v) => Math.abs(v) >= 7 * 18);
}

export function clipped(image: Raster, q: Point[]) {
  return q.some(
    (p, i) => carriesOn(image, q[(i + 3) % 4], p) && carriesOn(image, q[(i + 2) % 4], q[(i + 1) % 4]),
  );
}

// In a noisy room a faint edge can spuriously extend into a wall seam.
// Check for a consistent step (or narrow bezel) across *each quarter* of
// the finished sides. Averaging signed changes cancels random gradients.
export function supportedBoundary(image: Raster, points: Quad) {
  const { width: w, height: h, data } = image;
  const q = pixels(points, image);
  return q.every((a, i) => {
    const b = q[(i + 1) % 4],
      d = length(a, b),
      nx = (a.y - b.y) / d,
      ny = (b.x - a.x) / d;
    for (let k = 0; k < 4; k++) {
      const change = [0, 0, 0],
        ridge = [0, 0, 0];
      let count = 0;
      for (let j = 0; j < 16; j++) {
        const s = 0.035 + (0.93 * (k + (j + 0.5) / 16)) / 4;
        const x = a.x + (b.x - a.x) * s,
          y = a.y + (b.y - a.y) * s;
        if (x < 4 || y < 4 || x >= w - 4 || y >= h - 4) continue;
        const at = (t: number) => 4 * (Math.floor(x + nx * t) + w * Math.floor(y + ny * t));
        for (let c = 0; c < 3; c++) {
          const inside = (data[at(1) + c] + data[at(2) + c] + data[at(3) + c]) / 3;
          const outside = (data[at(-1) + c] + data[at(-2) + c] + data[at(-3) + c]) / 3;
          change[c] += inside - outside;
          ridge[c] += (inside + outside) / 2 - data[at(0) + c];
        }
        count++;
      }
      if (count < 8 || Math.max(...change.map(Math.abs), ...ridge.map(Math.abs)) < count * 5) return false;
    }
    return true;
  });
}

function outlines(image: Raster, weak = false) {
  const { width: w, height: h } = image;
  const horizontal = lines(image, false, weak);
  if (horizontal.length < 2) return [];
  const vertical = lines(image, true, weak);
  const proposals: Candidate[] = [];
  for (const t of horizontal)
    for (const b of horizontal) {
      if (b.mid - t.mid < 24) continue;
      for (const l of vertical) {
        const tl = intersection(t, l),
          bl = intersection(b, l);
        const left = support(l, tl.y, bl.y, weak);
        if (!left) continue;
        for (const r of vertical) {
          if (r.mid - l.mid < 32) continue;
          const tr = intersection(t, r),
            br = intersection(b, r);
          const right = support(r, tr.y, br.y, weak);
          if (!right) continue;
          const top = support(t, tl.x, tr.x, weak),
            bottom = support(b, bl.x, br.x, weak);
          if (!top || !bottom) continue;
          // If both sides carry on past the apparent corners, this is often
          // a rule inside a table or a slide whose heading would be lost.
          const lt = passes(l, tl.y, -1),
            rt = passes(r, tr.y, -1);
          const lb = passes(l, bl.y, 1),
            rb = passes(r, br.y, 1);
          const tlx = passes(t, tl.x, -1),
            trx = passes(t, tr.x, 1);
          const blx = passes(b, bl.x, -1),
            brx = passes(b, br.x, 1);
          if (((lt || rb) && (rt || lb)) || ((tlx || brx) && (trx || blx))) continue;
          const ratio = (length(tl, tr) + length(bl, br)) / (length(tl, bl) + length(tr, br));
          const area = ((br.x - tl.x) * (bl.y - tr.y) - (br.y - tl.y) * (bl.x - tr.x)) / (2 * w * h);
          const energy = (top + right + left + bottom) / 4;
          if (
            weak
              ? area < 0.065 || ratio < 1 || ratio > 4.5 || energy < 14
              : area < 0.04 || ratio < 0.78 || ratio > 3.2 || energy < 40
          )
            continue;
          const q = [tl, tr, br, bl];
          if (clipped(image, q)) continue;
          const points = q.map(({ x, y }) => ({ x: x / w, y: y / h })) as Quad;
          if (valid(points, image)) proposals.push({ points, area, ratio, score: Math.sqrt(area) * energy });
        }
      }
    }
  return proposals.sort((a, b) => b.score - a.score);
}

// On a framed board the strongest edge is sometimes the outside of the
// bezel. Only move a side if a second, nearby line is supported all the
// way across it. Work in the same scan-line coordinates as the detector.
function innerSurface({ width: w, height: h, data }: Raster, candidate: Candidate) {
  const q = candidate.points.map((p) => ({ x: p.x * w, y: p.y * h }));
  const sides = q.map((p, i) => {
    const v = !!(i % 2),
      dir = i === 0 || i === 3 ? 1 : -1;
    const swap = (a: Point) => (v ? { x: a.y, y: a.x } : a);
    const a = swap(p),
      b = swap(q[(i + 1) % 4]),
      c = swap(q[(i + 2) % 4]),
      d = swap(q[(i + 3) % 4]);
    const slope = (b.y - a.y) / (b.x - a.x),
      intercept = a.y - slope * a.x;
    const limit = Math.min(14, 0.026 * Math.abs(c.y + d.y - a.y - b.y));
    const step = v ? 4 : 4 * w;
    let n = 0,
      x = 0,
      y = 0,
      xx = 0,
      xy = 0;
    const samples: Point[] = [];
    for (let t = 0; t < 36; t++) {
      const col = Math.floor(a.x + (b.x - a.x) * (0.08 + (t * 0.84) / 35));
      const y0 = slope * (col + 0.5) + intercept;
      let best = 0,
        strength = 23;
      for (let row = Math.round(y0) + 2 * dir; (row - y0) * dir <= limit; row += dir) {
        const k = v ? 4 * (row + w * col) : 4 * (col + w * row);
        let v0 = 0;
        for (let j = k; j < k + 3; j++)
          v0 = Math.max(
            v0,
            Math.abs(data[j] - data[j - step]),
            0.66 * Math.abs(data[j + step] - data[j - 2 * step]),
          );
        if (v0 > strength) {
          strength = v0;
          best = row;
        }
      }
      if (!best) continue;
      n++;
      const ix = col + 0.5;
      x += ix;
      y += best;
      xx += ix * ix;
      xy += ix * best;
      samples.push({ x: ix, y: best });
    }
    if (n >= 26) {
      const m = (n * xy - x * y) / (n * xx - x * x),
        o = (y - m * x) / n;
      const aligned = samples.filter((p) => Math.abs(p.x * m + o - p.y) < 1.35);
      if (
        aligned.length >= 25 &&
        Math.abs(m - slope) < 0.05 &&
        Math.abs(((m - slope) * x) / n + o - intercept) > 2.6
      )
        return { slope: m, intercept: o };
    }
    return { slope, intercept };
  });
  const [t, r, b, l] = sides;
  const points = [intersection(t, l), intersection(t, r), intersection(b, r), intersection(b, l)].map(
    (p) => ({ x: p.x / w, y: p.y / h }),
  ) as Quad;
  return valid(points, { width: w, height: h }) ? points : candidate.points;
}

export function isThumbnail(image: Raster) {
  const { width: w, height: h } = image;
  return (
    Number.isInteger(w) &&
    Number.isInteger(h) &&
    Math.min(w, h) >= 64 &&
    Math.max(w, h) <= 512 &&
    w * h <= 160000 &&
    image.data.length === 4 * w * h
  );
}

export function boardCandidates(image: Raster, manual = frameCandidates(image), weak = false): Candidate[] {
  if (!isThumbnail(image)) return [];
  const { width: w, height: h } = image;
  const found = manual
    .filter(
      (c) =>
        !clipped(
          image,
          c.points.map((p) => ({ x: p.x * w, y: p.y * h })),
        ),
    )
    .map((c) => ({ ...c }));
  for (const c of outlines(image, weak)) {
    if (
      found.some((other) =>
        c.points.every((p, i) => {
          const q = other.points[i];
          return Math.hypot((p.x - q.x) * w, (p.y - q.y) * h) < Math.max(7, 0.12 * Math.sqrt(c.area * w * h));
        }),
      )
    )
      continue;
    found.push(c);
    if (found.length >= 8) break;
  }
  for (const c of found) {
    if (
      found.some(
        (o) =>
          o.area > 1.35 * c.area &&
          o.points.every((a, i) => {
            const b = o.points[(i + 1) % 4];
            return c.points.every((p) => (b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x));
          }),
      )
    )
      c.enclosed = true;
  }
  for (const item of found) item.points = innerSurface(image, item);
  return found.sort((a, b) => b.score - a.score);
}
