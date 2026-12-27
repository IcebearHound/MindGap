import { isDemoAudio, noteLabels, type Lesson, type Note } from '../core/model.ts';
import { revisions } from '../core/corrections.ts';
import { pageOf, segmentAt, segmentsOf } from '../core/timeline.ts';
import type { Quad } from '../photo/geometry.ts';
import { clock } from '../core/time.ts';

export const mib = 1024 * 1024;
export const limit = {
  notes: 200,
  chars: 240000,
  photos: 16,
  photo: 32 * mib,
  audio: 300 * mib,
  seconds: 180,
  result: 18 * mib,
};
export type Choices = {
  ids: ReadonlySet<string>;
  title: string;
  photos: boolean;
  slides: boolean;
  audio: boolean;
};
export type Interval = { from: number; to: number; at: number };
export type Entry = {
  kind: string;
  old: boolean;
  pair?: number;
  question: boolean;
  time: number;
  text: string;
  image?: string;
  visit?: number;
  clip?: Interval;
};
type Chapter = { page: number; point: string; notes: Entry[] };
export type Plan = {
  title: string;
  chapters: Chapter[];
  total: number;
  images: Map<string, boolean | { source: string; points: Quad }>;
  clips: Interval[];
  duration: number;
  whole: boolean;
};

export const tooLarge = '讲义超过 18 MB，请减少图片或原声片段后重试。';
export function stamp(seconds: number) {
  const ms = Math.round(seconds * 1000);
  const fraction = String(ms % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return clock(ms / 1000) + (fraction ? '.' + fraction : '');
}
export function clean(s: string) {
  // Keep the visible text. Strip file-confusing direction overrides and controls.
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '');
}
function point(text: string) {
  const visible = clean(text)
    .split(/(?:演讲者备注|讲者备注|演讲备注|演示者备注|speaker notes)\s*[:：]/i, 1)[0]
    .trim();
  return visible.length > 360 ? visible.slice(0, 359).replace(/[\uD800-\uDBFF]$/u, '') + '…' : visible;
}
export function picture(n: Note) {
  return (n.type === 'photo' || n.type === 'ink') && !!n.file;
}

// Only number pairs within the supplied set. The private picker can show
// all matches; the paper must not reveal links or gaps from omitted notes.
export function describeNotes(l: Lesson, notes: Note[]) {
  const { current, responses } = revisions(l);
  const pairs = new Map<string, number>();
  if (current.size) {
    const ids = new Set(notes.map((n) => n.id));
    let group = 0;
    for (const n of notes) {
      const matches = current.get(n.id)?.filter((r) => ids.has(r.id));
      if (!matches?.length) continue;
      pairs.set(n.id, ++group);
      for (const r of matches) pairs.set(r.id, group);
    }
  }
  return (n: Note) => {
    const old = current.has(n.id);
    const kind = old
      ? '旧记（已订正）'
      : responses.has(n.id)
        ? '本人订正'
        : n.response
          ? '本人作答'
          : noteLabels[n.type];
    return { kind, old, pair: pairs.get(n.id) };
  };
}

function interval(l: Lesson, n: Note) {
  const from = Math.max(0, Math.ceil((n.time - 3) * 1000) / 1000);
  const to = Math.floor(Math.min(l.duration, n.time + 12) * 1000) / 1000;
  if (!Number.isFinite(n.time) || n.time < 0 || n.time > l.duration || to - from < 0.05)
    throw Error('笔记时间超出录音，请先核对位置，或关闭原声片段。');
  return { from, to, at: 0 };
}

// The file contains only the union of the disclosed ranges. Each note retains
// its own narrower start and end in that compact, concatenated audio track.
function join(entries: Entry[]) {
  const clips: Interval[] = [];
  let duration = 0;
  for (const n of entries) {
    if (!n.clip) continue;
    const c = n.clip;
    const last = clips.at(-1);
    if (last && c.from <= last.to) {
      c.at = last.at + c.from - last.from;
      last.to = Math.max(last.to, c.to);
      duration = last.at + last.to - last.from;
    } else {
      c.at = duration;
      clips.push({ ...c });
      duration += c.to - c.from;
    }
  }
  duration = Math.round(duration * 1000) / 1000;
  if (duration > limit.seconds) throw Error('原声片段合计超过 3 分钟，请减少勾选的记录，或关闭原声。');
  return { clips, duration };
}

