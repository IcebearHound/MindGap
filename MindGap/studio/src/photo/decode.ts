import type { Quad, Ratio, Size } from './geometry.ts';

export type Render = { points: Quad; turn: number; ratio: Ratio; enhance: boolean };
export type Request =
  | { kind: 'detect'; image: ImageBitmap }
  | { kind: 'open'; file: Blob; suggest?: boolean; hints?: boolean }
  | { kind: 'prepare'; file: Blob; points?: Quad; verify?: boolean }
  | ({ kind: 'render' } & Render);
export type Suggestion = Quad | 'unclear' | 'several';
export type Reply =
  | { kind: 'detected'; suggestion: Suggestion }
  | { kind: 'opened'; image: ImageBitmap; size: Size; suggestion?: Suggestion; hints: Quad[] }
  | { kind: 'result'; photo: Blob; size: Size; points?: Quad; candidate?: boolean }
  | { kind: 'unchanged'; reason: 'unclear' | 'several' }
  | { kind: 'error'; message: string };
