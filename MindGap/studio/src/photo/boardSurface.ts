import type { Candidate, Raster, Suggestion } from './autoFrame.ts';
import { boardFeatures } from './boardFeatures.ts';
import { clipped, isThumbnail } from './boardCandidates.ts';
import { paper, surfaceContours } from './boardSlate.ts';
import { luminance, writing, scoreInk, type Mono } from './boardWriting.ts';
import { writingModel } from './boardWritingModel.ts';
import { clamp, pixels, rectangle, type Point, type Quad } from './geometry.ts';

function reverse(image: Mono): Mono {
  const values = new Uint8Array(image.values.length);
  for (let i = 0; i < values.length; i++) values[i] = 255 - image.values[i];
  return { ...image, values };
}

// In this plane the board is dark and strokes are light. An edge must
// lead from the lighter *exterior* to the same dark surface on every
// side. A wall, desk or student the colour of the board far away is
// irrelevant. Look close to the edge and again beyond a possible bezel.
function surround(image: Mono, q: Quad) {
  const { values, width: w, height: h } = image;
  let all = 0,
    solid = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i],
      b = q[(i + 1) % 4],
      length = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = (a.y - b.y) / length,
      ny = (b.x - a.x) / length;
    let support = 0,
      sharp = 0,
      external = 0,
      firm = 0;
    const quarter = [0, 0, 0, 0];
    for (let j = 0; j < 32; j++) {
      const t = 0.065 + (0.87 * (j + 0.5)) / 32,
        x = a.x + (b.x - a.x) * t,
        y = a.y + (b.y - a.y) * t;
      const at = (d: number) =>
        values[clamp(Math.floor(x + nx * d), 0, w - 1) + w * clamp(Math.floor(y + ny * d), 0, h - 1)];
      const near = at(-1) - at(1),
        step = at(-2.5) - at(2.5);
      const front = at(-2.5) - at(5),
        beyond = (at(-6) + at(-10) - at(4) - at(7)) * 0.5;
      if (Math.max(near, step) > 20) {
        support++;
        quarter[j >> 3]++;
      }
      if (near > 14) sharp++;
      if (Math.max(front, beyond) > 18) external++;
      if (Math.max(near, step) > 60) firm++;
    }
    if (support < 20 || sharp < 12 || external < 16 || Math.min(...quarter) < 2) return;
    all += support;
    solid += firm;
  }
  if (all < 104) return;
  return { all, solid };
}

// Inner and outer rims can be different geometric proposals for one
// surface. When both are actually eligible, require much closer agreement.
function overlap(a: Candidate, b: Candidate, image: Mono, selected = false) {
  const { width: w, height: h } = image;
  const scale = Math.sqrt(Math.max(a.area, b.area) * w * h);
  const limit = selected ? Math.max(4, 0.08 * scale) : 0.25 * scale;
  return (
    Math.min(a.area, b.area) > 0.68 * Math.max(a.area, b.area) &&
    a.points.every((p, i) => Math.hypot((p.x - b.points[i].x) * w, (p.y - b.points[i].y) * h) <= limit)
  );
}

// An extra band on a long, narrow screen may fit the corner tolerance
// while adding a whole title row. Measure each gap relative to the depth
// perpendicular to that side. The cross products have a common scale.
function narrowRim(inner: Candidate, outer: Candidate, image: Mono) {
  if (outer.area <= inner.area || !overlap(inner, outer, image) || overlap(inner, outer, image, true))
    return false;
  const a = inner.points,
    b = outer.points;
  return a.every((p, i) => {
    const next = (i + 1) % 4,
      q = a[next];
    const side = (v: Point) => (q.x - p.x) * (v.y - p.y) - (q.y - p.y) * (v.x - p.x);
    const depth = side(a[(i + 2) % 4]) + side(a[(i + 3) % 4]);
    const gap = -(side(b[i]) + side(b[next])) / depth;
    return gap >= -0.02 && gap <= 0.125;
  });
}

function possible(c: Candidate) {
  const cx = c.points.reduce((sum, p) => sum + p.x, 0) / 4,
    cy = c.points.reduce((sum, p) => sum + p.y, 0) / 4;
  return (
    !c.enclosed &&
    c.area >= 0.016 &&
    c.ratio >= 1.15 &&
    c.ratio <= 5.5 &&
    Math.abs(cx - 0.5) < 0.26 &&
    Math.abs(cy - 0.5) < 0.235
  );
}

