import type { Source } from '../core/model.ts';

export const studyMode = (mode: string) => /^(?:模型生成 · 研读 · |同伴答复 · 对端)/.test(mode);

// The model may select an ID, but never supplies the quote, page, time,
// note key or other metadata. Keep indexes stable in the stored plain text.
export function readAnswer(raw: string, evidence: Source[]) {
  if (!raw.trim() || raw.length > 24000) throw Error('没有收到完整的研读结果，请缩小问题后重试。');
  const refs: Source[] = [];
  let unknown = 0;
  let count = 0;
  const body = raw
    .replace(/〔据/g, '〔原标记')
    .replace(/[[【［][ \t]*[Ee]([\dEe,，、;； \t—–-]{0,150})[\]】］]/gu, (_, ids: string) => {
      const rows = ids.trim().split(/[,，、;；]/);
      if (
        rows.length > 13 ||
        !rows.every((value, i) =>
          i === 0 ? /^\d{1,5}$/.test(value.trim()) : /^(?:[eE][ \t]*)?\d{1,5}$/.test(value.trim()),
        )
      ) {
        unknown++;
        return '';
      }
      const picks = new Set(ids.match(/\d+/g)?.map(Number));
      let out = '';
      for (const n of picks) {
        const hit = evidence[n - 1];
        if (
          ++count > 100 ||
          !hit?.quote ||
          !Number.isSafeInteger(n) ||
          (refs.length >= 24 && !refs.includes(hit))
        ) {
          unknown++;
          continue;
        }
        if (!refs.includes(hit)) refs.push(hit);
        out += '〔据' + (refs.indexOf(hit) + 1) + '〕';
      }
      return out;
    })
    .replace(/\*\*([^*\n]*?[^\s*])([ \t]*(?:〔据\d+〕[ \t]*)+)\*\*/g, '**$1**$2')
    .trim();
  if (!body.replace(/〔据\d+〕|[*_\s]/g, '')) throw Error('这条答复只有出处，没有正文。');
  return { answer: body, refs, unknown };
}

export function citationLinks(answer: string, refs: Source[]) {
  const parts: (string | { ref: Source; index: number })[] = [];
  let end = 0;
  for (const match of answer.matchAll(/〔据([1-9]\d?)〕/g)) {
    if (parts.length >= 220) break;
    const index = +match[1] - 1;
    const ref = refs[index];
    if (!ref?.quote) continue;
    if (match.index > end) parts.push(answer.slice(end, match.index));
    parts.push({ ref, index });
    end = match.index + match[0].length;
  }
  if (end < answer.length) parts.push(answer.slice(end));
  return parts;
}
