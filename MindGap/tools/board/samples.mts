import { scene, kinds, type Kind } from './scenes.mts';
import { frameCandidates } from '../../studio/src/photo/autoFrame.ts';
import { boardFeatures } from '../../studio/src/photo/boardFeatures.ts';
import type { Proposal } from '../../studio/src/photo/boardPolicy.ts';

export type Row = {
  split: 'fit' | 'calibrate' | 'check' | 'audit';
  kind: Kind;
  target: boolean;
  correct: boolean;
  candidates: Proposal[];
};
function example(kind: Kind, seed: number, split: Row['split']): Row {
  const audit = split === 'audit';
  const image = scene(kind, seed, split === 'check' || (audit && seed % 2 === 0), audit);
  const c = frameCandidates(image);
  const correct = !!(
    image.truth &&
    c.length &&
    image.truth.every(({ x, y }, j) => {
      const p = c[0].points[j];
      return (
        Math.hypot((p.x - x) * image.width, (p.y - y) * image.height) <
        Math.max(image.width, image.height) * 0.015
      );
    })
  );
  const candidates = c
    .slice(0, 2)
    .map((item) => ({ score: item.score, enclosed: item.enclosed, features: boardFeatures(image, item) }));
  return { split, kind, target: !!image.truth, correct, candidates };
}
export function* samples() {
  for (const [split, count, salt] of [
    ['fit', 88, 483],
    ['calibrate', 28, 88231],
    ['check', 36, 322083],
    ['audit', 48, 688403],
  ] as const) {
    for (let i = 0; i < count; i++) {
      for (const [j, kind] of kinds.entries()) {
        const seed = Math.imul(salt + i * kinds.length + j, 2654435761) >>> 0;
        yield example(kind, seed, split);
      }
    }
  }
}
