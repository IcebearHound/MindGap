// 16 kHz mono, returned boundaries are tenths of a second on the original timeline.
export interface Passage {
  from: number;
  to: number;
  approximate: boolean;
}

const fps = 50;
const framesPerTick = 5;
const frameSize = 320;
export function levels(pcm: Float32Array) {
  const values = new Int8Array(Math.floor(pcm.length / frameSize));
  for (let f = 0; f < values.length; f++) {
    let power = 0,
      dc = 0;
    for (let j = f * frameSize; j < (f + 1) * frameSize; j++) {
      const v = pcm[j];
      power += v * v;
      dc += v;
    }
    values[f] = Math.round(10 * Math.log10(1e-12 + Math.max(0, power / frameSize - (dc / frameSize) ** 2)));
  }
  return values;
}

// Adapt to the quiet parts of this window. Join within-word gaps, ignore
// isolated clicks, and keep each suggested boundary inside a quiet stretch.
export function passages(db: Int8Array, start = 0): Passage[] {
  if (db.length < 20) return [];
  const sorted = db.slice().sort();
  const loud = sorted[Math.floor(0.93 * db.length)];
  const floor = sorted[Math.floor(0.12 * db.length)];
  if (loud < -76 || loud - floor < 6) return [];
  const cutoff = Math.max(-80, loud - 27, Math.min(loud - 10, floor + 7));
  const speech: { a: number; b: number; weak: boolean }[] = [];
  let first = -1,
    last = -1,
    active = 0;
  for (let j = 0; j <= db.length; j++) {
    if (j < db.length && db[j] >= cutoff) {
      if (first < 0) first = j;
      last = j;
      active++;
    } else if (first >= 0 && (j - last >= 12 || j === db.length)) {
      if (active >= 6) speech.push({ a: first, b: last + 1, weak: false });
      first = -1;
      active = 0;
    }
  }
  // If there is no sufficiently long pause, use a nearby dip in energy.
  // The UI explicitly identifies any time-based estimate.
  const runs: typeof speech = [];
  for (const { a, b } of speech) {
    let left = a;
    while (b - left > fps * 10) {
      const mid = left + Math.min(6 * fps, Math.floor((b - left) / 2));
      let best = Infinity,
        at = mid;
      for (let j = mid - fps; j < mid + fps; j++) {
        const cost = db[j - 1] + db[j] + db[j + 1] + 0.32 * Math.abs(j - mid);
        if (cost < best) {
          best = cost;
          at = j;
        }
      }
      runs.push({ a: left, b: at, weak: true });
      left = at;
    }
    runs.push({ a: left, b, weak: left !== a });
  }
  const n = runs.length;
  const costs = new Float32Array(n + 1);
  const next = new Int32Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let best = Infinity;
    for (let j = i; j < n; j++) {
      const duration = (runs[j].b - runs[i].a) / fps;
      if (j > i && (duration > 11 || runs[j].a - runs[j - 1].b > fps * 1.1)) break;
      const gap = j + 1 < n ? (runs[j + 1].a - runs[j].b) / fps : 1;
      const penalty = Math.max(0, 0.67 - gap) * 5 + (duration < 1.65 ? 4 : 0);
      const cost = costs[j + 1] + ((duration - 5.1) / 3) ** 2 + penalty;
      if (cost < best) {
        best = cost;
        next[i] = j + 1;
      }
    }
    costs[i] = best;
  }
  const out: Passage[] = [];
  for (let i = 0; i < n; i = next[i]) {
    const j = next[i] - 1;
    const earlier = i ? Math.round((runs[i - 1].b + runs[i].a) / (2 * framesPerTick)) : 0;
    const later =
      j + 1 < n
        ? Math.round((runs[j].b + runs[j + 1].a) / (2 * framesPerTick))
        : Math.floor(db.length / framesPerTick);
    const from = Math.max(earlier, Math.floor((runs[i].a - 6) / framesPerTick));
    const to = Math.min(later, Math.ceil((runs[j].b + 9) / framesPerTick));
    if (to - from >= 4)
      out.push({
        from: from + start,
        to: to + start,
        approximate:
          runs[i].weak ||
          runs[j].weak ||
          (i === 0 && runs[i].a < 4) ||
          (j === n - 1 && db.length - runs[j].b < 4),
      });
  }
  return out;
}

// A little pre-roll can land a question on the preceding slide. Remove at
// most 100 ms and only if all five frames before the new page are quiet.
// Never change user-edited boundaries or the result of clip search.
export function quietLead(p: Passage, next: number, db: Int8Array, start: number) {
  if (next !== p.from + 1 || p.to - next < 4 || p.approximate) return p.from;
  const at = (p.from - start) * framesPerTick;
  if (at < 0 || at + framesPerTick > db.length) return p.from;
  for (let i = 0; i < framesPerTick; i++) if (db[at + i] > -62) return p.from;
  return next;
}

export function nearest(list: Passage[], point: number) {
  let best = Infinity,
    hit = -1;
  for (const [i, p] of list.entries()) {
    const distance = Math.max(p.from - point, point - p.to, 0);
    if (distance <= best) {
      hit = i;
      best = distance;
    }
  }
  return hit;
}

// Windows are adjacent when stepping beyond the edge. A small tail (<0.4s)
// is absorbed into its neighbour, so navigation cannot leave a dead end.
export function extent(point: number, max: number, direction?: -1 | 1, exact?: Passage) {
  if (!Number.isSafeInteger(max) || max < 4) throw Error('录音不足 0.4 秒，请先检查原件。');
  point = Math.max(0, Math.min(max, Math.round(point)));
  let start =
    direction === 1
      ? point
      : direction === -1
        ? Math.max(0, point - 460)
        : Math.max(0, Math.min(max - 460, point - 220));
  let end = direction === -1 ? point : Math.min(max, Math.max(start + 460, (exact?.to ?? point) + 45));
  if (start < 4) start = 0;
  if (max - end < 4) end = max;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    end - start < 4 ||
    (exact &&
      (!Number.isSafeInteger(exact.from) ||
        !Number.isSafeInteger(exact.to) ||
        exact.from < start ||
        exact.to > end ||
        exact.to - exact.from < 4 ||
        exact.to - exact.from > 260))
  )
    throw Error('这段录音已变化，请重新选择。');
  return { start, end };
}

// Unbroken speech, constant noise or a long quiet gap should still let the
// listener step through local time. Never skip seven seconds across windows.
export function fillPauses(speech: Passage[], start: number, end: number) {
  const list: Passage[] = [];
  let a = start;
  function fill(b: number) {
    const span = b - a;
    if (span >= 50 || !speech.length) {
      const n = Math.max(1, Math.round(span / 60));
      for (let i = 0; i < n; i++) {
        list.push({
          from: a + Math.round((i * span) / n),
          to: a + Math.round(((i + 1) * span) / n),
          approximate: true,
        });
      }
    }
  }
  for (const p of speech) {
    fill(p.from);
    list.push(p);
    a = p.to;
  }
  fill(end);
  return list;
}