function local(l: Lesson, key: string, kind: 'audio' | 'photo' | 'ink') {
  return l.files.find((f) => f.id === key && f.kind === kind && f.id !== l.deck);
}

/** An allowlist, not a serialization of Lesson. Attachment identifiers here
 * are lookup handles for the encoder only. No reference text, OCR, author,
 * dates, task history, filenames, page titles or transcript are copied. */
export function plan(l: Lesson, c: Choices): Plan {
  const title = clean(c.title).trim();
  if (!title || title.length > 96) throw Error('请给讲义填写不超过 96 字的标题。');
  if (!c.ids.size) throw Error('请先勾选要放进讲义的记录。');
  if (c.ids.size > limit.notes) throw Error('一次最多选择 200 条记录，请分批导出。');
  const selected = l.notes.filter((n) => c.ids.has(n.id)).sort((a, b) => a.time - b.time);
  if (selected.length !== c.ids.size || new Set(selected.map((n) => n.id)).size !== selected.length)
    throw Error('所选记录已变化，请关闭后重新选择。');
  if (c.audio && !isDemoAudio(l)) {
    const track = l.audio && local(l, l.audio, 'audio');
    if (!track) throw Error('本课没有可用录音，请关闭原声或重新关联录音。');
    if (track.size > limit.audio) throw Error('录音超过 300 MB，请关闭原声或换一份小录音。');
  }
  const pages = new Map<number, Chapter>();
  const images: Plan['images'] = new Map();
  const entries: Entry[] = [];
  const describe = describeNotes(l, selected);
  let chars = 0;
  for (const n of selected) {
    const page = pageOf(l, n);
    if (!l.slides[page]) throw Error('笔记页码不在课件内，请先核对记录。');
    let chapter = pages.get(page);
    if (!chapter) {
      chapter = { page, point: c.slides ? point(l.slides[page].text) : '', notes: [] };
      chars += chapter.point.length;
      pages.set(page, chapter);
    }
    const entry: Entry = {
      time: n.time,
      ...describe(n),
      question: n.type === 'question',
      text: clean(n.text),
    };
    if (l.projection) {
      const segment = segmentAt(l, n.time);
      const visits = segmentsOf(l, page);
      if (segment.page === page && visits.length > 1) entry.visit = visits.indexOf(segment) + 1;
    }
    chars += entry.text.length;
    if (chars > limit.chars) throw Error('文字超过 24 万字，请分批导出或关闭课件摘录。');
    if (c.photos && picture(n)) {
      const descriptor = local(l, n.file!, n.type === 'ink' ? 'ink' : 'photo');
      if (!descriptor || n.file === l.audio) throw Error('选中的图片没有可用附件，请核对图片或关闭配图。');
      if (descriptor.size > limit.photo) throw Error('单张原图超过 32 MB，请换用小图或关闭配图。');
      // Two notes can refer to the same original with different framing.
      // Keep each selection distinct, including one full and one cropped.
      if (n.type === 'photo' && n.board) {
        entry.image = n.id;
        images.set(n.id, { source: descriptor.id, points: n.board });
      } else {
        entry.image = descriptor.id;
        images.set(descriptor.id, n.type === 'ink');
      }
      if (images.size > limit.photos) throw Error('一次最多带 16 张图片，请分批导出。');
    }
    if (c.audio) entry.clip = interval(l, n);
    chapter.notes.push(entry);
    entries.push(entry);
  }
  const { clips, duration } = join(entries);
  const whole =
    clips.length === 1 && clips[0].from === 0 && clips[0].to >= Math.floor(l.duration * 1000) / 1000;
  return {
    title,
    chapters: Array.from(pages.values()).sort((a, b) => a.page - b.page),
    images,
    clips,
    duration,
    whole,
    total: entries.length,
  };
}

export function nameOf(title: string) {
  return (
    '随课讲义 · ' +
    clean(title)
      .slice(0, 56)
      .replace(/[\\/:*?"<>|.\s]+/g, ' ')
      .trim() +
    '.html'
  );
}
