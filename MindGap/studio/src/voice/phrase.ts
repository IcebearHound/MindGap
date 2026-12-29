import { checkBlank } from '../core/voice.ts';

export type Phrase = Exclude<ReturnType<typeof checkBlank>, string>;
export type Ends = { start: number; end?: number };

// Keep offsets in grapheme units. In particular, a tap must never separate
// an accented letter, a variation selector or an emoji sequence.
export function characters(text: string): string[] {
  if (typeof Intl.Segmenter === 'function') {
    return Array.from(new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(text), (s) => s.segment);
  }
  // Engines without Segmenter: preserve common combining sequences and pairs.
  const units: string[] = [];
  for (const char of text) {
    const last = units.at(-1);
    if (
      last &&
      (/[\p{Mark}\p{Emoji_Modifier}\u200d]/u.test(char) ||
        last.endsWith('\u200d') ||
        (/^\p{Regional_Indicator}$/u.test(last) && /^\p{Regional_Indicator}$/u.test(char)) ||
        (last === '\r' && char === '\n'))
    )
      units[units.length - 1] += char;
    else units.push(char);
  }
  return units;
}

export function point(ends: Ends | undefined, at: number): Ends {
  return ends && ends.end === undefined ? { start: ends.start, end: at } : { start: at };
}

export function range(chars: string[], ends?: Ends) {
  if (!ends) return;
  const { start, end = start } = ends;
  let from = Math.min(start, end),
    to = Math.max(start, end);
  if (from < 0 || to >= chars.length) return;
  // The question keeps surrounding spaces. Mark only what it actually hides.
  while (from < to && !chars[from].trim()) from++;
  while (from < to && !chars[to].trim()) to--;
  const word = chars
    .slice(from, to + 1)
    .join('')
    .trim();
  const line = chars.join('');
  const result = checkBlank(line, word);
  // The card hides every literal occurrence. Mirror the same non-overlapping
  // matches here, so that tapping a short term doesn't hide extra text unseen.
  const other = new Set<number>();
  if (typeof result === 'string') return { from, to, word, other, result: undefined, problem: result };
  let includesSelection = false;
  let offset = 0,
    match = line.indexOf(word);
  for (let i = 0; i < chars.length && match !== -1; i++) {
    if (offset >= match + word.length) match = line.indexOf(word, match + word.length);
    if (match === offset && i >= from && i <= to) includesSelection = true;
    if (match !== -1 && offset >= match && (i < from || i > to)) other.add(i);
    offset += chars[i].length;
  }
  if (!includesSelection)
    return {
      from,
      to,
      word,
      other: new Set<number>(),
      result: undefined,
      problem: '这段文字与前一处重叠，请换个范围。',
    };
  return { from, to, word, result, problem: '', other };
}
