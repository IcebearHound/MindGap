import type { Lesson, Slide } from '../core/model.ts';

// Only the random id travels. Keep the exact playhead (not the displayed second)
// and a reference to the immutable page, not a copy of the whole lesson.
export type Spot = {
  lesson: string;
  title: string;
  deck?: string;
  audio?: string;
  take?: string;
  page: number;
  time: number;
  slide: Slide;
  pages: number;
};
export function spotAt(l: Lesson, at: { page: number; time: number }, take?: string): Spot | undefined {
  const slide = l.slides[at.page];
  if (!slide || !Number.isFinite(at.time) || at.time < 0 || (!take && at.time > l.duration)) return;
  return {
    lesson: l.id,
    title: l.title,
    deck: l.deck,
    audio: l.audio,
    take,
    page: at.page,
    time: at.time,
    slide,
    pages: l.slides.length,
  };
}
export function matchesSpot(spot: Spot, lesson?: Lesson, take?: string) {
  return (
    lesson?.id === spot.lesson &&
    lesson.deck === spot.deck &&
    lesson.audio === spot.audio &&
    take === spot.take &&
    lesson.slides.length === spot.pages &&
    lesson.slides[spot.page] === spot.slide &&
    (!!take || spot.time <= lesson.duration)
  );
}

export const invitationLife = 3 * 60_000;
export type PhotoQuestion = { id: string; anchored: boolean; expires: number };
export type PhotoInvite = { id: string; expires: number; spot: Spot; grant?: () => void };

// A tagged photo never falls back to "where I am now". A grant is the
// subscription created by one specific opt-in; off → on is a different grant.
export function photoTarget(
  photoFor: string | undefined,
  invite: PhotoInvite | undefined,
  current: Spot | undefined,
  grant: PhotoInvite['grant'],
) {
  if (!photoFor) return { spot: current, grant };
  if (!invite || photoFor !== invite.id || Date.now() >= invite.expires) return;
  return { spot: invite.spot, grant: invite.grant === grant ? grant : undefined, expires: invite.expires };
}
