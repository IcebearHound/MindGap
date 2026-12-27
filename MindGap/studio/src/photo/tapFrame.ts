import { type Candidate, frameCandidates, frameThumbnail } from './autoFrame.ts';
import { boardCandidates } from './boardCandidates.ts';
import { slateHints } from './boardSlate.ts';
import { boardFeatures } from './boardFeatures.ts';
import { enoughDetail } from './boardPolicy.ts';
import { type Quad, type Point, type Size, rotate, valid } from './geometry.ts';

export const inside = (q: Quad, p: Point) =>
  q.every((a, i) => {
    const b = q[(i + 1) % 4];
    return (b.x - a.x) * (p.y - a.y) >= (b.y - a.y) * (p.x - a.x);
  });

export function middle(q: Quad) {
  const [a, b, c, d] = q;
  return { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 };
}

export function turned(q: Quad, turn: number) {
  for (let i = 0; i < turn % 4; i++) q = rotate(q);
  return q;
}

// A proposal is only an editor handle. Do not send it to the automatic
// crop, OCR, sharing or page-matching paths without a confirmed preview.
export function distinctFrames(size: Size, ranked: Quad[]) {
  const list: Quad[] = [];
  for (const quad of ranked) {
    if (!valid(quad, size)) continue;
    const p = middle(quad);
    if (list.some((other) => inside(other, p) || inside(quad, middle(other)))) continue;
    list.push(quad);
    if (list.length === 3) break;
  }
  if (list.length < 2) return list;
  // Number along the main axis so rotating the photo preserves each label.
  const centers = list.map(middle);
  const extent = (k: keyof Point) =>
    Math.max(...centers.map((p) => p[k])) - Math.min(...centers.map((p) => p[k]));
  const axis = extent('y') * size.height > extent('x') * size.width ? 'y' : 'x';
  return list.sort((a, b) => middle(a)[axis] - middle(b)[axis]);
}

function options(image: ImageBitmap) {
  const raster = frameThumbnail(image);
  if (!raster) return [];
  const manual = frameCandidates(raster);
  const edges = boardCandidates(raster, manual);
  const plausible = (c: Candidate) => {
    if (c.enclosed) return false;
    const f = boardFeatures(raster, c);
    return f.cross < 0.9 && f.width >= 0.14 && enoughDetail(f);
  };
  // A Hough outline can span the two outer edges of adjacent boards.
  // Keep the separate connected surfaces ahead of a shared envelope.
  const panels = manual.filter((c) => !c.enclosed).map((c) => c.points);
  return distinctFrames(raster, [
    ...slateHints(raster),
    ...panels,
    ...edges.filter(plausible).map((c) => c.points),
  ]);
}

export function editorHints(image: ImageBitmap) {
  try {
    return options(image);
  } catch {
    // Neither the original nor hand adjustments depend on this aid.
    return [];
  }
}
