import { boardAssessment } from '../../studio/src/photo/board.ts';
import { slateHints, slateReview } from '../../studio/src/photo/boardSlate.ts';
import { writingModel } from '../../studio/src/photo/boardWritingModel.ts';
import type { Suggestion } from '../../studio/src/photo/autoFrame.ts';
import { captures, error, legacy } from './archive.mts';
import { rowGroup } from './row.mts';

// Count original and revised decisions on identical pixels. Manual hints
// are opt-in and reported separately, never added to automatic hits.
const parts = process.argv.slice(2);
const hints = parts.includes('--hints');
for (const source of parts.filter((s) => !s.startsWith('--'))) {
  const scenes =
    source === 'audit' || source === 'reference'
      ? legacy(source)
      : source === 'row-study' || source === 'row-exam'
        ? rowGroup(source === 'row-exam')
        : captures(source);
  const methods = new Map<string, number[]>(),
    groups = new Map<string, number[]>();
  let n = 0,
    targets = 0,
    contour = 0;
  const tap = [0, 0, 0, 0];
  const before: number[] = [],
    extra: number[] = [],
    both: number[] = [];
  for (const image of scenes) {
    n++;
    targets += Number(!!image.truth);
    const start = performance.now();
    const { result: old, considered } = boardAssessment(image);
    const then = performance.now();
    const step = slateReview(image, old, considered, writingModel);
    const change =
      step === 'unclear' ? step : step && step.margin >= writingModel.threshold ? step.points : undefined;
    const current = change ?? old;
    const stop = performance.now();
    before.push(then - start);
    extra.push(stop - then);
    both.push(stop - start);
    function record(name: string, q: Suggestion) {
      const row = methods.get(name) ?? [0, 0, 0, 0, 0];
      const e = Array.isArray(q) ? error(image, q) : null;
      const i = e === null ? 4 : !image.truth ? 3 : e < 0.015 ? 0 : e < 0.035 ? 1 : 2;
      row[i]++;
      methods.set(name, row);
      return i;
    }
    const a = record('V3', old),
      b = record('V4', current);
    if (step && step !== 'unclear') {
      record('before-ink', step.points);
      if (change) {
        record('added', change);
        if (step.contour && b === 0) contour++;
      }
    } else if (change) record('removed', old);
    const group = groups.get(image.kind) ?? [0, 0, 0];
    group[0]++;
    group[1] += Number(a === 0 || a === 3);
    group[2] += Number(b === 0 || b === 3);
    groups.set(image.kind, group);
    if (hints) {
      const start = performance.now();
      const candidates = slateHints(image);
      tap[3] += performance.now() - start;
      if (!candidates.length) continue;
      if (!image.truth) tap[2]++;
      else if (candidates.some((q) => error(image, q) < 0.015)) tap[0]++;
      else tap[1]++;
    }
  }
  console.log(source, n, 'inputs', targets, 'targets; hit, small, large, FP, abstain');
  for (const [name, row] of methods) console.log(name, ...row);
  console.log('new contour hits', contour);
  if (parts.includes('--groups')) console.log('count/V3/V4 hit or FP', Object.fromEntries(groups));
  const ms = (v: number[]) => {
    v.sort((a, b) => a - b);
    return [v[Math.floor(n * 0.5)], v[Math.floor(n * 0.95)]].map((x) => x.toFixed(2)).join('/');
  };
  console.log(
    'V3, extra, total p50/p95 (ms)',
    ms(before),
    ms(extra),
    ms(both),
    'process peak MiB',
    Math.round(process.resourceUsage().maxRSS / 1024),
  );
  if (hints)
    console.log(
      'manual hints: contains hit, other, negative with hint, average ms',
      ...tap.slice(0, 3),
      (tap[3] / n).toFixed(2),
    );
}
