import type { BoardFeatures } from './boardFeatures.ts';

export type BoardModel = { bias: number; terms: [keyof BoardFeatures, number, number][]; threshold: number };
export type Proposal = { score: number; features: BoardFeatures; enclosed?: boolean };

// Signed sum of the learned decision stumps. It is not a probability.
export function margin(features: BoardFeatures, model: BoardModel) {
  let value = model.bias;
  for (const [key, cut, weight] of model.terms) if (features[key] >= cut) value += weight;
  return value;
}
export function guard([first, second]: Proposal[]) {
  if (!first) return 'unclear';
  if (second && second.score >= first.score * 0.65) return 'several';
  // An off-axis panel with a second large patch of the same colour may
  // be one of two screens, even if we could not fit both rectangles.
  if (first.features.offset > 0.7 && first.features.echo > 0.5) return 'unclear';
  if (first.enclosed || first.features.sharpness < 0.42 || first.features.density < 0.009) return 'unclear';
  return 'eligible';
}
export function decide(candidates: Proposal[], model: BoardModel) {
  const status = guard(candidates);
  if (status !== 'eligible') return status;
  const [first, second] = candidates;
  if (second && margin(second.features, model) >= model.threshold) return 'several';
  return margin(first.features, model) >= model.threshold ? 'found' : 'unclear';
}
