import { frameThumbnail, type Candidate, type Raster, type Suggestion } from './autoFrame.ts';
import { boardCandidates, supportedBoundary } from './boardCandidates.ts';
import { boardFeatures } from './boardFeatures.ts';
import { decide } from './boardPolicy.ts';
import { model } from './boardModel.ts';
import { slateReview } from './boardSlate.ts';
import { checkSurface } from './boardSurface.ts';
import { writingModel } from './boardWritingModel.ts';

// Try a second interpretation only when V2 abstained and there was no
// competing frame. A faint outline must stand on all four sides; the
// brightness correction is applied inside that outline, never outside it.
function retry(image: Raster, candidates: Candidate[]) {
  if (candidates.length !== 1 || candidates[0].enclosed) return;
  const c = candidates[0];
  if (!supportedBoundary(image, c.points)) return;
  const f = boardFeatures(image, c, true);
  // Require central, distributed, sharp writing. Side notices and a
  // partially framed pair of boards must not win on local contrast alone.
  if (
    f.offset > 0.6 ||
    f.echo > 0.5 ||
    f.divider ||
    f.pagePrint > 0.35 ||
    f.pageTone > 0.2 ||
    f.frameFocus < 0.4 ||
    f.junctions < 12 ||
    f.cells < 0.2 ||
    f.width < 0.3 ||
    f.detail < 0.025 ||
    f.density > 0.18 ||
    f.inkShape < 0.24 ||
    f.rules > 0.4 ||
    f.cross > 0.65
  )
    return;
  if (decide([{ score: c.score, features: f }], model) === 'found') return c.points;
}

// Keep V2/V3 decisions available for paired replay. The current automatic
// entry point is detectBoard; reuse the candidates rather than refitting.
export function boardAssessment(image: Raster) {
  const candidates = boardCandidates(image).slice(0, 2);
  const proposals = candidates.map((c) => ({
    score: c.score,
    enclosed: c.enclosed,
    features: boardFeatures(image, c),
  }));
  const status = decide(proposals, model);
  const first: Suggestion = status === 'found' ? candidates[0].points : status;
  const considered = candidates.length ? candidates : boardCandidates(image, [], true);
  const extra = status === 'unclear' ? retry(image, considered) : undefined;
  return {
    first,
    considered,
    result: extra ?? first,
    route: extra ? (candidates.length ? 'lighting' : 'faint') : 'original',
  };
}

export function detectBoard(image: Raster): Suggestion {
  const { result, considered } = boardAssessment(image);
  const review = slateReview(image, result, considered, writingModel);
  if (review === 'unclear') return review;
  if (review && review.margin >= writingModel.threshold) return review.points;
  return checkSurface(image, result, considered);
}

export function boardFrame(image: ImageBitmap): Suggestion {
  const thumbnail = frameThumbnail(image);
  return thumbnail ? detectBoard(thumbnail) : 'unclear';
}
