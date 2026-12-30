import type { Lesson } from '../core/model.ts';
import { isBusy, pause, player } from '../core/media.ts';
import { sheet, toast } from '../core/navigation.ts';
import { onDemand } from '../ui/onDemand.tsx';
import { canListen } from '../pwa/status.ts';

const Listen = onDemand(() => import('./Listen.tsx'));
export function listen(l: Lesson, find = false) {
  if (isBusy()) return toast('请先保存课堂录音。', 'info');
  if (!canListen(l)) return toast('请先关联录音，或联网载入示例。', 'info');
  pause();
  const time = player().id === l.id ? player().time : l.pos;
  sheet('原声精听', <Listen lesson={l} start={Math.round(time * 10)} find={find} />, 'm');
}
