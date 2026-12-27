import type { Candidate, Raster, Suggestion } from './autoFrame.ts';
import { boardFeatures } from './boardFeatures.ts';
import { clipped, isThumbnail } from './boardCandidates.ts';
import { valid, pixels, type Point, type Quad } from './geometry.ts';
import { luminance, writing, scoreInk, type Mono, type WritingModel } from './boardWriting.ts';

type Edge = { slope: number; intercept: number; support: number };

// The first two limits are spans on the half-resolution plane; width,
// height and side are measured on the original thumbnail. Dark pixels,
// connected mass and quadrilateral area are fractions of their planes.
const standard = {
  spanX: 42,
  spanY: 14,
  width: 90,
  height: 34,
  side: 27,
  dark: 0.024,
  mass: 0.025,
  area: 0.034,
};
const distant = {
  spanX: 30,
  spanY: 12,
  width: 66,
  height: 29,
  side: 24,
  dark: 0.015,
  mass: 0.012,
  area: 0.016,
};
type Limits = typeof standard;

// An occluder can break a side, or push the outside contour beyond the
// real corner. Fit the dominant straight section, not its extreme point.
// Input is ordered along a side. Bound the number of trial pairs.
function robust(points: Point[], tolerance: number, minimum: number) {
  const n = points.length;
  if (n < minimum) return;
  let best = 0,
    m = 0,
    b = 0;
  for (const step of [Math.ceil(n * 0.32), Math.ceil(n * 0.55)])
    for (let i = 0; i + step < n; i++) {
      const p = points[i],
        q = points[i + step];
      const slope = (q.y - p.y) / (q.x - p.x);
      if (Math.abs(slope) > 0.82 || !Number.isFinite(slope)) continue;
      const intercept = p.y - p.x * slope;
      let score = 0;
      for (const a of points) score += Math.max(0, 1 - Math.abs(a.y - a.x * slope - intercept) / tolerance);
      if (score > best) {
        best = score;
        m = slope;
        b = intercept;
      }
    }
  let count = 0;
  for (const radius of [1.45 * tolerance, tolerance]) {
    let x = 0,
      y = 0,
      xx = 0,
      xy = 0;
    count = 0;
    for (const p of points) {
      if (Math.abs(p.y - m * p.x - b) > radius) continue;
      count++;
      x += p.x;
      y += p.y;
      xx += p.x * p.x;
      xy += p.x * p.y;
    }
    const denominator = count * xx - x * x;
    if (count < minimum || denominator <= 0) return;
    m = (count * xy - x * y) / denominator;
    b = (y - x * m) / count;
  }
  if (Math.abs(m) > 0.82) return;
  return { slope: m, intercept: b, support: count };
}

function cross(h: Edge, v: Edge) {
  const x = (v.intercept + v.slope * h.intercept) / (1 - v.slope * h.slope);
  return { x, y: h.slope * x + h.intercept };
}

function corners([top, right, bottom, left]: Edge[]): Quad {
  return [cross(top, left), cross(top, right), cross(bottom, right), cross(bottom, left)];
}

// For each dark connected region use its *envelope* in the four scan
// directions. The reduced plane uses 2x2 samples; its cell boundaries
// are even coordinates in the original thumbnail.
function envelope(front: Int16Array, lo: number, hi: number, end: boolean) {
  const samples: Point[] = [];
  for (let i = 0; i < 48; i++) {
    const x = lo + Math.floor(((hi - lo + 1) * (i + 0.5)) / 48);
    samples.push({ x: 2 * x + 1, y: 2 * (front[x] + Number(end)) });
  }
  return robust(samples, 3.2, 20);
}

function contour(region: Int32Array, w: number, h: number, min: Limits) {
  const left = new Int16Array(h).fill(w),
    right = new Int16Array(h);
  const top = new Int16Array(w).fill(h),
    bottom = new Int16Array(w);
  let x0 = w,
    x1 = 0,
    y0 = h,
    y1 = 0;
  for (const k of region) {
    const x = k % w,
      y = Math.floor(k / w);
    left[y] = Math.min(x, left[y]);
    right[y] = Math.max(x, right[y]);
    top[x] = Math.min(y, top[x]);
    bottom[x] = Math.max(y, bottom[x]);
    x0 = Math.min(x, x0);
    x1 = Math.max(x, x1);
    y0 = Math.min(y, y0);
    y1 = Math.max(y, y1);
  }
  if (x1 - x0 < min.spanX || y1 - y0 < min.spanY || region.length < (x1 - x0) * (y1 - y0) * 0.32) return;
  const t = envelope(top, x0, x1, false),
    b = envelope(bottom, x0, x1, true);
  const l = envelope(left, y0, y1, false),
    r = envelope(right, y0, y1, true);
  if (t && b && l && r) return corners([t, r, b, l]);
}

