import { change, data, flush, getLesson, useSpace } from '../core/vault.ts';
import { current, newAttachment, uid } from '../core/model.ts';
import { currentPlace, isBusy, player } from '../core/media.ts';
import { today } from '../core/time.ts';
import type { Offer } from './files.ts';

export type Spot = { lesson: string; page: number; time: number; deck?: string };
export type KeptPhoto = { delivery: string; lesson: string; note: string; page: number; time: number };
export const currentClass = () => {
  const w = data();
  return w.pending ? w.lessons.find((v) => v.id === w.pending?.lesson) : current(w);
};
export function locationNow(): Spot | undefined {
  const l = currentClass();
  return l ? { lesson: l.id, ...currentPlace(l), deck: l.deck } : undefined;
}
export function watchClass(id: string, end: () => void) {
  return useSpace.subscribe(() => {
    if (currentClass()?.id !== id) end();
  });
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
  } finally {
    image.close();
  }
}
// Stamp the recipient's page as soon as the offer arrives. An image can take
// many seconds to cross a BLE link; it must never drift to the next slide.
export async function placePhoto(
  file: File,
  delivery: string,
  spot: Spot,
  stillAllowed: () => boolean,
): Promise<KeptPhoto> {
  await checkImage(file);
  const l = getLesson(spot.lesson);
  if (!stillAllowed() || currentClass()?.id !== l.id || l.deck !== spot.deck || !l.slides[spot.page])
    throw Error('接收课堂已切换。');
  const live = isBusy() && player().id === l.id;
  const time = Math.min(spot.time, live ? Math.max(l.duration, player().time) : l.duration);
  const photo = newAttachment(file, file.name, 'photo');
  const note = uid();
  change(
    l.id,
    (x) => {
      if (live) x.duration = Math.max(time + 1, x.duration);
      x.files.push(photo);
      x.notes.push({
        id: note,
        type: 'photo',
        text: '课堂照片',
        file: photo.id,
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
