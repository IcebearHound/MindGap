import type { Decision } from './acoustic.ts';

export const maxClipBytes = 20 * 1024 * 1024;
export interface Locate {
  kind: 'locate';
  lesson?: Blob;
  sample: Blob | string;
}
export interface Candidate {
  start: number;
  groups: number;
  review?: number;
  bars: number[];
}
export interface Matches {
  kind: Decision;
  seconds: number;
  snippet?: Blob;
  bars: number[];
  candidates: Candidate[];
  indexed: boolean;
}
export type Answer = { percent: number } | { message: string } | { matches: Matches };