function shape({ width: w, height: h }: Mono, q: Quad, min = standard) {
  const [a, b, c, d] = q;
  if (q.some((p) => p.x < 2 || p.y < 2 || p.x > w - 2 || p.y > h - 2)) return;
  const width = (b.x - a.x + c.x - d.x) / 2,
    height = (c.y - b.y + d.y - a.y) / 2;
  if (width < min.width || height < min.height || Math.min(c.y - b.y, d.y - a.y) < min.side) return;
  const area = ((c.x - a.x) * (d.y - b.y) - (c.y - a.y) * (d.x - b.x)) / (2 * w * h);
  const ratio = width / height;
  if (area < min.area || area > 0.84 || ratio < 1.08 || ratio > 5.8) return;
  const points = q.map((p) => ({ x: p.x / w, y: p.y / h })) as Quad;
  if (!valid(points, { width: w, height: h })) return;
  return { area, ratio, points };
}

// Refit on the source gradient, allowing a short interrupted segment.
// Opposing polarities vote separately: an aluminium rim can be brighter
// than the wall, while a timber frame may be darker than the board.
function refit(image: Mono, a: Point, b: Point, vertical: boolean) {
  const { width: w, height: h, values } = image;
  const x0 = vertical ? a.y : a.x,
    x1 = vertical ? b.y : b.x;
  const y0 = vertical ? a.x : a.y,
    y1 = vertical ? b.x : b.y;
  const depth = vertical ? w : h,
    stride = vertical ? 1 : w;
  const slope = (y1 - y0) / (x1 - x0);
  if (Math.abs(slope) > 0.82) return;
  const count = 48;
  const best: Point[][] = [[], []];
  for (let i = 0; i < count; i++) {
    const x = Math.floor(x0 + (x1 - x0) * (0.03 + (0.94 * (i + 0.5)) / count));
    const center = y0 + slope * (x + 0.5 - x0);
    const value = [0, 0],
      offset = [0, 0];
    for (let y = Math.max(2, Math.ceil(center - 5)); y <= Math.min(depth - 2, center + 5); y++) {
      const p = vertical ? x * w + y : y * w + x;
      const delta = (values[p] + values[p + stride] - values[p - stride] - values[p - 2 * stride]) * 0.5;
      if (Math.abs(delta) < 11) continue;
      const sign = Number(delta > 0),
        score = Math.min(Math.abs(delta), 82) / (1 + Math.abs(y - center) * 0.38);
      if (score > value[sign]) {
        value[sign] = score;
        offset[sign] = y;
      }
    }
    for (let k = 0; k < 2; k++) if (value[k]) best[k].push({ x: x + 0.5, y: offset[k] });
  }
  let winner: Edge | undefined;
  for (const samples of best) {
    const found = robust(samples, 1.65, 28);
    if (!found || Math.abs(found.slope - slope) > 0.14) continue;
    if (!winner || found.support > winner.support) winner = found;
  }
  return winner;
}

function refine(image: Mono, seed: Quad, min: Limits) {
  if (!shape(image, seed, min)) return;
  const sides: Edge[] = [];
  for (let k = 0; k < 4; k++) {
    const side = refit(image, seed[k], seed[(k + 1) % 4], !!(k % 2));
    if (!side) return;
    sides.push(side);
  }
  const q = corners(sides);
  const proposal = shape(image, q, min);
  if (!proposal) return;
  const support = sides.reduce((s, line) => s + line.support, 0) / (4 * 48);
  if (support < 0.76) return;
  return { ...proposal, score: support };
}

function distinct(a: Candidate, b: Candidate, image: Mono) {
  const { width: w, height: h } = image;
  const limit = Math.max(7, 0.085 * Math.sqrt(w * h * Math.max(a.area, b.area)));
  return a.points.some((p, i) => Math.hypot((p.x - b.points[i].x) * w, (p.y - b.points[i].y) * h) > limit);
}

