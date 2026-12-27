import type { FileState } from '../link/files.ts';
import type { Inbox } from '../link/session.ts';
import { partnerKind } from './message.ts';

// This receipt can outlive the transfer in the originating editor. It must
// never keep the file, question, excerpts, or a lesson alive after disconnect.
export type Ticket = {
  pair: string;
  transfer: string;
  end?: 'declined' | 'cancelled' | 'failed' | 'saved' | 'removed' | 'expired';
};

type Draft = { source: { id: string }; brief: { page: number; question: string } };

export function sameDraft(r: Draft, lesson: string, page: number, text: string) {
  return r.source.id === lesson && r.brief.page === page && r.brief.question === text.trim();
}

// An inbound offer intentionally has no question id. Even if only one
// question is open, only inspect() can bind a received File to a request.
export function replies(
  { pairId, from, inbox }: { pairId?: string; from?: FileState; inbox: Inbox[] },
  verified?: File,
) {
  const answers = inbox.filter(
    (item) => pairId && item.pairId === pairId && partnerKind(item.offer) === 'answer',
  );
  const exact = verified && answers.find((item) => item.file === verified);
  const others = answers.filter((item) => item !== exact);
  const incoming =
    pairId &&
    from &&
    partnerKind(from.file) === 'answer' &&
    (from.state === 'waiting' || from.state === 'progress')
      ? from.state
      : undefined;
  return { incoming, exact, others };
}
