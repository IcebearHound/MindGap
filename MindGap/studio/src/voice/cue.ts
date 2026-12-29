import type { Cue, Lesson, Slide, Source } from '../core/model.ts';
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
  '今天 这个 那个 一个 一下 我们 你们 自己 可以 如果 什么 还是 但是 才能 会有 因为 所以 怎么 需要 得到 没有 就是 这里 这时 同学 他们 可能 时候 一种 它们 这样 大家 讲到 现在 然后 为了 已经 仍然 有个 再看 下面 注意 其实 之前 之后 讲解 同一 不同 那么 什么样 等于 另一个 这个时候 我们要 知道 认为 举个 例子 大概 一起 看到 怎样 另外 结合'.split(
    ' ',
  ),
);

// Some system dictionaries split Chinese into individual characters. Look
// for maximal literal matches, not arbitrary windows of two or three Han
// characters. Don't slice a long passage at an arbitrary word boundary.
function sharedPhrases(text: string, context: string) {
  const phrases = new Set<string>();
  for (const [run] of text.matchAll(/\p{Script=Han}{2,}/gu)) {
    const chars = Array.from(run);
    for (let i = 0; i + 1 < chars.length; i++) {
      let phrase = chars[i] + chars[i + 1];
      if (!context.includes(phrase) || (i && context.includes(chars[i - 1] + phrase))) continue;
      let j = i + 2;
      while (j < chars.length && j - i <= 12 && context.includes(phrase + chars[j])) {
        phrase += chars[j++];
      }
      if (j - i > 12) continue;
      // Keep both ends intact (e.g. 和平, 总和, 存在). Discard fragments
      // starting with a common structural particle instead of guessing a cut.
      if (!phrase.startsWith('的')) phrases.add(phrase);
    }
  }
  return phrases;
}

export function aroundCue(cues: Cue[], cue: Cue) {
  const at = cues.indexOf(cue);
  if (at === -1) return '';
  return cues
    .slice(Math.max(0, at - 6), at + 7)
    .filter((c) => c.text !== cue.text)
    .map((c) => c.text.slice(0, 240))
    .join('\n');
}

function echoes(text: string, slide: Slide, nearby: string) {
  const page = slide.title + '\n' + slide.text.slice(0, 4096);
  const words = sharedPhrases(text, page);
  for (const phrase of sharedPhrases(text, nearby)) {
    if (page.includes(phrase)) words.add(phrase);
  }
  // Prefer a phrase that occurs elsewhere independently to part of a longer one.
  const weight = (word: string) =>
    (nearby.includes(word) ? 10 : 0) +
    (slide.title.includes(word) ? 3 : 0) +
    Math.min(Array.from(word).length, 5) -
    (/^[一二两三四五六七八九十]/.test(word) ? 6 : 0);
  return [...words].sort((a, b) => weight(b) - weight(a));
}

// Every suggestion must be a literal substring. No model, server or
// paraphrase is involved, including for programming and maths expressions.
export function suggestions(text: string, terms: Lesson['terms'], slide?: Slide, nearby = '') {
  if (!text || text.length > 1800) return [];
  const values = new Set<string>();
  function offer(raw: string, fromGlossary = false) {
    const word = raw.trim();
    if (values.size >= 5 || Array.from(word).length > 16 || stop.has(word)) return;
    if (
      !fromGlossary &&
      (/^[一二两三四五六七八九十百千万]+[次个种门天条页行项件台张道]?$/u.test(word) ||
        /^(?:a|an|the|for|is|are|to|in|of|it|this|that|we|you|have|has|was|be|and|or|at|can|with|as|from|but|if|then)$/i.test(
          word,
        ))
    )
      return;
    if (blankIn(text, word)) values.add(word);
  }
  for (const { term } of terms) {
    if (term && term.length <= 32 && text.includes(term)) offer(term, true);
    if (values.size >= 5) break;
  }
  for (const token of text.match(/[A-Za-z_][\w]*(?:\([\w*]*\))?|[+-]?\d+(?:\.\d+)?%?/g) ?? []) offer(token);
  if (values.size < 5 && slide) {
    for (const phrase of echoes(text, slide, nearby)) {
      if (![...values].some((word) => phrase.includes(word) || word.includes(phrase))) offer(phrase);
      if (values.size >= 5) break;
    }
  }
  if (typeof Intl.Segmenter === 'function' && values.size < 5) {
    for (const s of new Intl.Segmenter('zh', { granularity: 'word' }).segment(text)) {
      if (
        s.isWordLike &&
        Array.from(s.segment).length > 1 &&
        ![...values].some((word) => word.includes(s.segment))
      )
        offer(s.segment);
      if (values.size >= 5) break;
    }
  }
  return [...values];
}