// The strongest lines in a classroom need not be on the board. Sweep a
// few exposure levels looking for broad connected dark surfaces instead
// of taking every pair of lines in the room as possible corners.
function slateCandidates(image: Mono, known: Candidate[], colour = false, min = standard,contrast=0) {
  const { width, height, values } = image;
  const w = width >> 1,
    h = height >> 1,
    n = w * h;
  const plane = new Uint8Array(n);
  let dark = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = 2 * (y * width + x);
      const a = values[p],
        b = values[p + 1],
        c = values[p + width],
        d = values[p + width + 1];
      const v = (a + b + c + d - Math.max(a, b, c, d)) / 3;
      plane[y * w + x] = v;
      if (v <= 155) dark++;
    }
  if (dark < n * min.dark) return [];
  if(contrast)isolate(plane,w,h,contrast);
  const candidates: Candidate[] = [];
  function add(c: Candidate | undefined) {
    if (!c) return;
    const prev = candidates.findIndex((o) => !distinct(c, o, image));
    if (prev < 0) candidates.push(c);
    else if (candidates[prev].score < c.score) candidates[prev] = c;
  }
  for (const c of known) {
    if (c.enclosed) continue;
    const q = pixels(c.points, image);
    if (shape(image, q, min)) add({ ...c, score: 1 });
  }
  const queue = new Int32Array(n),
    mask = new Uint8Array(n);
  for (let threshold = 46; threshold < (contrast?47:190); threshold += colour ? 56 : 28) {
    mask.fill(0);
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        mask[p] = Number(plane[p] <= threshold);
      }
    for (let start = w + 1; start < n - w; start++) {
      if (!mask[start]) continue;
      let tail = 1;
      queue[0] = start;
      mask[start] = 0;
      for (let j = 0; j < tail; j++) {
        const k = queue[j];
        if (mask[k - 1]) {
          queue[tail++] = k - 1;
          mask[k - 1] = 0;
        }
        if (mask[k + 1]) {
          queue[tail++] = k + 1;
          mask[k + 1] = 0;
        }
        if (mask[k - w]) {
          queue[tail++] = k - w;
          mask[k - w] = 0;
        }
        if (mask[k + w]) {
          queue[tail++] = k + w;
          mask[k + w] = 0;
        }
      }
      if (tail < n * min.mass || tail > n * 0.86) continue;
      const q = contour(queue.subarray(0, tail), w, h, min);
      if (q) add(refine(image, q, min));
    }
  }
  return candidates.sort((a, b) => b.score * b.area - a.score * a.area);
}

// Hue can separate a green board from equally dark wood when no exposure
// level separates them. Estimate the surface from the centre, taking a
// robust median of channel differences so lighting offsets cancel out.
function colourDistance({ width: w, height: h, data }: Raster, mono: Mono) {
  const rg: number[] = [],
    bg: number[] = [],
    tone: number[] = [];
  for (let y = -3; y <= 3; y++)
    for (let x = -4; x <= 4; x++) {
      const p = Math.floor(w * (0.5 + 0.024 * x)) + w * Math.floor(h * (0.5 + 0.023 * y));
      rg.push(data[4 * p] - data[4 * p + 1]);
      bg.push(data[4 * p + 2] - data[4 * p + 1]);
      tone.push(mono.values[p]);
    }
  const mid = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
  if (mid(tone) > 155) return;
  const a = mid(rg),
    b = mid(bg);
  const values = new Uint8Array(w * h);
  let different = 0;
  for (let i = 0, p = 0; i < values.length; i++, p += 4) {
    const u = data[p] - data[p + 1] - a,
      v = data[p + 2] - data[p + 1] - b;
    const colour = Math.max(Math.abs(u), Math.abs(v), Math.abs(u - v));
    if (colour >= 18) different++;
    values[i] = Math.min(255, colour * 3);
  }
  return { width: w, height: h, values, varied: different >= values.length * 0.08 };
}

// Estimate how much of the apparent "room" looks like a single sheet.
// Use the whole exterior rather than one bright patch (often a window).
export function paper(image: Mono, q: Quad) {
  const { width: w, height: h, values: z } = image;
  const lines = q.map((a, i) => {
    const b = q[(i + 1) % 4],
      dx = b.x - a.x,
      dy = b.y - a.y,
      len = Math.hypot(dx, dy);
    return { x: a.x, y: a.y, nx: -dy / len, ny: dx / len };
  });
  let n = 0,
    bright = 0,
    ink = 0,
    edges = 0;
  for (let y = 3; y < h - 3; y += 4)
    for (let x = 3; x < w - 3; x += 4) {
      if (!lines.some((l) => (x - l.x) * l.nx + (y - l.y) * l.ny < -7)) continue;
      const p = y * w + x,
        v = z[p];
      n++;
      if (v > 188) bright++;
      if (Math.max(Math.abs(z[p - 1] - z[p + 1]), Math.abs(z[p - w] - z[p + w])) > 24) edges++;
      if (Math.max(Math.min(z[p - 2], z[p + 2]), Math.min(z[p - 2 * w], z[p + 2 * w])) - v > 23) ink++;
    }
  if (n <= 120) return;
  if (bright / n > 0.4 && ink / n > 0.045) return 'print';
  if (bright / n > 0.82 && edges / n > 0.05) return 'marks';
  if (bright / n > 0.93) return 'bright';
}

