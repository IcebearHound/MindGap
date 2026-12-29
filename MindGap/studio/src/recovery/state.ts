import { create } from 'zustand';
import type { StoredWorkspace } from '../core/model.ts';

// The optional receipt travels with the IDB transaction, never inside exports,
// cloud sync, the classroom model or the user's undo history.
export type Receipt = { id: string; slots: [string, string][] };
export type Active = { revision: number; workspace: StoredWorkspace; receipt?: Receipt };
export type Copy = {
  id: string;
  revision: number;
  at: number;
  lessons: number;
  count: number;
  bytes: number;
  index: number;
};
export type Inspection = {
  known: boolean;
  disabled: boolean;
  damaged?: boolean;
  copy?: Copy;
};
export type Protection = {
  phase: 'absent' | 'off' | 'updating' | 'ready' | 'failed' | 'damaged' | 'changing';
  copy?: Copy;
  progress?: number;
};
export const useProtection = create<Protection>(() => ({ phase: 'absent' }));
