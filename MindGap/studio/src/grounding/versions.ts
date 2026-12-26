import { key, type Request } from './ask.ts';
import type { Passage } from './collect.ts';
import { difference } from './pick.ts';
import type { Reading } from './relations.ts';

// The same instruction may have been recorded in several places, with a
// different date, quantity, location or negation. Surface the original
// records; string similarity cannot tell which one is authoritative.
function similar(a: string, b: string) {
  if (a === b || Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 10) return false;
  let start = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  if (start < 3) return false;
  const x = a.slice(start),
    y = b.slice(start);
  // Ignore an extension of an unchanged instruction. A negation or a
  // different number, on the other hand, must not be silently dropped.
  if (!x || !y) return false;
  const number = /^[0-9零一二三四五六七八九十百千万两.]+/;
  if (start >= 4 && number.test(x) && number.test(y) && x.replace(number, '') === y.replace(number, ''))
    return true;
  for (let i = 0; i <= Math.min(8, x.length - 2); i++) {
    for (let j = 0; j <= Math.min(8, y.length - 2); j++) {
      if (!i && !j) continue;
      let n = 0;
      while (i + n < x.length && j + n < y.length && x[i + n] === y[j + n]) n++;
      if (
        n >= 2 &&
        start + n >= Math.max(6, Math.min(a.length, b.length) * 0.72) &&
        Math.max(x.length - i, y.length - j) - n <= 4
      )
        return true;
    }
  }
  return false;
}
// Emphasise the differing word without editing the source. Only annotate
// short plain-text replacements bounded by shared text, never equations.
export function highlight(rows: string[]) {
  if (rows.length < 2 || rows.some((s) => /[*$\x60\uD800-\uDFFF]/.test(s))) return rows;
  const first = rows[0];
  let at = 0;
  while (at < first.length && rows.every((s) => s[at] === first[at])) at++;
  if (at < 2 || rows.some((s) => s.length === at)) return rows;
  const digit = /[0-9零一二三四五六七八九十百千万两.]/;
  if (rows.some((s) => digit.test(s[at]))) while (at > 0 && digit.test(first[at - 1])) at--;
  const tails = rows.map((s) => s.slice(at));
  const mark = (n: number[]) =>
    rows.map((s, i) => s.slice(0, at) + '**' + tails[i].slice(0, n[i]) + '**' + tails[i].slice(n[i]));
  const numbers = tails.map((t) => t.match(/^[0-9零一二三四五六七八九十百千万两.]+/)?.[0].length || 0);
  if (numbers.every((n) => n && n <= 12)) return mark(numbers);
  for (let n = 1; n <= Math.min(tails[0].length - 2, 10); n++) {
    const common = tails[0].slice(n, n + 2);
    const spans = tails.map((s) => s.indexOf(common));
    if (spans.every((k, i) => k > 0 && k <= 10 && /^[\p{L}\p{N}]+$/u.test(tails[i].slice(0, k))))
      return mark(spans);
  }
  return rows;
}
const family = (p: Passage) => (p.ref.note ? '笔记' : p.ref.kind);
const eligible = (p: Passage) =>
  !p.warnings.length && p.ref.kind !== '词条' && !/^(?:例如|反例|比如|举例)/.test(p.body);

export function variants(main: Passage, passages: Passage[], rows: Reading[], q: Request) {
  if (
    !eligible(main) ||
    q.wanted ||
    q.hint ||
    !q.name ||
    q.step ||
    q.counter ||
    q.selected ||
    q.mode === 'compare'
  )
    return;
  const byPassage = new Map(rows.filter((r) => r.passages.length === 1).map((r) => [r.passages[0], r]));
  const anchor = byPassage.get(main);
  const a = key(main.body);
  const found = [main];
  for (const p of passages) {
    if (!eligible(p) || found.some((c) => family(p) === family(c))) continue;
    const b = key(p.body);
    if (found.some((c) => key(c.body) === b)) continue;
    const row = byPassage.get(p);
    if (!similar(a, b) && (!anchor || !row || !difference(anchor, row))) continue;
    found.push(p);
    if (found.length >= 3) break;
  }
  if (found.length < 2) return;
  const order = ['课件', '转写', '笔记'];
  return found.sort((a, b) => order.indexOf(family(a)) - order.indexOf(family(b)));
}
