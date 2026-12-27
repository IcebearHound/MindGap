import type { Lesson } from '../core/model.ts';
import { segmentsOf } from '../core/timeline.ts';
import { functionWord } from '../alignment/english.ts';
import { photoPoints, type PhotoPoint } from './anchors.ts';

// Width folding is one-to-one: the offsets still index the original caption.
// Do not fold superscripts, subscripts or mathematical symbols into digits.
const narrow = (s: string) => s.replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
const word = /\p{Script=Han}|[A-Za-z0-9_]+|[^\s,.:;?!、。“”‘’《》]/gu;
const tokens = (s: string) =>
  narrow(s)
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .match(word) ?? [];
const han = /^\p{Script=Han}$/u;
const minimum = 5;
const maxSection = 32768;
function weight(w: string) {
  if (han.test(w)) return 1;
  return /^[a-z]{3,}$/.test(w) && !functionWord(w) ? 2.5 : 0;
}

// A strong verbal overlap must not explain away a changed value, unit,
// symbol or sign. Compare in order, not as a bag of digits.
function conditions(raw: string) {
  const s = narrow(raw).replace(/\s/g, '').replace(/−/g, '-');
  const parts: string[] = [];
  for (const m of s.matchAll(
    /[\p{N}\p{Script=Latin}\p{Script=Greek}\p{Sm}(){}\[\]\\^%_.*\/°℃·-]+|[零〇一二三四五六七八九十百千万亿两]+|大于|小于|相同|相反|[不非未无负升降增减乘除]/gu,
  )) {
    const x = m[0];
    const tail = s.slice(m.index + x.length);
    if (x === '一' && /^(?:下|起|直|样|定|般|边|会)/.test(tail)) continue;
    const formula = /^[A-Za-z]$|[\p{N}\p{Sm}\p{Script=Greek}\\^%_*\/°℃-]/u.test(x);
    if (!formula && !han.test(x[0])) continue;
    // Keep a short unit context without guessing the subject's vocabulary.
    let prefix: string | undefined, context: string | undefined;
    if (/[\p{N}零〇一二三四五六七八九十百千万亿两]$/u.test(x)) {
      prefix = /(?:每|平方|立方)\p{Script=Han}{1,3}$/u.exec(s.slice(Math.max(0, m.index - 8), m.index))?.[0];
      context = /^(?:平方|立方)?(?:\p{Script=Han}{1,2}每\p{Script=Han}{1,2}|\p{Script=Han}{1,2})/u.exec(
        tail,
      )?.[0];
    } else if (/[\p{Sm}^_*\/-]$/u.test(x)) context = /^\p{Script=Han}{1,8}/u.exec(tail)?.[0];
    parts.push((prefix ?? '') + x + (context ?? ''));
  }
  return parts.join('|');
}

// Textual restrictions need their operands as well: the same word "if"
// can introduce two incompatible conditions even when neither has digits.
const restriction =
  /如果|假[设定]|若|除非|仅|只[能有要在限]|当(?=.{1,24}时)|在.{1,18}[中下]$|前提|已知|给定|必须|要求|满足|限制|限定|除外|以.{1,20}为准|为(?:保证|确保)|(?:单位|答案|结论)[:为]|[更修纠]正|修订|改[为成]|错误|有误|禁止|勿|否则/;
function clauses(raw: string) {
  return narrow(raw)
    .replace(/[^\S\r\n]/g, '')
    .split(/[,\r\n;。!?]/)
    .filter((s) => restriction.test(s))
    .map((s) => s.slice(s.search(restriction)))
    .join('|');
}

// Do not treat opposite directions as a one-character OCR substitution.
const contrasts = ['大小', '高低', '左右', '前后', '上下', '多少', '快慢', '顺逆', '强弱'];
function opposite(a: string, b: string) {
  return contrasts.some(([x, y]) => {
    const side = (s: string) => Number(s.includes(x)) - Number(s.includes(y));
    return side(a) * side(b) < 0;
  });
}
function conflict(a: string, b: string) {
  return conditions(a) !== conditions(b) || clauses(a) !== clauses(b) || opposite(a, b);
}

type Pair = { at: number; value: number; seen: number; shared: boolean };
const key = (a: string[], i: number) => a[i] + ' ' + a[i + 1];

