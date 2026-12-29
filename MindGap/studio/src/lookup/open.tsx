import { sheet } from '../core/navigation.ts';
import type { Turn } from '../core/model.ts';
import { onDemand } from '../ui/onDemand.tsx';

const Lookup = onDemand(() => import('./Lookup.tsx'));

export function findInLibrary(initial = '') {
  sheet('搜索全部资料', <Lookup initial={initial} />, 'l');
}

export function checkOriginals(lesson: string, turn: Turn) {
  sheet('查本课原文', <Lookup initial="" check={{ lesson, turn }} />, 'l');
}
