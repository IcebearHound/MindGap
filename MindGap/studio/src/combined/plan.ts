import { align } from '../alignment/index.ts';
import type { Wave } from '../core/media.ts';
import {
  blank,
  newAttachment,
  parsePackage,
  type Cue,
  type FileSet,
  type Lesson,
  type Slide,
  type Workspace,
} from '../core/model.ts';
import { normalizeCues } from '../core/timeline.ts';
import { precise } from '../core/time.ts';

export type Materials = {
  audio?: { file: File; wave: Wave };
  caption?: { file: File; cues: Cue[] };
};

// No IDs, writes or player changes during review. Always normalize from the
// original timestamps, even after the recording has been changed or removed.
export function reviewImport(slides: Slide[], { audio, caption }: Materials) {
  const raw = caption?.cues ?? [];
  const length = audio?.wave.duration;
  if (length != null && (!Number.isFinite(length) || length <= 0 || length > 604800))
    throw Error('录音时长无效或超过 7 天，请更换录音。');
  if (raw.length > 100000 || raw.some((c) => c.text.length > 500000))
    throw Error('字幕过多或单段文字太长，请按课时拆分。');

  // normalizeCues also handles open-ended TXT timestamps. Reject real
  // overruns *before* it can shorten an explicit end to fit the recording.
  let tail = 0;
  let overlap = false;
  const ranged = caption && /\.(srt|vtt)$/i.test(caption.file.name);
  for (const [i, c] of raw.entries()) {
    // With a missing blank line the shared reader can leave the next timing
    // line in this cue's body. Don't preview or commit the two as one.
    if (/\d{1,2}:\d{2}(?:[.,]\d{1,3})?\s*-->\s*\d{1,6}:\d{2}/.test(c.text))
      throw Error('第 ' + (i + 1) + ' 段中还有时间戳，请在相邻字幕之间留一个空行。');
    if (ranged && c.end === c.start) throw Error('第 ' + (i + 1) + ' 段字幕起止时间相同，请修正后重新选择。');
    if (c.start < tail) overlap = true;
    if (length != null && (c.start >= length || c.end > length))
      throw Error(
        '第 ' +
          (i + 1) +
          ' 段字幕（' +
          precise(c.start) +
          '–' +
          precise(c.end) +
          '）超出录音时长 ' +
          precise(length) +
          '。请更换或移除其中一个文件。',
      );
    tail = Math.max(tail, c.end);
  }
  const last = raw.at(-1);
  const openEnd = last && last.end === last.start;
  const duration = length ?? (openEnd ? Math.max(tail, last.start + 2) : tail);
  if (duration > 604800) throw Error('字幕时间超过 7 天，请检查时间戳或按课时拆分。');
  const cues = caption
    ? normalizeCues(
        raw.map((c) => ({ ...c, origin: 'import' })),
        duration,
      )
    : [];
  const rows = align(slides, cues, { duration });
  let cursor = 0;
  const pages = rows.map((row, page) => {
    while (cursor < cues.length && cues[cursor].start < row.start) cursor++;
    return {
      page,
      row,
      first: cues[cursor]?.start < row.end ? cues[cursor].text : undefined,
      matched: row.method === 'text' && row.confidence >= 0.55,
    };
  });
  return {
    audio: audio?.file,
    caption: caption?.file,
    timing: { cues, duration, peaks: audio?.wave.peaks ?? [] },
    pages,
    review: pages.filter((p) => !p.matched).length,
    openEnd,
    overlap,
  };
}

export type Review = ReturnType<typeof reviewImport>;

// Construct the whole new lesson off-store. replaceWorkspace is responsible
// for the single revision-checked transaction over metadata and all files.
export function includeMaterials(w: Workspace, base: Lesson, deckFiles: FileSet, plan: Review) {
  if (w.pending) throw Error('请先结束并保存录音。');
  if (w.lessons.length >= 2000) throw Error('课堂已达上限，请先备份并整理资料。');
  const lesson = { ...base, ...plan.timing, files: [...base.files] };
  const files = new Map(deckFiles);
  for (const kind of ['audio', 'caption'] as const) {
    const f = plan[kind];
    if (!f) continue;
    const ref = newAttachment(f, f.name, kind);
    lesson.files.push(ref);
    files.set(ref.id, f);
    if (kind === 'audio') lesson.audio = ref.id;
  }
  parsePackage({ ...blank(), active: lesson.id, lessons: [lesson] });
  return { next: { ...w, active: lesson.id, lessons: [lesson, ...w.lessons] }, files };
}
