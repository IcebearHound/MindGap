import { margin, type BoardModel, type Proposal } from '../../studio/src/photo/boardPolicy.ts';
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