// Verify the order of the evidence and insist on a single short passage.
// A single dropped, added or mistaken Han character can break two adjacent
// pairs. Bridge it only between intact pairs; never patch the quotation.
function passage(raw: string, query: string[], pairs: Map<string, Pair>) {
  const words = tokens(raw);
  const spans = [...narrow(raw).matchAll(word)];
  const aligned = (j: number, k: number) =>
    j + 1 < words.length && words[j] === query[k] && words[j + 1] === query[k + 1];
  const boundary = (i: number) =>
    /[\r\n]|\S/.test(raw.slice(spans[i - 1].index + spans[i - 1][0].length, spans[i].index));
  let from = -1,
    firstToken = 0,
    lastToken = 0,
    best = 0,
    excerpt = '';
  for (let i = 0; i + 1 < words.length; i++) {
    const first = pairs.get(key(words, i));
    if (!first || first.shared) continue;
    // The first distinctive pair can begin *inside* a shared noun. Keep
    // its matching prefix, but not the tail of a preceding heading.
    if (i && pairs.get(key(words, i - 1))?.shared && boundary(i + 1)) continue;
    let start = i;
    while (
      start > 0 &&
      !boundary(start) &&
      words[start - 1] === query[first.at - (i - start) - 1] &&
      pairs.get(key(words, start - 1))?.shared
    )
      start--;
    let score = first.value,
      bridged = false;
    for (let j = i + 2, k = first.at + 2; j < words.length && k < query.length; j++, k++) {
      const end = spans[j].index + spans[j][0].length;
      if (end - spans[start].index > 32) break;
      if (words[j] !== query[k]) {
        if (bridged || !han.test(words[j]) || !han.test(query[k])) break;
        if (aligned(j, k + 1)) k++;
        else if (aligned(j + 1, k)) j++;
        else if (aligned(j + 1, k + 1)) {
          j++;
          k++;
        } else break;
        bridged = true;
        continue;
      }
      const pair = pairs.get(key(words, j - 1));
      if (pair && !pair.shared) score += pair.value;
      // Finish a word or a complete matching suffix even when the last
      // pair has occurred elsewhere. It supplies context, not extra votes.
      const finish = from === i && (han.test(words[j]) || j === words.length - 1 || k === query.length - 1);
      if (score >= minimum && (score > best || finish)) {
        from = i;
        firstToken = first.at - (i - start);
        lastToken = k;
        best = score;
        excerpt = raw.slice(spans[start].index, end);
      }
    }
  }
  const terms = tokens(excerpt);
  const content = terms
    .filter((w) => han.test(w))
    .join('')
    .replace(
      /同学们?|我们|大家|现在|一起|一下|这里|这个|问题|来看|看看|今天|下面|可以|什么|怎么|然后|所以|接下来|这节课|重点|内容|练习|思考|认真|仔细/g,
      '',
    );
  const distinct = new Set([...content, ...terms.filter((w) => !han.test(w) && weight(w))]);
  if (distinct.size < 3 || [...distinct].reduce((n, w) => n + weight(w), 0) < minimum) return;
  return { excerpt, firstToken, lastToken };
}

// Only after ranking the entire image, locate the physical rows containing
// the match. Keep every row in that interval in full. Only trim from the
// outside in; never try several windows until one happens to agree.
// An unlabelled number may complete a wrapped value rather than a page number.
function context(text: string, cue: string, title: string, firstToken: number, lastToken: number) {
  const rows = text
    .split(/\r\n?|[\n\u2028\u2029]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (rows.length < 2) return text;
  let first = 0,
    last = 0,
    count = 0;
  for (; last < rows.length; last++) {
    count += tokens(rows[last]).length;
    if (count > lastToken) break;
    if (count <= firstToken) first = last + 1;
  }
  const compact = (s: string) => narrow(s).replace(/\s/g, '');
  const subject = [cue, ...rows.slice(first, last + 1)].map(compact).join('\n').toLowerCase();
  function detached(i: number) {
    const line = compact(rows[i]);
    const left = compact(rows[i < first ? i : i - 1]);
    if (/[:,=<>≥≤+\-*/或与及在为]$/.test(left) || restriction.test(line) || opposite(line, subject))
      return false;
    if (/^(?:(?:p(?:age)?\.?|页码:?)\d+(?:\/\d+)?|第?\d+页(?:[\/,]?共?\d+页)?)$/i.test(line)) return true;
    if (/^[但而则其该此应即]|[不无未]|[高低大小]于|条件|结果|答案|应为|单位|限于|[时下后]$/.test(line))
      return false;
    const chapter =
      /^(?:第[\d零一二三四五六七八九十百]+(?:章|讲|课|组|节|单元)|(?:实验|例题|练习|图|表)\d+)(.*)$/.exec(
        line,
      );
    if (chapter && !conditions(chapter[1])) return true;
    // A decimal-looking prefix is only a section number if the rest
    // agrees with the selected slide's actual title.
    const heading = /^(?:\d+\.){0,3}\d+[.)、]?\s+(.{4,})$/.exec(narrow(rows[i]))?.[1];
    if (i < first && heading && !conditions(heading) && [line, compact(heading)].includes(compact(title)))
      return true;
    const label = /^(\p{Script=Han}{2,16})[:=]\S+$/u.exec(line)?.[1];
    if (label && /值$|范围|[上下]限|实测|读数|方向|以[上下]/.test(label)) return false;
    for (const [, pair] of (label ?? line).matchAll(/(?=(\p{Script=Han}{2}))/gu))
      if (subject.includes(pair)) return false;
    // A separate instruction can introduce a count of its own. Require
    // two closed sentences, a fresh topic and no sign of a revised value.
    if (
      /^\p{Script=Han}{3}[\p{Script=Han}\d]{3,}[。!?]$/u.test(line) &&
      /[。!?]$/.test(compact(rows[i < first ? i + 1 : i - 1])) &&
      !/[为是应需须增减升降负]|实际|变成|以[上下]/.test(line)
    )
      return true;
    // A different left-hand side may still be a constraint on one of
    // the same variables. A shared mathematical constant is not a variable.
    const expression = label ? line.slice(label.length + 1) : line;
    if (/^[^\p{Script=Han}=<>!]+=[^\p{Script=Han}=<>!]+$/u.test(expression) && /\p{L}/u.test(expression)) {
      for (const c of expression.toLowerCase().match(/[a-z\p{Script=Greek}]/gu) ?? [])
        if (c !== 'π' && subject.includes(c)) return false;
      return true;
    }
    // A neutral, unrelated heading can stand above a numbered data row.
    // Never discard the unit on the line just after a number.
    return (
      !!label ||
      (!/[\p{N}零〇一二三四五六七八九十百千万亿两]$/u.test(left) && line.length >= 4 && !conditions(line))
    );
  }
  let start = 0,
    end = rows.length;
  while (start < first && detached(start)) start++;
  while (end > last + 1 && detached(end - 1)) end--;
  return rows.slice(start, end).join('\n');
}

