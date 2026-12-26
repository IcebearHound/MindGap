// Two-character contextual bias. A slide is never a substitute transcript:
// a correction requires the same pronunciation, an unambiguous spelling in
// the course, AND supporting acoustic evidence at both emission times.
export function courseContext(hints: string[], readings: Record<string, string>, vocab: string[]) {
  const ids = new Map(vocab.map((v, i) => [v, i]));
  const syllables = new Map(
    Object.entries(readings).map(([k, v]) => [
      k,
      v.normalize('NFD').replace(/[\u0300\u0301\u0304\u030C]/gu, ''),
    ]),
  );
  const key = (a: string, b: string) => syllables.get(a) + ':' + syllables.get(b);
  const words = new Set<string>();
  const pairs = new Map<string, string>();
  const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
  for (const text of hints) {
    for (const { segment } of segmenter.segment(text)) if (segment.length === 2) words.add(segment);
    for (let i = 1; i < text.length; i++) {
      const a = text[i - 1],
        b = text[i];
      if (!readings[a] || !readings[b]) continue;
      const k = key(a, b),
        other = pairs.get(k);
      pairs.set(k, other !== undefined && other !== a + b ? '' : a + b);
    }
  }
  return (first: number, second: number) => {
    const a = vocab[first],
      b = vocab[second];
    if (!a || !b) return;
    const match = pairs.get(key(a, b));
    if (!match || match === a + b) return;
    const exact = readings[match[0]] === readings[a] && readings[match[1]] === readings[b];
    return {
      first: ids.get(match[0])!,
      second: ids.get(match[1])!,
      // Only a complete word matching both tones can overcome a strong
      // prior. Other pairs are allowed to break near ties only.
      margin: exact && words.has(match) ? 8 : 1.6,
    };
  };
}
