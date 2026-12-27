import { closeSync, openSync, readSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import type { Raster } from '../../studio/src/photo/autoFrame.ts';
import type { Quad } from '../../studio/src/photo/geometry.ts';
import { kinds, scene } from './scenes.mts';

type Capture = Raster & {
  truth: Quad | null;
  region?: Quad;
  kind: string;
  seed: number;
  split: string;
  sigma?: number;
};

// Process one thumbnail at a time; do not retain photos in the training loop.
export function* captures(file: string): Generator<Capture> {
  const fd = openSync(file, 'r');
  const size = Buffer.alloc(8);
  function read(length: number) {
    const bytes = Buffer.allocUnsafe(length);
    if (readSync(fd, bytes) !== length) throw Error('Incomplete camera record: ' + file);
    return bytes;
  }
  try {
    while (readSync(fd, size)) {
      const meta = JSON.parse(read(size.readUInt32LE(0)).toString('utf8'));
      const raw = inflateSync(read(size.readUInt32LE(4)));
      yield { ...meta, data: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength) };
    }
  } finally {
    closeSync(fd);
  }
}

// Replay the old fit and audit groups to train on drawn as well as typeset strokes.
export function* legacy(split: string): Generator<Capture> {
  const audit = split === 'audit',
    reference = split === 'reference';
  const count = audit ? 48 : reference ? 28 : 88;
  for (let i = 0; i < count; i++) {
    for (const [j, kind] of kinds.entries()) {
      const seed =
        Math.imul((audit ? 688403 : reference ? 88231 : 483) + i * kinds.length + j, 2654435761) >>> 0;
      const image = scene(kind, seed, audit && seed % 2 === 0, audit);
      yield { ...image, truth: image.truth as Quad | null, seed, split };
    }
  }
}

export function error(image: Capture, q?: Quad) {
  const { truth, width: w, height: h } = image;
  if (!truth || !q) return 1;
  return (
    Math.max(...q.map(({ x, y }, i) => Math.hypot((x - truth[i].x) * w, (y - truth[i].y) * h))) /
    Math.max(w, h)
  );
}