// If nearly one whole strip just inside an edge has a different colour
// from the central board, it could be a strip of wall sharing a corner.
// Check chromaticity rather than brightness: light fall-off is common.
function mixedSurface(colour: Mono, q: Quad) {
  const { width: w, values } = colour;
  return q.some((a, i) => {
    const b = q[(i + 1) % 4],
      c = q[(i + 2) % 4],
      d = q[(i + 3) % 4];
    let other = 0;
    for (let j = 1; j <= 24; j++) {
      const t = j / 25;
      const x = (a.x * (1 - t) + b.x * t) * 0.92 + (d.x * (1 - t) + c.x * t) * 0.08;
      const y = (a.y * (1 - t) + b.y * t) * 0.92 + (d.y * (1 - t) + c.y * t) * 0.08;
      if (values[Math.floor(x) + w * Math.floor(y)] > 36) other++;
    }
    return other >= 18;
  });
}

// Check the weakest edge separately. The other three cannot compensate
// for an absent side or for the same surface continuing on both sides.
function view(image: Mono, c: Candidate, median: number) {
  const q = pixels(c.points, image),
    { width: w, height: h, values: z } = image;
  const cx = c.points.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = c.points.reduce((sum, p) => sum + p.y, 0) / 4;
  let sharp = 0,
    edge = 1,
    similar = 0,
    odd = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i],
      b = q[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y),
      nx = (a.y - b.y) / len,
      ny = (b.x - a.x) / len;
    let up = 0,
      down = 0,
      matched = 0,
      change = 0;
    for (let j = 0; j < 36; j++) {
      const u = 0.04 + (0.92 * (j + 0.5)) / 36;
      const x = a.x + (b.x - a.x) * u,
        y = a.y + (b.y - a.y) * u;
      const at = (v: number) =>
        z[
          Math.min(w - 1, Math.max(0, Math.floor(x + v * nx))) +
            w * Math.min(h - 1, Math.max(0, Math.floor(y + v * ny)))
        ];
      const far = at(-2.5) - at(2.5),
        near = at(-1) - at(1);
      sharp += Math.min(1, Math.abs(near) / Math.max(22, Math.abs(far)));
      const d = Math.abs(near) > Math.abs(far) ? near : far;
      if (d >= 12) up++;
      if (d <= -12) down++;
      const inner = (at(4) + at(6) + at(8)) / 3;
      const outer = (at(-9) + at(-15)) / 2;
      if (Math.abs(outer - inner) < 22 && Math.abs(outer - median) < 38) matched++;
      if (Math.abs(inner - median) > 59) change++;
    }
    edge = Math.min(edge, Math.max(up, down) / 36);
    similar = Math.max(similar, matched / 36);
    odd = Math.max(odd, change / 36);
  }
  return { edge, similar, odd, sharp: sharp / 144, x: Math.abs(cx - 0.5), y: Math.abs(cy - 0.5) };
}

// Used only by the signed-boundary review. Manual hints and the original
// detector continue to use the original shape and area requirements.
export function surfaceContours(image: Mono) {
  return slateCandidates(image, [], false, distant);
}

// Absolute exposure thresholds can flood from a dim board into a dark
// room. Stop the flood at local changes instead, while suppressing
// isolated chalk strokes and noise. Work on the same half-size grid.
function isolate(plane:Uint8Array,w:number,h:number,contrast:number) {
  const barrier = new Uint8Array(plane.length);
  const clean = new Uint8Array(plane.length);
  for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){
    const p=y*w+x;
    const a=plane[p-1],b=plane[p+1],c=plane[p-w],d=plane[p+w];
    clean[p]=Math.min(plane[p],Math.max(a,b),Math.max(c,d));
  }
  for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++){
    const p=y*w+x;
    if(clean[p]>145||clean[p]<10) {barrier[p]=1;continue;}
    const dx=clean[p+1]-clean[p-1],dy=clean[p+w]-clean[p-w];
    if(Math.abs(dx)>=contrast||Math.abs(dy)>=contrast) barrier[p]=1;
  }
  for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
    const p=y*w+x;
    plane[p]=(barrier[p]||barrier[p-1]&&barrier[p+1]||barrier[p-w]&&barrier[p+w])?255:0;
  }
}
export function plateaus(image:Mono,contrast:number){
 return slateCandidates(image,[],false,distant,contrast);
}
export function probeRefine(image:Mono, q:Quad) {
 return refine(image,pixels(q,image),distant);
}

