export interface Cue {
  start: number;
  end: number;
  text: string;
}
export interface Waveform {
  duration: number;
  peaks: number[];
}
export type Progress = (fraction: number, message: string) => void;
export interface Request {
  file: Blob;
  kind: 'speech' | 'photo' | 'probe';
  base: string;
  hints?: string[];
}
export type Reply =
  | { type: 'progress'; fraction: number; message: string }
  | { type: 'error'; message: string }
  | { type: 'result'; value: Cue[] | string | Waveform }
  | { type: 'decode' };
export class PerceptionError extends Error {}
