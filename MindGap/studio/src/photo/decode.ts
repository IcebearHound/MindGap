import type { Quad, Ratio, Size } from './geometry.ts';

export type Render = { points: Quad; turn: number; ratio: Ratio; enhance: boolean };
export type Request = { kind: 'open'; file: Blob } | ({ kind: 'render' } & Render);
export type Reply =
  | { kind: 'opened'; image: ImageBitmap; size: Size }
  | { kind: 'result'; photo: Blob; size: Size }
  | { kind: 'error'; message: string };