// A dark, ruled table can pass the generic V2 mask if resizing makes
// half the rules too faint. Only suppress an existing recommendation
// when the panel has an independent, strong reason not to crop.
export function slateReview(image: Raster, previous: Suggestion, known: Candidate[], model: WritingModel) {
  if (previous === 'several' || !isThumbnail(image)) return;
  const mono = luminance(image);
  if (Array.isArray(previous)) {
    const x = writing(mono, previous);
    if (!x || x.median >= 140 || x.features.polarity < 0.58) return;
    if (
      x.fullGrid ||
      (x.vertical > 0.95 && boardFeatures(image, known[0], true).divider) ||
      (known[0].area < 0.32 && paper(mono, pixels(previous, image)) === 'print')
    )
      return 'unclear';
    return;
  }

  let colour: ReturnType<typeof colourDistance>;
  function read(candidates: Candidate[]) {
    const list = [];
    for (const candidate of candidates) {
      const ink = writing(mono, candidate.points);
      if (!ink || ink.links < 15 || ink.cells < 4) continue;
      list.push({ candidate, ink });
    }
    return list;
  }
  let list = read(slateCandidates(mono, known));
  if (!list.length) {
    colour = colourDistance(image, mono);
    if (colour?.varied) list = read(slateCandidates(colour, [], true));
  }
  // Substantial writing on another plausible panel prevents automatic
  // cropping even if only the first panel would clear the learned cut.
  const best = list[0];
  if (!best) return;
  const { candidate: c, ink: x } = best;
  if (list.some((o) => o !== best && o.candidate.area >= c.area * 0.37)) return;
  if (known.some((o) => o.enclosed && c.area <= o.area * 1.18)) return;
  const v = view(mono, c, x.median),
    q = pixels(c.points, image);
  if (c.ratio < 1.14 || v.x > 0.195 || v.y > 0.25 || paper(mono, q)) return;
  const contour = !known.some((o) => o.points === c.points);
  if (contour) {
    colour ??= colourDistance(image, mono);
    if (clipped(image, q) || (colour && mixedSurface(colour, q))) return;
  }
  const defined = (s: ReturnType<typeof view>) =>
    s.edge >= 0.38 && s.sharp >= 0.38 && s.odd <= 0.68 && s.similar <= 0.62;
  if (!defined(v)) {
    colour ??= colourDistance(image, mono);
    if (!colour || !defined(view(colour, c, 0))) return;
  }
  // A misplaced box can mistake its own bezel for writing. Require
  // connected bright marks well away from the four edges as well.
  if (
    x.links < 32 ||
    x.cells < 6 ||
    x.central < x.links * 0.15 ||
    x.features.span < 0.14 ||
    x.features.polarity < 0.58 ||
    x.fullGrid
  )
    return;
  const f = boardFeatures(image, c, true);
  if (
    f.echo > 0.7 ||
    f.divider ||
    (f.frameFocus < 0.5 && f.fineFocus < 0.62) ||
    (f.rhythm > 0.36 && (f.lattice > 0.4 || x.cells > 39)) ||
    (f.pillars > 0.5 && f.rules >= 0.2)
  )
    return;
  return { points: c.points, margin: scoreInk(x, model), contour };
}

// Manual selection only. Keep competing panels separate: the user can
// point at one, while the automatic path must abstain on that ambiguity.
// Do not call this from slateReview or expose its output as model scores.
export function slateHints(raster: Raster): Quad[] {
  if (!isThumbnail(raster)) return [];
  const mono = luminance(raster);
  const candidates: Candidate[] = [];
  function collect(plane: Mono, colour: boolean) {
    for (const c of slateCandidates(plane, [], colour)) {
      if (candidates.some((o) => !distinct(o, c, mono))) continue;
      const ink = writing(mono, c.points);
      if (
        !ink ||
        ink.links < 20 ||
        ink.cells < 4 ||
        ink.central < ink.links * 0.1 ||
        ink.features.polarity < 0.52 ||
        ink.features.agreements < 0.4 ||
        ink.rules >= 2 ||
        ink.vertical > 0.93
      )
        continue;
      if (paper(mono, pixels(c.points, raster))) continue;
      const context = view(plane, c, colour ? 0 : ink.median);
      if (context.edge < 0.32 || context.sharp < 0.28 || context.odd > 0.75) continue;
      candidates.push(c);
      if (candidates.length === 2) return;
    }
  }
  collect(mono, false);
  if (candidates.length < 2) {
    const colour = colourDistance(raster, mono);
    if (colour?.varied) collect(colour, true);
  }
  return candidates.map((c) => c.points);
}
