import { z } from 'zod';
import type { Lesson, Note } from '../core/model.ts';
import { clock } from '../core/time.ts';
import { encode, stringOf, utf8 } from '../network/codec.ts';

// The *accepted* file, not the invitation, carries the location. Old clients
// display this as a normal text memo. Never interpret a footer in an ordinary note.
export const positionName = '课堂位置便笺.txt';
export const memoLimit = 10000;
const marker = '\n\n📍 课堂位置：';
const label = z
  .string()
  .min(1)
  .max(200)
  .refine((s) => !!s.trim())
  .regex(/^[^\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]+$/);
const place = z.strictObject({
  course: label,
  title: label,
  page: z.number().int().min(0).max(19999),
  time: z
    .number()
    .int()
    .min(0)
    .max(7 * 86400),
});
export type Place = z.infer<typeof place>;
export type PositionMemo = Place & { text: string; version: string };
export const reference = (p: Place) => 'P' + (p.page + 1) + ' · ' + clock(p.time);

export function capturePosition(l: Lesson, at: { page: number; time: number }): Place {
  const parsed = place.safeParse({
    course: l.course,
    title: l.title,
    page: at.page,
    time: Math.floor(at.time),
  });
  if (!parsed.success || !l.slides[at.page] || at.time > l.duration)
    throw Error('无法附上这处位置。请检查课堂名称、页码和时长，或只发文字。');
  return parsed.data;
}

function readable(p: Place, text: string) {
  return text + marker + reference(p) + '\n课程：' + p.course + '\n课堂：' + p.title;
}

// The same lesson ID can survive a page replacement. Compare the target
// revision without sending its text, the attachment IDs or the lesson ID.
// This is a compatibility check, not proof of the sender's identity.
async function version(l: Lesson, p: Place, text: string) {
  const slide = l.slides[p.page];
  const revision = [
    l.id,
    l.deck,
    l.audio,
    l.slides.length,
    slide.title,
    slide.text,
    slide.source,
    l.anchors[p.page],
  ];
  const bytes = utf8(JSON.stringify(['MG/position/1', readable(p, text), revision]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return encode(new Uint8Array(digest, 0, 16));
}

export function unchanged(before: Lesson, now: Lesson | undefined, p: Place): now is Lesson {
  return (
    !!now &&
    now.id === before.id &&
    now.title === p.title &&
    now.course === p.course &&
    now.slides.length === before.slides.length &&
    now.slides[p.page] === before.slides[p.page] &&
    now.deck === before.deck &&
    now.audio === before.audio &&
    now.anchors[p.page] === before.anchors[p.page] &&
    now.duration >= p.time
  );
}

function checkText(text: string) {
  if (!text.trim()) throw Error('请先输入便笺。');
  if (text.length > memoLimit) throw Error('便笺最多 10,000 字。请缩短文字或改用文件。');
}

export async function makeMemo(value: string, attached?: { lesson: Lesson; at: Place }) {
  const text = value.trim();
  checkText(text);
  const type = 'text/plain';
  if (!attached) return new File([text], '课堂便笺.txt', { type });
  if (text.includes(marker)) throw Error('文字中已有课堂位置，请删除旧位置或只发文字。');
  const { lesson, at } = attached;
  const p = capturePosition(lesson, at);
  if (p.title !== at.title || p.course !== at.course || p.time !== at.time)
    throw Error('课堂已变化，请重新附上位置。');
  const body = readable(p, text) + '\n位置校验：MG1.' + (await version(lesson, p, text));
  return new File([body], positionName, { type });
}

const malformed = () => Error('无法核对便笺格式，请让对方重发，或另存文件查看。');
export async function readMemo(file: File): Promise<{ text: string; position?: PositionMemo }> {
  if (!file.size || file.size > 64000) throw malformed();
  let body: string;
  try {
    body = stringOf(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw malformed();
  }
  if (file.name !== positionName) {
    checkText(body);
    return { text: body };
  }
  const parts = body.split(marker);
  if (file.type !== 'text/plain' || parts.length !== 2) throw malformed();
  const [text, footer] = parts;
  checkText(text);
  const lines = footer.split('\n');
  const coords = /^P([1-9]\d{0,4}) · (?:(\d{1,3}):)?(\d\d):(\d\d)$/.exec(lines[0]);
  const stamp = /^位置校验：MG1\.([A-Za-z0-9_-]{22})$/.exec(lines[3]);
  if (lines.length !== 4 || !coords || !stamp) throw malformed();
  const result = place.safeParse({
    page: Number(coords[1]) - 1,
    time: Number(coords[2] || 0) * 3600 + Number(coords[3]) * 60 + Number(coords[4]),
    course: lines[1].slice(3),
    title: lines[2].slice(3),
  });
  if (!result.success || body !== readable(result.data, text) + '\n' + lines[3]) throw malformed();
  return { text, position: { ...result.data, text, version: stamp[1] } };
}

export async function locateMemo(
  p: PositionMemo,
  lessons: Lesson[],
): Promise<{ lesson?: Lesson; reason?: string }> {
  const same = lessons.filter((l) => l.title === p.title && l.course === p.course);
  if (!lessons.length) return { reason: '本机还没有课堂。先传入这节课，再从收件箱打开便笺。' };
  if (!same.length) return { reason: '本机没有同名课堂。请先同步这节课，或手动选择课堂。' };
  // Bound work on untrusted input, even for a library full of identically named copies.
  if (same.length > 12) return { reason: '本机有多节同名课堂，请手动选择。' };
  const pages = same.filter((l) => l.slides[p.page]);
  if (!pages.length) return { reason: '本机课件没有这一页，请核对课件版本。' };
  const found: Lesson[] = [];
  for (const l of pages) if ((await version(l, p, p.text)) === p.version) found.push(l);
  if (found.length !== 1) return { reason: '同名课堂或课件版本不一致，无法确认原页。' };
  if (p.time > found[0].duration) return { reason: '位置超出了本机课堂时长，请核对录音版本。' };
  return { lesson: found[0] };
}

export const alreadySaved = (l: Lesson, p: PositionMemo): Note | undefined =>
  l.notes.find((n) => n.type === 'note' && n.text === p.text && n.pinnedPage === p.page && n.time === p.time);
