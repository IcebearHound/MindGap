import { writeFileSync } from 'node:fs';
import { captures } from './archive.mts';
import { boost } from './boost.mts';
import {
  luminance,
  writing,
  scoreInk,
  type Writing,
  type WritingModel,
} from '../../studio/src/photo/boardWriting.ts';

// Learn the appearance of writing, not the camera, the size of the frame,
// the material colour or its position. Both classes use the renderer's
// true panel coordinates, independent of geometric detection failures.
// Insets, truncated and side-by-side boards contain genuine writing;
// they must be handled by the surrounding-context check at inference.
const negative = new Set(['empty', 'erased', 'bars', 'glass', 'blur', 'divider']);
const examples: { sample: Writing; target: boolean; kind: string }[] = [];
const [pack, destination] = process.argv.slice(2);
for (const image of captures(pack)) {
  if (image.split !== 'fit') throw Error('Expected slate fit split');
  if (!image.region || (!image.truth && !negative.has(image.kind))) continue;
  const sample = writing(luminance(image), image.region);
  if (sample) examples.push({ sample, target: !!image.truth, kind: image.kind });
}
const n = examples.filter((e) => e.target).length,
  m = examples.length - n;
const keys = Object.keys(examples[0].sample.features) as (keyof Writing['features'])[];
const model: WritingModel = boost(
  examples.map(({ sample, target }) => ({
    x: sample.features,
    y: target,
    weight: 0.5 / (target ? n : m),
  })),
  keys,
);
console.log(n, 'positives,', m, 'negatives,', model.terms.length, 'terms');
for (const kind of new Set(examples.map((e) => e.kind))) {
  const scores = examples
    .filter((e) => e.kind === kind)
    .map((e) => scoreInk(e.sample, model))
    .sort((a, b) => a - b);
  console.log(
    kind,
    scores.length,
    'min/Q1/median/Q3/max',
    ...[0, 0.25, 0.5, 0.75, 1].map((q) => scores[Math.floor(q * (scores.length - 1))].toFixed(2)),
  );
}
writeFileSync(destination, JSON.stringify(model), { flag: 'wx' });
