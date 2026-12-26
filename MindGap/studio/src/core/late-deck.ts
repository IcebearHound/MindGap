import {
  type Workspace,
  type Attachment,
  type Note,
  type Lesson,
  type Deck,
  type Source,
  uid,
  parsePackage,
  findLesson,
} from './model.ts';
import { pageAt, pageOf } from './timeline.ts';
import { excerpt } from './time.ts';

export const canAddDeck = (l: Lesson) => !l.sample && !l.deck && l.slides.length === 1 && !l.projection;

/** A placeholder is not a real slide. Give every time-linked artifact a new
 * location in one transaction. Keep the original writing even on a class
 * that began as a pasted page rather than a completely blank recording. */
export function deckPreview(l: Lesson, deck: Deck) {
  if (!canAddDeck(l)) throw Error('请在尚未关联课件的单页课堂补上课件。');
  if (!deck.slides.length || deck.slides.length > 20000) throw Error('请检查课件页数。');
  const timed = !!l.audio || l.cues.length > 0;
  const duration = timed ? l.duration : Math.max(l.duration, 60 * deck.slides.length);
  const existing = new Set(l.terms.map((t) => t.term));
  const terms = l.terms.concat(deck.terms.filter((t) => t.term && t.definition && !existing.has(t.term)));
  if (terms.length > 30000) throw Error('词条太多，请将课件分成几节。');
  const candidate: Lesson = { ...l, slides: deck.slides, duration, terms, anchors: {} };
  candidate.page = pageAt(candidate, l.pos);
  return candidate;
}
export function addDeck(
  w: Workspace,
  preview: Lesson,
  deckFile: Attachment,
  fixed: ReadonlyMap<string, number>,
) {
  const l = findLesson(w, preview.id);
  if (
    !canAddDeck(l) ||
    w.pending ||
    deckFile.kind !== 'deck' ||
    l.notes !== preview.notes ||
    l.cues !== preview.cues ||
    l.audio !== preview.audio
  )
    throw Error('课堂已经变化，请重新打开课件预览。');
  const timed = !!l.audio || l.cues.length > 0;
  const at = (t: number) => pageAt(preview, t);
  const notes = l.notes.map((n) => ({ ...n, pinnedPage: fixed.get(n.id) ?? (timed ? undefined : 0) }));
  if (l.slides[0].text.trim()) {
    const text = l.slides[0].text;
    const saved: Note = {
      id: uid(),
      time: 0,
      created: l.date,
      type: 'note',
      text,
      star: false,
      pinnedPage: 0,
      updated: Date.now(),
      refs: [
        {
          kind: '笔记',
          label: '关联前 · ' + excerpt(l.slides[0].title, 100),
          lesson: l.id,
          page: 0,
          time: 0,
          quote: excerpt(text, 340),
        },
      ],
    };
    notes.push({ ...saved, pinnedPage: 0 });
  }
  const byNote = new Map(notes.map((n) => [n.id, pageOf(preview, n)]));
  const locate = (t: number, note?: string) => (note && byNote.has(note) ? byNote.get(note)! : at(t));
  const remap = (s: Source) => (s.lesson === l.id ? { ...s, page: locate(s.time, s.note) } : s);
  const cards = l.cards.map((c) => ({ ...c, page: locate(c.time, c.note) }));
  const byCard = new Map(cards.map((c) => [c.id, c.page]));
  const next = {
    ...preview,
    deck: deckFile.id,
    files: l.files.concat(deckFile),
    cards,
    notes,
    updated: Date.now(),
    attempts: l.attempts.map((a) => ({ ...a, page: byCard.get(a.card) ?? 0 })),
    history: l.history.map((h) => ({ ...h, page: locate(h.time, h.note) })),
  };
  const candidate: Workspace = {
    ...w,
    lessons: w.lessons.map((source) => {
      const x = source.id === l.id ? next : source;
      return {
        ...x,
        notes: x.notes.map((n) => (n.refs ? { ...n, refs: n.refs.map(remap) } : n)),
        history: x.history.map((h) => (h.refs.length ? { ...h, refs: h.refs.map(remap) } : h)),
        cards: x.cards.map((c) =>
          c.basis?.refs.length ? { ...c, basis: { ...c.basis, refs: c.basis.refs.map(remap) } } : c,
        ),
      };
    }),
    events: w.events.map((e) =>
      e.lesson === l.id && e.card && byCard.has(e.card) ? { ...e, page: byCard.get(e.card) } : e,
    ),
    journals: w.journals.map((j) => ({ ...j, items: j.items.map(remap) })),
  };
  parsePackage(candidate);
  return candidate;
}
