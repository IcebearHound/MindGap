import type { Lesson } from '../core/model.ts';
import type { Material } from '../intelligence/search/passages.ts';

export function originalOnly(owner: Material, text: string) {
  return 'note' in owner ? '' : text;
}

const excluded =
  /^(?:每位|每个|同学|可以|最多|最少|需要|这个|那个|这些|哪些|我们|你们|因为|所以|怎么|如何|多少|为什么|是否|具体|什么时候|什么|问题|应该|请问|请教|还是|哪个|有没有|能不能|一下|同时|老师|一共|根据|这节|课件|课堂|提到|讲义|告诉|帮忙|那么|如果|就是|怎样|这样|这里|那里|时候|本次|这次)$/;

// Some WebViews split Chinese into individual characters. In that case
// prefer contiguous phrases shared with the lesson. Don't invent a phrase
// by crossing a word separator or the boundary of two different slides.
function sharedWords(q: string, found: (word: string) => boolean) {
  const shared = new Set<string>();
  let budget = 96;
  for (const span of q.match(/[\p{Script=Han}]+/gu) ?? []) {
    const chars = Array.from(span);
    for (let i = 0; i + 1 < chars.length && budget > 0 && shared.size < 6; i++) {
      let word = chars[i] + chars[i + 1];
      budget--;
      if (excluded.test(word) || !found(word)) continue;
      let end = i + 2;
      while (end < chars.length && end - i < 10 && budget > 0) {
        budget--;
        if (!found(word + chars[end])) break;
        word += chars[end++];
      }
      if (!excluded.test(word) && !/^(?:[的了与和]|几.)|[的是与在和了]$/.test(word)) shared.add(word);
      i = end - 1;
    }
  }
  return [...shared];
}

// Rank only words that already occur in the question or literal terms for
// an upper/lower bound. This is a search shortcut, never an answer. Keep
// first-open work bounded even on a semester's worth of recordings.
export function searchWords(l: Lesson, question: string) {
  const q = question.trim().slice(0, 360);
  const parts =
    typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter('zh', { granularity: 'word' }).segment(q), (w) => w.segment)
      : [];
  const words = new Set<string>();
  const add = (word: string) => {
    if (
      word.length >= 2 &&
      word.length <= 22 &&
      /\p{L}/u.test(word) &&
      !excluded.test(word) &&
      !/^几[本张个份人册盒种]/.test(word) &&
      words.size < 24
    )
      words.add(word);
  };
  for (const quoted of q.matchAll(/[“「"]([^”」"]{2,22})[”」"]/g)) add(quoted[1]);
  for (const identifier of q.match(/[\p{Script=Latin}\p{Script=Greek}\p{N}_]+/gu) ?? []) add(identifier);
  for (const term of parts) add(term);
  const bounds = /最多|上限|至多|不超过/.test(q)
    ? ['最多', '上限', '不超过', '至多']
    : /至少|下限|最低|最少/.test(q)
      ? ['至少', '下限', '不低于', '最少']
      : [];
  let budget = 96000;
  const fields: string[] = [];
  function sample(s: string) {
    const text = s.slice(0, budget);
    if (text) fields.push(text);
    budget -= text.length + 1;
  }
  for (const slide of l.slides) {
    if (budget <= 0) break;
    sample(slide.title + '\n' + slide.text);
  }
  for (const line of l.cues) {
    if (budget <= 0) break;
    sample(line.text);
  }
  const original = fields.join('\n').toLowerCase();
  const found = (s: string) => original.includes(s.toLowerCase());
  const terms = [...words];
  const matched = terms.filter(found);
  const order = [
    ...bounds.filter(found),
    ...matched,
    ...(matched.length < 2 ? sharedWords(q, found) : []),
    ...bounds.slice(0, 1),
    ...(/同时|同一时刻|同一时间/.test(q) ? ['同时'] : []),
    ...bounds.slice(1, 2),
    ...terms.filter((w) => !found(w)),
    ...bounds,
  ];
  return [...new Set(order)].slice(0, 4);
}
