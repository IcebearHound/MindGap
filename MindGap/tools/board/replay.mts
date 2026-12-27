import { boardAssessment } from '../../studio/src/photo/board.ts';
import { captures, error, legacy } from './archive.mts';

// Replay exactly the V2 groups at the same corner tolerances. The new
// attempts only apply to previous abstentions; count their cost separately.
for (const source of process.argv.slice(2)) {
  const pool = source === 'audit' ? legacy(source) : captures(source);
  const bins = new Map<string, number[]>();
  let n = 0,
    targets = 0;
  for (const image of pool) {
    n++;
    targets += Number(!!image.truth);
    const { first, result, route } = boardAssessment(image);
    for (const [method, q] of [
      ['v2', first],
      ['v3', result],
      [route, result],
    ] as const) {
      if (method === 'original') continue;
      const row = bins.get(method) ?? [0, 0, 0, 0, 0];
      bins.set(method, row);
      const e = Array.isArray(q) ? error(image, q) : null;
      const i = e === null ? 4 : !image.truth ? 3 : e < 0.015 ? 0 : e < 0.035 ? 1 : 2;
      row[i]++;
      if (method === route && i !== 0)
        console.log(method, image.kind, image.seed, i === 3 ? 'unexpected crop' : e?.toFixed(4));
    }
  }
  console.log(source, n, 'cases,', targets, 'targets; hit, small offset, large offset, false crop, abstain');
  for (const [method, counts] of bins) console.log(method, ...counts);
}
