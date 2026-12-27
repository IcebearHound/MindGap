import type { BoardFeatures } from '../../studio/src/photo/boardFeatures.ts';
import type { BoardModel } from '../../studio/src/photo/boardPolicy.ts';

export function boost(
  fit: { x: BoardFeatures; y: boolean; weight: number }[],
  keys: (keyof BoardFeatures)[],
) {
  const x = fit.map((item) => item.x);
  const logits = x.map(() => 0);
  const terms: BoardModel['terms'] = [];
  const lambda = 0.002;
  let bias = 0;
  // Balanced logistic loss, additive trees of depth one. Rank histogram
  // splits by the regularised Newton gain and shrink each pair of leaf steps.
  for (let round = 0; round < 64; round++) {
    const g: number[] = [],
      h: number[] = [];
    for (let i = 0; i < x.length; i++) {
      const y = Number(fit[i].y),
        p = 1 / (1 + Math.exp(-logits[i])),
        weight = fit[i].weight;
      g.push((y - p) * weight);
      h.push(p * (1 - p) * weight);
    }
    const gt = g.reduce((s, n) => s + n, 0),
      ht = h.reduce((s, n) => s + n, 0);
    let best = -Infinity,
      chosen: [keyof BoardFeatures, number, number, number] | undefined;
    for (const key of keys) {
      const bins = new Float64Array(33),
        hs = new Float64Array(33),
        counts = new Float64Array(33);
      for (let i = 0; i < x.length; i++) {
        const b = Math.floor(32 * x[i][key]);
        bins[b] += g[i];
        hs[b] += h[i];
        counts[b]++;
      }
      let gl = 0,
        hl = 0,
        n = 0;
      for (let i = 0; i < 32; i++) {
        gl += bins[i];
        hl += hs[i];
        n += counts[i];
        if (n < 12 || n > x.length - 12) continue;
        const gr = gt - gl,
          hr = ht - hl;
        const gain = (gl * gl) / (hl + lambda) + (gr * gr) / (hr + lambda);
        if (gain > best) {
          best = gain;
          chosen = [key, (i + 1) / 32, (0.32 * gl) / (hl + lambda), (0.32 * gr) / (hr + lambda)];
        }
      }
    }
    if (!chosen) throw Error('No usable split');
    const [k, t, l, r] = chosen;
    // Fold repeated splits into a single comparison for the mobile client.
    bias += l;
    const same = terms.find((v) => v[0] === k && v[1] === t);
    if (same) same[2] += r - l;
    else terms.push([k, t, r - l]);
    for (let i = 0; i < x.length; i++) logits[i] += x[i][k] < t ? l : r;
  }
  const rounded = (x: number) => Number(x.toFixed(6));
  const model: BoardModel = {
    bias: rounded(bias),
    terms: terms.map(([a, b, c]) => [a, b, rounded(c)]),
    threshold: 0,
  };
  return model;
}
