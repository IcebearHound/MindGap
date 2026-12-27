import { boardAssessment } from '../../studio/src/photo/board.ts';
import { slateReview } from '../../studio/src/photo/boardSlate.ts';
import { checkSurface } from '../../studio/src/photo/boardSurface.ts';
import { writingModel } from '../../studio/src/photo/boardWritingModel.ts';
import type { Suggestion } from '../../studio/src/photo/autoFrame.ts';
import { captures, error, legacy } from './archive.mts';
import { rowGroup } from './row.mts';

// Same thumbnail, same geometry. Pair every decision, not just the totals:
// a newly selected negative is still an error if another one was removed.
const parts = process.argv.slice(2);
for (const source of parts.filter((s) => !s.startsWith('--'))) {
  const scenes =
    source === 'audit' || source === 'reference'
      ? legacy(source)
      : source === 'row-study' || source === 'row-exam'
        ? rowGroup(source === 'row-exam')
        : captures(source);
  const before: number[] = [],
    extra: number[] = [],
    both: number[] = [];
  const rows = new Map<string, number[]>(),
    groups = new Map<string, number[]>();
  let targets = 0;
  for (const image of scenes) {
    targets += Number(!!image.truth);
    const start = performance.now();
    const { result, considered } = boardAssessment(image);
    const review = slateReview(image, result, considered, writingModel);
    const change =
      review === 'unclear'
        ? review
        : review && review.margin >= writingModel.threshold
          ? review.points
          : undefined;
    const v4 = change ?? result;
    const then = performance.now();
    const v5 = change ?? checkSurface(image, result, considered);
    const stop = performance.now();
    before.push(then - start);
    extra.push(stop - then);
    both.push(stop - start);
    function record(name: string, q: Suggestion) {
      const row = rows.get(name) ?? [0, 0, 0, 0, 0];
      const e = Array.isArray(q) ? error(image, q) : null;
      const outcome = e === null ? 4 : !image.truth ? 3 : e < 0.015 ? 0 : e < 0.035 ? 1 : 2;
      row[outcome]++;
      rows.set(name, row);
      return outcome;
    }
    const a = record('V4', v4),
      b = record('V5', v5);
    if (a !== b) {
      if (a !== 4) record('removed', v4);
      if (b !== 4) record('added', v5);
    }
    const group = groups.get(image.kind) ?? [0, 0, 0];
    group[0]++;
    group[1] += Number(a === 0 || a === 3);
    group[2] += Number(b === 0 || b === 3);
    groups.set(image.kind, group);
  }
  console.log(source, both.length, 'inputs', targets, 'targets; hit, small, large, FP, abstain');
  for (const [name, row] of rows) console.log(name, ...row);
  if (parts.includes('--groups')) console.log('count/V4/V5 hit or FP', Object.fromEntries(groups));
  function timing(ms: number[]) {
    ms.sort((a, b) => a - b);
    return [0.5, 0.95].map((q) => ms[Math.floor(q * ms.length)].toFixed(2)).join('/');
  }
  console.log(
    'V4, extra, total p50/p95 (ms)',
    timing(before),
    timing(extra),
    timing(both),
    'peak MiB',
    Math.round(process.resourceUsage().maxRSS / 1024),
  );
}
