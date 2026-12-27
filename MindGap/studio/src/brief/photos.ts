import { type Lesson, type Note, noteLabels } from '../core/model.ts';

export const photoSearch = '板书里搜：';

export function isClassPhoto(note: Note) {
  return note.type === 'photo' && !!note.file && !note.sample;
}

export function photoShortcut(lessons: Lesson[], today: string) {
  let earlier = false;
  for (const lesson of lessons) {
    for (const note of lesson.notes) {
      if (!isClassPhoto(note)) continue;
      if (note.created === today) return '今天的板书';
      earlier = true;
    }
  }
  return earlier ? '全部板书' : undefined;
}

// Keep dates, course names and intents inside a quoted phrase literal.
// "上周的板书里搜：明天的作业" must not open tomorrow's agenda.
export function photoTerm(text: string) {
  if (!/板书|黑板照|照片/.test(text)) return;
  const quoted = /[「“"『]([^”」"』\n]{1,80})[」”"』]/.exec(text);
  if (quoted?.[1].trim() && /板书|黑板照|照片/.test(text.replace(quoted[0], '')))
    return { value: quoted[1].trim(), rest: text.replace(quoted[0], '') };
  const prefix =
    /(?:板书|黑板照|照片)(?:里|中)?(?:[：:]|(?:搜(?:索)?|查找|找一下)\s*[：:]?)\s*([^\n]{1,80})$/.exec(text);
  if (prefix?.[1].trim()) return { value: prefix[1].trim(), rest: text.slice(0, -prefix[1].length) };
  const contains = /(?:包含|含有|写着|写了|带有)(.{1,60}?)的(?:课堂)?(?:板书|黑板照|照片)/.exec(text);
  if (contains?.[1].trim()) return { value: contains[1].trim(), rest: text.replace(contains[0], '板书') };
}

// OCR can add spaces, line breaks, or full-width ASCII. Keep operators,
// superscripts and the displayed spelling; "x²" must not turn into "x2".
const key = (s: string) =>
  s
    .replace(/\s/g, '')
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[A-Z]/g, (c) => c.toLowerCase());

export function photoHit(n: Note, phrase: string) {
  const term = key(phrase);
  if (!term) return;
  const sources = [
    ['识别文字', n.ocr],
    ['笔记', n.text.trim() === noteLabels.photo ? '' : n.text],
  ] as const;
  for (const [kind, source] of sources) {
    if (!source) continue;
    const index = key(source).indexOf(term);
    if (index < 0) continue;
    let start = 0,
      end = 0,
      offset = 0;
    for (const char of source.matchAll(/\S/g)) {
      if (offset === index) start = char.index;
      if (++offset === index + term.length) {
        end = char.index + 1;
        break;
      }
    }
    const before = [...source.slice(0, start).trimStart()];
    const after = [...source.slice(end).trimEnd()];
    return {
      kind,
      before: (before.length > 16 ? '…' : '') + before.slice(-16).join(''),
      matched: source.slice(start, end),
      after: after.slice(0, 28).join('') + (after.length > 28 ? '…' : ''),
    };
  }
}