// Index the photo, not the transcript. A pair can vote once per caption;
// all captions, including ones on other pages, participate in the veto.
export function photoSpeech(
  l: Lesson,
  page: number,
  text: string,
): { point: PhotoPoint; excerpt: string } | undefined {
  const slide = l.slides[page];
  if (!slide || !l.cues.length || text.length > 6144 || slide.text.length > maxSection) return;
  const query = tokens(text);
  const pairs = new Map<string, Pair>();
  for (let i = 0; i + 1 < query.length; i++) {
    const value = Math.min(weight(query[i]), weight(query[i + 1]));
    if (!value) continue;
    const k = key(query, i);
    const pair = pairs.get(k);
    if (pair) pair.shared = true;
    else pairs.set(k, { at: i, value, seen: -1, shared: false });
  }
  if (pairs.size < 2) return;

  // Fail closed on unusually large imports: never declare a phrase unique
  // after truncating its competitors.
  let budget = 1_500_000 - slide.text.length - slide.title.length;
  function exclude(raw: string, heading = false) {
    const a = tokens(raw);
    for (let i = 0; i + 1 < a.length; i++) {
      const pair = pairs.get(key(a, i));
      if (!pair) continue;
      pair.shared = true;
      if (heading) pair.value = 0;
    }
    return a.join(' ');
  }
  exclude(l.course, true);
  exclude(l.title, true);
  const body = tokens(slide.text),
    contents = body.join(' '),
    title = tokens(slide.title).join(' ');
  for (let n = 0; n < l.slides.length; n++) {
    if (n === page) continue;
    const other = l.slides[n];
    budget -= other.text.length + other.title.length;
    if (budget < 0 || other.text.length > maxSection) return;
    const heading = exclude(other.title, true);
    if (exclude(other.text) === contents && (heading === title || body.length >= 6)) return;
  }

  let available = 0;
  for (const pair of pairs.values()) if (!pair.shared) available += pair.value;
  if (available < minimum) return;

  let best = 0,
    runner = 0,
    winner = -1;
  for (let n = 0; n < l.cues.length; n++) {
    const { text } = l.cues[n];
    budget -= text.length;
    if (budget < 0 || text.length > maxSection) return;
    const a = tokens(text);
    let score = 0;
    for (let i = 0; i + 1 < a.length; i++) {
      const pair = pairs.get(key(a, i));
      if (!pair || pair.seen === n) continue;
      if (pair.seen >= 0) pair.shared = true;
      pair.seen = n;
      score += pair.value;
    }
    if (score > best) {
      runner = best;
      best = score;
      winner = n;
    } else runner = Math.max(runner, score);
    if (runner >= minimum) return;
  }
  if (best < minimum || runner >= best * 0.65) return;
  const cue = l.cues[winner];
  if (
    cue.end <= cue.start ||
    cue.end - cue.start > 24 ||
    cue.text.length > 512 ||
    l.cues[winner - 1]?.start === cue.start ||
    l.cues[winner + 1]?.start === cue.start
  )
    return;

  const match = passage(cue.text, query, pairs);
  if (!match) return;
  const source = context(text, cue.text, slide.title, match.firstToken, match.lastToken);
  if (conflict(source, cue.text)) return;
  const point = photoPoints(l, page).find((p) => p.cue === cue);
  if (!point) return;
  const span = segmentsOf(l, page)[point.visit];
  if (cue.end > span.end || (span.start > 0 && span.confidence < 0.55)) return;
  return { point, excerpt: match.excerpt };
}
