import { change, data, flush, getLesson, useSpace } from '../core/vault.ts';
import { current, newAttachment, uid, type Lesson } from '../core/model.ts';
import { currentPlace, isBusy, player } from '../core/media.ts';
import { today } from '../core/time.ts';
import { makeMarker, type MarkerKind } from '../core/markers.ts';
import { incomingBoard } from '../photo/prepare.ts';
import type { Offer } from './files.ts';
import { matchesSpot, spotAt, type Spot } from './photoInvite.ts';
import { beforeExpiry, unchangedMark, type MarkTarget } from './markText.ts';

export type KeptNote = { delivery: string; lesson: string; note: string; page: number; time: number };
export const currentClass = () => {
  const w = data();
  return w.pending ? w.lessons.find((v) => v.id === w.pending?.lesson) : current(w);
};
export function locationNow(): Spot | undefined {
  const l = currentClass();
  return l ? spotAt(l, currentPlace(l), data().pending?.id) : undefined;
}
export function photoCurrent(spot: Spot, lesson: Lesson | undefined = currentClass()) {
  const p = player();
  return (
    matchesSpot(spot, lesson, data().pending?.id) &&
    (spot.take
      ? p.id === spot.lesson && (p.recording === 'live' || p.recording === 'paused') && spot.time <= p.time
      : !isBusy())
  );
}
export function watchPhoto(spot: Spot, end: () => void) {
  return useSpace.subscribe(() => {
    if (!photoCurrent(spot)) end();
  });
}
export function watchClass(id: string, end: () => void) {
  return useSpace.subscribe(() => {
    if (currentClass()?.id !== id) end();
  });
}
export function prepareMarker(kind: MarkerKind) {
  const lesson = currentClass();
  if (!lesson) return;
  const at = currentPlace(lesson);
  const taking = isBusy() && player().id === lesson.id;
  const note = makeMarker(lesson, at, taking, kind);
  // Class titles, recording identifiers and note contents stay on this device.
  return {
    lesson: lesson.id,
    title: lesson.title,
    deck: lesson.deck,
    audio: lesson.audio,
    session: data().pending?.id,
    pageTitle: lesson.slides[at.page].title,
    slide: lesson.slides[at.page],
    at,
    note,
  };
}
export type PreparedMark = NonNullable<ReturnType<typeof prepareMarker>>;
export function markCurrent(target: MarkTarget) {
  return (
    beforeExpiry(target.expires) &&
    unchangedMark(target, currentClass(), data().pending?.id) &&
    photoCurrent(target.spot)
  );
}
export function bindMarker(mark: PreparedMark, expires: number): MarkTarget | undefined {
  const l = currentClass();
  if (
    !l ||
    l.id !== mark.lesson ||
    l.slides[mark.at.page] !== mark.slide ||
    l.deck !== mark.deck ||
    l.audio !== mark.audio
  )
    return;
  // Use the persisted marker's rewind, not the playhead or rounded receipt.
  const spot = spotAt(l, { page: mark.at.page, time: mark.note.time }, mark.session);
  if (!spot) return;
  const target = { key: crypto.randomUUID(), spot, note: mark.note, expires };
  if (markCurrent(target)) return target;
}
export async function placeMarker(mark: PreparedMark, delivery: string): Promise<KeptNote> {
  const l = currentClass();
  const { note, at } = mark;
  if (
    !l ||
    l.id !== mark.lesson ||
    l.deck !== mark.deck ||
    l.audio !== mark.audio ||
    data().pending?.id !== mark.session ||
    l.slides[at.page]?.title !== mark.pageTitle
  ) {
    throw Error('课堂或录音已切换，请重新标记。');
  }
  change(l.id, (x) => {
    if (!x.audio || mark.session) x.duration = Math.max(x.duration, at.time + 1);
    x.notes.push(note);
  });
  await flush();
  return { delivery, lesson: l.id, note: note.id, page: at.page, time: note.time };
}
export function eligible(o: Offer, spent: number) {
  return (
    o.kind === 'photo' &&
    o.size <= 16 * 1024 * 1024 &&
    spent + o.size <= 64 * 1024 * 1024 &&
    ((o.type === 'image/jpeg' && /\.jpe?g$/i.test(o.name)) ||
      (o.type === 'image/png' && /\.png$/i.test(o.name)) ||
      (o.type === 'image/webp' && /\.webp$/i.test(o.name)))
  );
}
async function checkImage(file: File) {
  const raw = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const allowed =
    file.type === 'image/jpeg'
      ? raw[0] === 255 && raw[1] === 216 && raw[2] === 255
      : file.type === 'image/png'
        ? [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => raw[i] === v)
        : String.fromCharCode(...raw.slice(0, 4)) === 'RIFF' &&
          String.fromCharCode(...raw.slice(8, 12)) === 'WEBP';
  if (!allowed) throw Error('图片格式与文件名不一致。');
  const image = await createImageBitmap(file);
  try {
    if (!image.width || !image.height || image.width * image.height > 50_000_000)
      throw Error('这张图片过大，请手动处理。');
    return await incomingBoard(image);
  } finally {
    image.close();
  }
}
// Revalidate *after* the asynchronous decode. Never move an incoming photo to
// another page, another recording or a truncated time to make it fit.
export async function placePhoto(
  file: File,
  delivery: string,
  spot: Spot,
  stillAllowed: () => boolean,
): Promise<KeptNote> {
  const board = await checkImage(file);
  const l = getLesson(spot.lesson);
  if (!stillAllowed() || !photoCurrent(spot)) throw Error('接收课堂已切换。');
  const { time } = spot;
  const photo = newAttachment(file, file.name, 'photo');
  const note = uid();
  change(
    l.id,
    (x) => {
      if (spot.take) x.duration = Math.max(time + 1, x.duration);
      x.files.push(photo);
      x.notes.push({
        id: note,
        type: 'photo',
        text: '课堂照片',
        file: photo.id,
        board,
        time,
        pinnedPage: spot.page,
        star: false,
        updated: Date.now(),
        created: today(),
      });
    },
    new Map([[photo.id, file]]),
  );
  await flush();
  return { delivery, lesson: l.id, note, page: spot.page, time };
}
