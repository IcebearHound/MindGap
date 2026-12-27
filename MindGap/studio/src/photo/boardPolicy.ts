import type { BoardFeatures } from './boardFeatures.ts';

export type BoardModel = { bias: number; terms: [keyof BoardFeatures, number, number][]; threshold: number };
export type Proposal = { score: number; features: BoardFeatures; enclosed?: boolean };

// Signed sum of the learned decision stumps. It is not a probability.
export function margin(features: BoardFeatures, model: BoardModel) {
  let value = model.bias;
  for (const [key, cut, weight] of model.terms) if (features[key] >= cut) value += weight;
  return value;
}
// The contents must support the geometric proposal, not just make
// a rectangle with four strong edges (window, display border, chart).
export function guard([first, second]: Proposal[]) {
  if (!first || first.enclosed) return 'unclear';
  if (
    second &&
    (second.score >= first.score * 0.65 ||
      (second.features.area >= first.features.area * 0.52 && second.features.wide > 0.38))
  )
    return 'several';
  const f = first.features;
  if (f.offset > 0.7 && f.echo > 0.5) return 'unclear';
  if (f.black > 0.92 && f.tilt < 0.24) return 'unclear';
  if (f.fineFocus < 0.31 || (f.frameFocus < 0.5 && f.fineFocus < 0.62)) return 'unclear';
  if (f.paper > 0.95 && f.tilt < 0.2 && f.area < 0.45) return 'unclear';
  // A horizontal and vertical mullion spanning nearly the entire panel
  // is stronger evidence for a window than for a coordinate diagram.
  if (f.cross > 0.9 || f.width < 0.14 || (!f.bands && f.strokes < 0.18)) return 'unclear';
  if ((f.narrow < 0.024 && f.detail < 0.015) || f.density < 0.002) return 'unclear';
  return 'eligible';
}

// Keep weak examples in training. At inference, ratios based on just
// a handful of edges cannot by themselves justify moving the frame.
export function enoughDetail(f: BoardFeatures) {
  return f.detail >= 0.04 || f.junctions >= 4;
}

export function decide(candidates: Proposal[], model: BoardModel) {
  const status = guard(candidates);
  if (status !== 'eligible') return status;
  const [first, second] = candidates;
  if (second && margin(second.features, model) >= model.threshold)
    return second.enclosed ? 'unclear' : 'several';
  return enoughDetail(first.features) && margin(first.features, model) >= model.threshold
    ? 'found'
    : 'unclear';
}
