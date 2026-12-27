import { frameThumbnail, type Raster, type Suggestion } from './autoFrame.ts';
import { boardCandidates } from './boardCandidates.ts';
import { boardFeatures } from './boardFeatures.ts';
import { decide } from './boardPolicy.ts';
import { model } from './boardModel.ts';

export function detectBoard(image: Raster): Suggestion {
  const candidates = boardCandidates(image).slice(0, 2);
  const proposals = candidates.map((c) => ({
    score: c.score,
    enclosed: c.enclosed,
    features: boardFeatures(image, c),
  }));
  const result = decide(proposals, model);
  return result === 'found' ? candidates[0].points : result;
}

export function boardFrame(image: ImageBitmap): Suggestion {
  const thumbnail = frameThumbnail(image);
  return thumbnail ? detectBoard(thumbnail) : 'unclear';
}
