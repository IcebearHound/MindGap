import { queryOf } from '../intelligence/search/rank.ts';
import type { Passage } from './collect.ts';
import type { Request } from './ask.ts';
import { inForce } from './continuation.ts';

const quotes = (s: string) => [...s.matchAll(/[“「"]([^”」"\n]{2,48})[”」"]/g)].map((m) => m[1]);
const modal = /(?:是否|能|可否|行不行|可以|允许|应不应|该不该|要不要|是不是)/;
const change =
  /(?:改(?:掉|写|成|为|动|一下|一改|[吗么？?])|换(?:掉|成|为)|删|去掉|修改|替换|省略|拿掉|移除|保留)/;
const instruction =
  /(?:必须|可以|应该|应当|务必|不得|不能|禁止|严禁|不可|不要|允许|应|要)(?:直接|擅自|随意|一律|完整|原样|全部|自行|任意|予以|再|把|将|先|另){0,3}(?:保留|删|去掉|省略|略去|改|换|替换|写|加|调换|移除|保有|沿用)/;
const boundary =
  /(?:不得|不能|禁止|不可|不要|严禁)(?:擅自|随意|直接|自行|再|把|将)*(?:混|改|并入|写|替换|换|当作|用作|加|移|串|代替|删|拿|放)/;

// A descriptive passage repeating both versions of a name or quotation
// doesn't settle the editing request. Look for a directive on the literal
// token and, separately, a boundary linking the proposed source and target.
export function wording(question: string, q: Request, passages: Passage[]) {
  if (!modal.test(question) || !change.test(question)) return;
  const values = quotes(question);
  if (values.length !== 1) return;
  const at = question.indexOf(values[0]);
  const prefix = question.slice(0, at - 1);
  const [from, to] = prefix.split(/(?:把|将)/);
  const source = queryOf(from),
    target = queryOf(to ?? '');
  const eligible = passages.filter(
    (p) =>
      !p.warnings.length && p.ref.kind !== '词条' && (!q.wanted || p.ref.kind === q.wanted) && inForce(p),
  );
  const token = eligible.filter((p) => {
    const i = p.body.search(instruction);
    return i >= 0 && quotes(p.body.slice(i)).some((word) => values[0].includes(word));
  });
  const limits =
    to && source.usable && target.usable
      ? eligible.filter((p) => {
          const i = p.body.search(boundary);
          return i > 0 && source.compare(p.body.slice(0, i)).hits && target.compare(p.body.slice(i)).hits;
        })
      : [];
  // The same lesson can quote both a proposed and a superseding rule.
  // Keep competing instructions visible, even from the same source kind.
  const unique = (items: Passage[]) => [...new Map(items.map((p) => [p.body, p])).values()];
  const rules = unique(token);
  const restrictions = unique(limits);
  if (rules.length > 1) return { compare: true, used: rules.slice(0, 3) };
  if (restrictions.length > 1) return { compare: true, used: restrictions.slice(0, 3) };
  return {
    compare: false,
    used: unique([...rules, ...restrictions]),
  };
}
