import { writeFileSync } from 'node:fs';
import { captures, error, legacy } from './archive.mts';
import { frameCandidates } from '../../studio/src/photo/autoFrame.ts';
import { boardCandidates } from '../../studio/src/photo/boardCandidates.ts';
import { boardFeatures } from '../../studio/src/photo/boardFeatures.ts';
import { decide } from './legacy.mts';
import { type Proposal } from '../../studio/src/photo/boardPolicy.ts';
import { model } from './v1.ts';

export type Entry = {
  split: string;
  kind: string;
  seed: number;
  target: boolean;
  original?: number;
  v1?: number;
  proposals: Proposal[];
  errors: number[];
  rescued: boolean;
};

function* evaluate(source: string): Generator<Entry> {
  const frames = ['audit', 'legacy', 'reference'].includes(source) ? legacy(source) : captures(source);
  for (const im of frames) {
    const m = frameCandidates(im);
    const describe = (c: (typeof m)[number]): Proposal => ({
      score: c.score,
      enclosed: c.enclosed,
      features: boardFeatures(im, c),
    });
    const first = m.length && (!m[1] || m[1].score < m[0].score * 0.65) ? error(im, m[0].points) : undefined;
    const baseline =
      first !== undefined && decide(m.slice(0, 2).map(describe), model) === 'found' ? first : undefined;
    const c = boardCandidates(im, m).slice(0, 2);
    yield {
      split: im.split,
      kind: im.kind,
      seed: im.seed,
      target: !!im.truth,
      original: first,
      v1: baseline,
      rescued: !!c[0] && !m.some((v) => v.score === c[0].score),
      proposals: c.map(describe),
      errors: c.map((v) => error(im, v.points)),
    };
  }
}

const [out, ...sources] = process.argv.slice(2);
if (!out || !sources.length) throw Error('Expected output file and sources');
const entries: Entry[] = [];
for (const source of sources) {
  const start = performance.now();
  for (const row of evaluate(source)) entries.push(row);
  console.log(source, entries.length, 'cumulative,', Math.round(performance.now() - start), 'ms');
}
writeFileSync(out, JSON.stringify(entries));
