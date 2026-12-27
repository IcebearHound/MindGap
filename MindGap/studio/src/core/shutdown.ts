import { pause, isBusy } from './media.ts';
import { ui } from './navigation.ts';
import { data, flush, useSpace } from './vault.ts';
import { transferPending, useLink } from '../link/session.ts';
import { useCloud } from '../network/sync.ts';

export async function saveBeforeExit() {
  if (isBusy()) return 'failed';
  pause();
  await flush();
  if (isBusy() || useSpace.getState().save !== 'idle' || data().pending) return 'failed';
  const draft =
    transferPending() ||
    useLink.getState().photoDraft ||
    useCloud.getState().busy ||
    ui().layers.some((layer) => layer.dirty?.()) ||
    document.querySelector('[data-unsaved="true"]');
  return draft ? 'draft' : 'saved';
}
