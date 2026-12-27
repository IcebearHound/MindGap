import type { FileState } from './files.ts';

// A board-only draft holds the rendered copy, never its source. A retry
// must name the current pair and invitation, not reuse old addressing.
type Source = { file: File; pairId: string | undefined; boardOnly?: true };
export type HeldPhoto = Source & {
  stage: 'held';
  reason: 'unsent' | 'declined' | 'cancelled' | 'unconfirmed';
};
export type PhotoDraft =
  (Source & { stage: 'preparing' }) | (Source & { stage: 'sending'; id: string }) | HeldPhoto;

// Only outgoing mailbox events belong here. 'waiting' is emitted synchronously
// at offer time, before posting; the peer can reply before offer() resolves.
// No event means the connection (or preparation) ended.
export function trackPhoto(draft?: PhotoDraft, event?: FileState): PhotoDraft | undefined {
  if (!draft || draft.stage === 'held') return draft;
  const { file, pairId, boardOnly } = draft;
  const source = { file, pairId, boardOnly };
  if (!event)
    return { ...source, stage: 'held', reason: draft.stage === 'preparing' ? 'unsent' : 'unconfirmed' };
  if (event.file.kind !== 'photo') return draft;
  if (draft.stage === 'preparing')
    return event.state === 'waiting' ? { ...source, stage: 'sending', id: event.file.id } : draft;
  if (draft.id !== event.file.id || event.state === 'waiting' || event.state === 'progress') return draft;
  if (event.state === 'delivered') return;
  // A local cancel may cross the peer's final receipt on a full-duplex link.
  const reason =
    event.bytes < event.file.size && (event.state === 'declined' || event.state === 'cancelled')
      ? event.state
      : 'unconfirmed';
  return { ...source, stage: 'held', reason };
}
