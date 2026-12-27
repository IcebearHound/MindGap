import type { FileState } from './files.ts';

// A local File reference only. Never retain an invitation or use the original
// pairing as an address: a retry must name the current pair and invitation.
type Original = { file: File; pairId: string | undefined };
export type HeldPhoto = Original & {
  stage: 'held';
  reason: 'unsent' | 'declined' | 'cancelled' | 'unconfirmed';
};
export type PhotoDraft =
  (Original & { stage: 'preparing' }) | (Original & { stage: 'sending'; id: string }) | HeldPhoto;

// Only outgoing mailbox events belong here. 'waiting' is emitted synchronously
// at offer time, before posting; the peer can reply before offer() resolves.
// No event means the connection (or preparation) ended.
export function trackPhoto(draft?: PhotoDraft, event?: FileState): PhotoDraft | undefined {
  if (!draft || draft.stage === 'held') return draft;
  const { file, pairId } = draft;
  if (!event)
    return { file, pairId, stage: 'held', reason: draft.stage === 'preparing' ? 'unsent' : 'unconfirmed' };
  if (event.file.kind !== 'photo') return draft;
  if (draft.stage === 'preparing')
    return event.state === 'waiting' ? { file, pairId, stage: 'sending', id: event.file.id } : draft;
  if (draft.id !== event.file.id || event.state === 'waiting' || event.state === 'progress') return draft;
  if (event.state === 'delivered') return;
  // A local cancel may cross the peer's final receipt on a full-duplex link.
  const reason =
    event.bytes < event.file.size && (event.state === 'declined' || event.state === 'cancelled')
      ? event.state
      : 'unconfirmed';
  return { file, pairId, stage: 'held', reason };
}
