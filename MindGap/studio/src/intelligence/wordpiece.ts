// tokenizer_config.json: cased BERT; no lowercasing or accent removal. Keep
// case folding in the lexical index separate from the model input.
export function wordpiece(vocab: string) {
  const ids = new Map<string, number>();
  vocab.split(/\r?\n/).forEach((piece, id) => {
    if (piece) ids.set(piece, id);
  });
  function special(key: string) {
    const id = ids.get(key);
    if (id == null) throw Error('端侧词表不完整。');
    return id;
  }
  const cls = special('[CLS]'),
    sep = special('[SEP]'),
    unk = special('[UNK]');
  const split = /[\p{P}\p{Script=Han}\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/gu;
  return (sentence: string, limit = 128) => {
    const max = Math.max(2, Math.min(512, Math.trunc(limit)));
    const parts = [cls];
    const text = sentence
      .replace(/[\t\n\r]/g, ' ')
      .replace(/[\p{Cc}\p{Cf}\uFFFD]/gu, '')
      .normalize('NFC')
      .replace(split, (ch) => ' ' + ch + ' ');
    for (const match of text.matchAll(/\S+/gu)) {
      if (parts.length >= max - 1) break;
      const token = match[0],
        direct = ids.get(token);
      if (direct !== undefined) {
        parts.push(direct);
        continue;
      }
      const chars = Array.from(token);
      if (chars.length > 100 || chars.length === 1) {
        parts.push(unk);
        continue;
      }
      const pieces: number[] = [];
      for (let i = 0; i < chars.length;) {
        let end = chars.length;
        while (end > i) {
          const part = (i ? '##' : '') + chars.slice(i, end).join('');
          const id = ids.get(part);
          if (id !== undefined) {
            pieces.push(id);
            break;
          }
          end--;
        }
        if (end === i) {
          pieces.length = 0;
          pieces.push(unk);
          break;
        }
        i = end;
      }
      parts.push(...pieces.slice(0, max - 1 - parts.length));
    }
    parts.push(sep);
    return parts;
  };
}
