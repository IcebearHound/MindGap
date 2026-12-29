import type { Prefs } from '../core/model.ts';
import { platform } from '../core/native.ts';

export function engineName(p: Prefs) {
  return p.model === '@qwen' ? 'Qwen3 · 本机' : p.model && platform === 'windows' ? p.model : '语义导学';
}
