import { onDemand } from '../ui/onDemand.tsx';
import { isBusy, pause } from '../core/media.ts';
import { sheet, toast } from '../core/navigation.ts';
import { data } from '../core/vault.ts';
import { stops, type Stop } from './session.ts';

const Session = onDemand(() => import('./Session.tsx'));

export function rewind(sample: boolean, from?: Stop, scope?: Stop[]) {
  if (isBusy()) return toast('保存本次录音后再复盘。', 'info');
  const order = stops(data().lessons, sample, from, scope);
  if (!order.length) return toast('待解决的疑问已清空。', 'ok');
  pause();
  sheet('疑问复盘', <Session order={order} sample={sample} />, 'xl');
}
