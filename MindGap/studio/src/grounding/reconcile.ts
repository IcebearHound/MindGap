import type { Source } from '../core/model.ts';
import { key, type Request } from './ask.ts';
import { place } from './index.ts';

const flat = (s: string) => key(s).replace(/[。,!?;:、]/gu, '');
const negative = /(?:别|不|没|无|禁|而非|切忌|避免|勿).{0,6}$/u;
const opposite =
  /(?<!不|没|无|特|区|分|类|级|个)(不要|不能|不得|不许|不可|不应|无需|不必|别|不用|禁止)(直接|马上|立即|先|再|随意)?([\p{L}]{2,26})(?![\p{L}\p{N}])/gu;

function sharedAction(action: string, text: string) {
  if (/^(?:没|无|别|不|而非|同|人|的|要|是|得|够|说|以为|忽略|忘记|忘了)/.test(action)) return;
  if (text.includes(action)) return action;
  if (typeof Intl.Segmenter !== 'function') return;
  const words = new Intl.Segmenter('zh', { granularity: 'word' });
  let stem = '',
    matched = '';
  for (const { segment } of words.segment(action)) {
    stem += segment;
    if (!text.includes(stem)) break;
    if (stem.length >= 2 && !/[和或的了就把先也着又再]$/.test(stem)) matched = stem;
  }
  return matched;
}

const quantity =
  /(?<![第约每负\d零〇一二两三四五六七八九十百千万.+\-])(?:\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万]+)(分钟|小时|秒钟|秒|天|周|毫升|厘米|毫米|千米|米|千克|克|次|遍|张|份|行|人|页|个|组|段|字|点钟|点|元)/gu;
function values(s: string) {
  return [...s.matchAll(quantity)].map((m) => ({
    amount: m[0],
    unit: m[1],
    before: s.slice(Math.max(0, m.index - 12), m.index),
    after: s.slice(m.index + m[0].length, m.index + m[0].length + 12),
  }));
}

// Only contrast a single pair of values attached to the same phrase. Do
// not coerce units or infer that alternative spellings mean different values.
function measure(note: string, quote: string) {
  const diffs: Array<{ a: string; b: string }> = [];
  const recorded = values(note),
    found = values(quote);
  for (const v of recorded) {
    if (recorded.some((t) => t !== v && t.unit === v.unit)) continue;
    const matching = found.filter((t) => t.unit === v.unit);
    if (matching.length !== 1) continue;
    const t = matching[0];
    if (
      t.amount === v.amount ||
      /(?:不|约|近|至少|至多|最多|最少|大约|多于|少于|超过|低于|不少于|不多于)$/.test(v.before) ||
      /(?:不|约|近|至少|至多|最多|最少|大约|多于|少于|超过|低于|不少于|不多于)$/.test(t.before)
    )
      continue;
    const prefix = v.before.slice(-3);
    const suffix = v.after.slice(0, 3);
    const shared =
      (/^[\p{L}]{3}$/u.test(prefix) && t.before.endsWith(prefix)) ||
      (/^[\p{L}]{3}$/u.test(suffix) && t.after.startsWith(suffix));
    if (shared) diffs.push({ a: v.amount, b: t.amount });
  }
  if (diffs.length === 1) return diffs[0];
}

type Guide = { lead: string; test?: string };

// The student's draft is never evidence for itself. Quote differences,
// including the exact operator, without silently deciding whose copy wins.
function difference(note: string, records: Source[], q: Request): Guide {
  const text = key(note);
  const short = q.depth === '简短';
  if (flat(note).length >= 6 && records.some((s) => flat(s.quote) === flat(note)))
    return { lead: '这条笔记与一处课堂原句一致。', test: '试着不看原文，用不同的说法讲一遍。' };
  for (const s of records) {
    const quote = key(s.quote);
    for (const m of quote.matchAll(opposite)) {
      const [, limit, adverb = '', rest] = m;
      const word = sharedAction(rest, text);
      if (!word) continue;
      const at = text.indexOf(word);
      if (
        negative.test(text.slice(0, at)) ||
        quote.includes('不是' + m[0]) ||
        /^(?:不能|不得|不必)不/.test(m[0])
      )
        continue;
      const instruction = '「**' + limit + '**' + adverb + rest + '」';
      const lead = place(s) + ' 写的是' + instruction + '。';
      return {
        lead: short
          ? lead
          : q.style === '推导'
            ? '先看限制词「' + limit + '」，再看它限制的是哪一步。' + lead
            : q.style === '案例'
              ? '回到你记下的「' + word + '」这一步。' + lead
              : lead + '把「' + limit + '」遮住再读，做法会变吗？',
        test: '不看材料，先说出什么时候要这样做，再说出不应该怎么做。',
      };
    }
    const amounts = measure(text, quote);
    if (amounts)
      return {
        lead: '核对这个量：笔记里是 **' + amounts.a + '**，' + place(s) + ' 里是 **' + amounts.b + '**。',
        test: '两个量说的是同一对象、同一条件吗？先把单位和计量起点写完整。',
      };
  }
  const action = /(?:换掉|替换|取代|删[除掉]|调换|移走|替代|挤掉|去掉|交换|拿走)/.exec(text);
  if (
    action &&
    !negative.test(text.slice(0, action.index)) &&
    records.some((p) => p.kind === '课件' && /保持不变|保持原状|维持原状|位置不动|不允许替换/.test(p.quote))
  )
    return {
      lead: '留意笔记中的「**' + action[0] + '**」。课件里有保持原状的要求。',
      test: '分别说出什么会变、什么不变，再对照这次的条件。',
    };
  return {
    lead: short
      ? '请对照以下原句。'
      : q.style === '推导'
        ? '先核对条件是否相同，再看能不能得到你写的结论。'
        : q.style === '案例'
          ? '把笔记里的做法放回课堂场景，一步一步对照。'
          : '把原句和笔记并排看，找出会改变意思的词。',
    test: '用自己的话写一遍，再看原文里有没有被略掉的条件。',
  };
}

export function readingGuide(q: Request, note: string | undefined, refs: Source[], revision: boolean): Guide {
  if (revision) {
    const lead =
      q.depth === '简短'
        ? '课件在前，口头修改在后。'
        : q.style === '推导'
          ? '先找课件的原条件，再看课堂上改了哪一项。'
          : q.style === '案例'
            ? '如果现在照做，哪一步要按修改后的说法来？'
            : '把原方案和后来的修改分开看。';
    return { lead, test: '遮住最后一段转写。你能说出改了什么，以及为什么改吗？' };
  }
  if (note) return difference(note, refs, q);
  return { lead: '', test: '先合上课件，再说一遍各条要求分别适用于什么情况。' };
}
