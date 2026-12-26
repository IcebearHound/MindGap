import type { Source, Turn } from '../core/model.ts';

// Only link a whole statement to its unique citation. "要求登记" must
// never match inside "不要求登记". Paraphrases keep the full source list.
const clean = (s: string) =>
  s
    .replaceAll('**', '')
    .replace(/[ \t\r]+/g, ' ')
    .trim()
    .replace(/[。！!.]$/, '');
const header =
  /^(?:\*\*(?:第[一二三]问|判断依据|对照结果|原文例子|课件 P\d+|(?:笔记|批注|照片|转写) [\d:]+)\*\*\n)+/;
export type Claim = { label?: string; text: string; after?: string; source?: Source; index: number };
export function claimLinks(h: Pick<Turn, 'mode' | 'answer' | 'refs'>) {
  const reading =
    /^(?:笔记核对|课堂对读)(?: · |$)/.test(h.mode) ||
    (/^资料不足(?: · |$)/.test(h.mode) && h.answer.includes('**尚缺依据**'));
  const minimum = reading ? 1 : 2;
  if (
    !/^(?:原句答疑|资料不足|出处对照|笔记核对|课堂对读)(?: · |$)/.test(h.mode) ||
    h.refs.length < minimum ||
    h.mode.includes('启发')
  )
    return;
  const variants = h.refs.map(({ quote }) => {
    const lines = quote.split(/(?<=[。！？!?])|\r?\n/).map(clean);
    return new Set([clean(quote), ...lines].filter((s) => s.length >= 5));
  });
  const used = new Set<number>();
  const claims: Claim[] = h.answer.split(/\n\n+/).map((text) => {
    const lines = text.replace(header, '').split('\n');
    const conditional = lines[0].startsWith('**条件**　') && lines[1]?.startsWith('**原文说明**　');
    const body = lines.splice(0, conditional ? 2 : 1).join('\n');
    const quote = conditional
      ? clean(body.replace('**条件**　', '').replace('\n**原文说明**　', '，'))
      : clean(body);
    const hit = variants.findIndex((set) => set.has(quote));
    if (hit < 0 || variants.some((set, i) => i !== hit && set.has(quote))) return { text, index: -1 };
    used.add(hit);
    const leading = text.match(header)?.[0] ?? '';
    const tag = reading && /^\*\*(课件|笔记|转写|批注|照片) /.test(leading);
    return {
      ...(tag ? { label: leading.slice(2, -3) } : {}),
      text: tag ? body : leading + body,
      after: lines.join('\n'),
      source: h.refs[hit],
      index: hit,
    };
  });
  return used.size >= minimum ? { claims, complete: used.size === h.refs.length } : undefined;
}