// If the other board is close to the edge of the photo, its four sides
// may not be visible. Look for patches of the same kind of writing in
// overlapping windows immediately to the left and right of this row.
function nearbyInk(plane: Mono, opposite: Mono, c: Candidate) {
  const { width: w, height: h } = plane;
  const [a, b, v, d] = pixels(c.points, plane);
  const top = (a.y + b.y) / 2,
    bottom = (v.y + d.y) / 2;
  const depth = bottom - top;
  const left = Math.min(a.x, d.x),
    right = Math.max(b.x, v.x),
    span = right - left;
  function row(start: number, end: number) {
    const room = end - start;
    const width = Math.min(room, 0.58 * span);
    if (width < Math.max(54, 0.4 * span)) return false;
    const n = Math.ceil((room - width) / (width * 0.62));
    let other = 0;
    function marked(tones: Mono, q: Quad) {
      const ink = writing(tones, q);
      return (
        ink &&
        ink.links >= 48 &&
        ink.cells >= 9 &&
        ink.features.polarity >= 0.55 &&
        ink.features.span >= 0.19 &&
        scoreInk(ink, writingModel) >= writingModel.threshold
      );
    }
    for (let i = 0; i <= n; i++) {
      const x = start + ((room - width) * i) / Math.max(1, n);
      for (const u of [-0.025, 0.235, 0.495]) {
        const q = rectangle(
          { x: x / w, y: Math.max(0, (top + depth * u) / h) },
          { x: (x + width) / w, y: Math.min(1, (top + depth * (u + 0.53)) / h) },
        );
        // In a room full of screens an isolated patch of *opposite*
        // polarity may be a lamp. Require it in more than one patch.
        if (marked(plane, q) || (marked(opposite, q) && ++other >= 2)) return true;
      }
    }
    return false;
  }
  return row(0, left - 5) || row(right + 5, w);
}

function assess(im: Raster, mono: Mono, plane: Mono, c: Candidate, contours: Candidate[]) {
  const light = plane !== mono;
  if (!possible(c)) return;
  const q = pixels(c.points, im);
  const sides = surround(plane, q);
  if (!sides || paper(mono, q)) return;
  // A rail may extend past the corners of a complete board. Contrast
  // alone would also admit the body of a slide minus its heading. Ask
  // for a second, slightly larger outline to corroborate the frame.
  if (clipped(im, q) && (sides.solid < 104 || !contours.some((other) => narrowRim(c, other, mono)))) return;
  if (light && c.area < 0.1) return;
  const ink = writing(plane, c.points);
  if (
    !ink ||
    ink.links < 80 ||
    ink.cells < 11 ||
    ink.central < ink.links * 0.24 ||
    ink.rules ||
    ink.features.polarity < 0.62 ||
    ink.features.span < 0.26 ||
    ink.features.agreements < 0.57 ||
    ink.features.edge < 0.28
  )
    return;
  const score = scoreInk(ink, writingModel);
  if (score < Math.max(writingModel.threshold, light ? 2 : 2.6)) return;
  const f = boardFeatures(im, c, true);
  if (
    f.frameFocus < 0.52 ||
    f.fineFocus < 0.4 ||
    f.divider ||
    f.rhythm > 0.24 ||
    f.pillars > 0.26 ||
    f.rules > 0.21 ||
    f.paper > 0.8 ||
    f.pageTone > 0.55 ||
    f.black > 0.75
  )
    return;
  // Inverse-polarity strokes also occur in windows and on posted
  // notices: require a central subject and broad, fine-grained detail.
  if (
    light &&
    (ink.features.span < 0.45 ||
      f.detail < 0.06 ||
      f.fineFocus < 0.6 ||
      f.offset > 0.6 ||
      f.inkShape < 0.24 ||
      f.cells < 0.35)
  )
    return;
  if (c.area > 0.2 && ink.cells < 18) return;
  // At this scale even a handful of re-sampled pixels can look like
  // connected writing. Require more votes and a sharper outline.
  if (c.area < 0.06 && (sides.all < 114 || score < 3 || f.frameFocus < 0.65)) return;
  return { candidate: c, plane };
}

// New evidence after an abstention must not break a tie between boards.
export function checkSurface(image: Raster, prior: Suggestion, known: Candidate[]): Suggestion {
  if (prior === 'several' || !isThumbnail(image)) return prior;
  if (Array.isArray(prior)) {
    // The dark seam between two white panels can disappear in the
    // lower resolution content mask. Verify it on native-pitch samples.
    const c = known[0];
    if (c?.area >= 0.23 && c.ratio > 1.45) {
      const ink = writing(reverse(luminance(image)), prior);
      if (ink && ink.features.polarity > 0.68 && (ink.vertical > 0.96 || ink.fullGrid)) return 'several';
    }
    return prior;
  }
  if (known.length > 1 || known[0]?.enclosed) return prior;
  const mono = luminance(image),
    light = reverse(mono);
  const rivals = [];
  let best: ReturnType<typeof assess>;
  for (const plane of [mono, light]) {
    const extra = surfaceContours(plane);
    for (const c of extra) rivals.push({ plane, c });
    for (const c of [...known, ...extra]) {
      const option = assess(image, mono, plane, c, extra);
      if (!option) continue;
      if (best && !overlap(best.candidate, c, mono, true)) return prior;
      best ??= option;
    }
  }
  if (!best) return prior;
  const c = best.candidate;
  if (known.length && !overlap(known[0], c, mono)) return prior;
  // A second panel may be dimmer or partly out of frame. Don't require
  // it to pass the stricter focus or centering gates of a selected one.
  for (const { plane, c: other } of rivals) {
    if (other.area < c.area * 0.25 || overlap(other, c, mono)) continue;
    const x = writing(plane, other.points);
    if (x && x.links >= 24 && x.cells >= 5 && x.features.polarity >= 0.54) return prior;
  }
  return nearbyInk(best.plane, best.plane === mono ? light : mono, c) ? prior : c.points;
}

export { reverse, possible, nearbyInk, assess, surround };
