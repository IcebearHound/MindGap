import type { Cue, Lesson, Source } from '../core/model.ts';
import { blankIn, type Selection } from '../core/voice.ts';
import { boundsOf } from '../rewind/session.ts';

// A transcript can have overlapping, untimed or very long lines.
// Never quietly cut a different sentence or claim a partial line is whole.
export function forCue(l: Lesson, cue: Cue): { clip?: Selection; reason?: string } {
  if (!l.audio) return { reason: '这节课还没有录音' };
  const { from, to } = boundsOf(cue);
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || cue.end > l.duration)
    return { reason: '请先校对转写时间' };
  if (to - from > 260) return { reason: '超过 26 秒，可在疑问复盘里选段' };
  if (to - from < 4) return { reason: '不足 0.4 秒，可在疑问复盘里选段' };
  if (!cue.text.trim() || cue.text.length > 1800) return { reason: '请先把转写分成短句' };
  return { clip: { audio: l.audio, duration: l.duration, from, to } };
}

export function cueReference(l: Lesson, page: number, cue: Cue): Source {
  return { kind: '转写', lesson: l.id, page, time: cue.start, label: l.slides[page].title, quote: cue.text };
}

const stop = new Set(
  '今天 这个 那个 一个 一下 我们 你们 自己 可以 如果 什么 还是 但是 才能 会有 因为 所以 怎么 需要 得到 没有 就是 这里 这时 同学 他们 可能 时候 一种 它们 这样 大家 讲到 现在 然后 为了 已经 仍然 有个 再看 下面 注意 其实 之前 之后 讲解'.split(
    ' ',
  ),
);

// Every suggestion must be a literal substring. No model, server or
// paraphrase is involved, including for programming and maths expressions.
export function suggestions(text: string, terms: Lesson['terms']) {
  if (!text || text.length > 1800) return [];
  const values = new Set<string>();
  function offer(raw: string) {
    const word = raw.trim();
    if (values.size >= 5 || Array.from(word).length > 16 || stop.has(word)) return;
    if (blankIn(text, word)) values.add(word);
  }
  for (const { term } of terms) {
    if (term && term.length <= 32 && text.includes(term)) offer(term);
    if (values.size >= 5) break;
  }
  for (const token of text.match(/[A-Za-z_][\w]*(?:\([\w*]*\))?|[+-]?\d+(?:\.\d+)?%?/g) ?? []) offer(token);
  if (typeof Intl.Segmenter === 'function') {
    for (const s of new Intl.Segmenter('zh', { granularity: 'word' }).segment(text)) {
      if (s.isWordLike && Array.from(s.segment).length > 1) offer(s.segment);
      if (values.size >= 5) break;
    }
  }
  return [...values];
}
