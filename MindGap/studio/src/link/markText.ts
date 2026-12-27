import type { Lesson, Note } from '../core/model.ts';
import { stringOf } from '../network/codec.ts';
import { matchesSpot, type Spot } from './photoInvite.ts';

export const lineLife = 5 * 60_000;
export const lineLimit = 240;
export const lineName = '随堂补充.txt';

export function lineText(value: string) {
  const text = value.trim();
  if (
    value.length > lineLimit ||
    !/[^\s\p{Cf}]/u.test(text) ||
    /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value)
  )
    throw Error('请写下 1 到 240 个字符，去掉特殊控制字符。');
  return text;
}

export function lineFile(value: string) {
  return new File([lineText(value)], lineName, { type: 'text/plain' });
}

export async function readLine(file: File) {
  if (file.name !== lineName || file.type !== 'text/plain' || file.size > lineLimit * 3)
    throw Error('补充内容格式不符。');
  return lineText(stringOf(new Uint8Array(await file.arrayBuffer())));
}

// The one-use return address is issued by the receiver after saving. The
// actual marker, its exact time and the immutable slide never leave here.
export type MarkTarget = {
  key: string;
  spot: Spot;
  note: Note;
  expires: number;
  delivery?: string;
  written?: Note;
};

export function unchangedMark(target: MarkTarget, lesson?: Lesson, take?: string) {
  const note = target.written ?? target.note;
  return (
    matchesSpot(target.spot, lesson, take) &&
    lesson?.title === target.spot.title &&
    lesson.notes.includes(note) &&
    note.pinnedPage === target.spot.page &&
    note.time === target.spot.time
  );
}

export function beforeExpiry(expires: number, now = Date.now()) {
  return now < expires && now >= expires - lineLife;
}

export function withLine(note: Note, text: string): Note {
  return { ...note, text: note.text + '\n' + lineText(text), updated: Date.now() };
}
