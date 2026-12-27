import { namedAmount, type Need } from '../grounding/requirement.ts';
import { inspectArithmetic } from '../arithmetic/check.ts';
import type { Source } from '../core/model.ts';

// Do not count a caption position, a page label or a student's own claim
// as a calendar fact. In particular "转写 17:30" isn't a submission deadline.
export function classroomLines(text: string) {
  const results: string[] = [];
  for (const line of text.split('\n')) {
    const match = /^\[E[1-9]\d?\] (?:约)?P\d+(?:课件|转写[\d:]+)：(.+)$/u.exec(line);
    if (match) results.push(match[1]);
  }
  return results;
}

const dateWord =
  /(?:(?:上|这|本|下){0,2}周[一二三四五六日天末1-7]|(?:今|明|后|昨)天|明早|今晚|明晚|(?:\d{2,4}年)?(?:[零〇一二三四五六七八九十\d]{1,3}月)?[零〇一二三四五六七八九十廿\d]{1,4}[日号](?!码|楼|线|牌|表|车)|(?<![\d/.-])(?:\d{4}[-/.])?\d{1,2}[-/]\d{1,2}(?![\d/.-])|\b\d{4}\.\d{1,2}\.\d{1,2}\b)/g;
const clockWord =
  /(?<![\d.第有这那])(?:凌晨|早上|上午|中午|下午|傍晚|晚上)?(?:(?:[01]?\d|2[0-3]):[0-5]\d(?:[:][0-5]\d)?|(?:[01]?\d|2[0-3]|[零〇一二两三四五六七八九十]{1,3})(?:点(?:半|整|[零〇一二三四五六七八九十\d]{1,3}分)?(?![零〇一二三四五六七八九十\d])|时(?:整|[零〇一二三四五六七八九十\d]{1,3}分|(?=前|后|交|截止))))/g;
const compact = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s*]/g, '')
    .replace(/星期|礼拜/g, '周')
    .replaceAll('周天', '周日');
const noCode = (s: string) => s.replace(/[[【［]\s*[Ee]\s*[\dEe,，、;；\s]+[\]】］]|〔据\d+〕/gu, '');
const missing =
  /(?:没|未|无)(?:有|找到|见|列|说明|规定|法|给出|提及|写|明确|提供|出现|能核实|告诉)|找不到|不清楚|不确定|待确认|需确认/;
const estimated = /推算|计算|如果|假设|按这个速度|预计|假如|几天后|提前几|还剩|相隔/;
const limit =
  /最低|至少|最少|不(?:得|能)?(?:低于|少于|小于)|最高|最多|至多|上限|以上|以下|不(?:得|能)?(?:超过|高于|多于)|[≥≤]|[<>]=/;

function constraints(q: string) {
  const asks: Need[] = [];
  for (const sentence of q.split(/(?<=[?？!！。；;])/u)) {
    if (estimated.test(sentence) && !/截止|最迟|最晚|交作业/.test(sentence)) continue;
    const need = namedAmount(sentence);
    if (need?.due || need?.boundUnit) asks.push(need);
  }
  return asks;
}
export const checkRequired = (q: string) => constraints(q).length > 0;

// Small spelling differences don't justify replacing "下周" with "本周" or
// PM with AM. If a model converts the time, prefer the lecturer's wording.
function days(s: string) {
  return (s.match(dateWord) ?? []).map((d) => d.replace(/^(本|这)周/, '周'));
}
function clocks(s: string) {
  return (s.match(clockWord) ?? []).map((t) =>
    t.replace(/^(?:下午|傍晚|晚上)(?=1[3-9]|2[0-3])/, '').replace(/^0(?=\d:)/, ''),
  );
}
function imposed(s: string, unit: string, draft = false) {
  // No dynamic regex from user input. Capture only the number attached
  // to the named unit, never an example page number or a neighbouring amount.
  const hits: string[] = [];
  const kind = /^个?(单词|字符)$/.exec(unit)?.[1];
  for (const m of s.matchAll(
    /[+-]?(?:\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万]+(?:点[零〇一二三四五六七八九]+)?)/g,
  )) {
    const tail = s.slice(m.index + m[0].length);
    // “160 单词” and “160 个单词” are the same count. Keep a bare
    // classifier in a draft subject to review, but never as source proof.
    const matches = kind
      ? tail.startsWith(kind) || tail.startsWith('个' + kind) || (draft && tail.startsWith('个'))
      : tail.startsWith(unit);
    if (matches) hits.push(m[0]);
  }
  return hits;
}
function sections(answer: string) {
  // Keep trailing evidence markers with their sentence, including the
  // common punctuation-before-reference style. Do not split decimal values.
  const parts: string[] = [];
  let at = 0;
  for (const m of answer.matchAll(
    /[。！？!?；;\n](?:[ \t]*[[【［]\s*[Ee]\s*[\dEe,，、;； \t]+[\]】］])*/gu,
  )) {
    const end = m.index + m[0].length;
    parts.push(answer.slice(at, end));
    at = end;
  }
  parts.push(answer.slice(at));
  return parts;
}

// A narrow veto for imposed requirements. A plausible timestamp from a
// transcript, the student's own draft and a made-up source ID are not proof.
export function verifyRequirements(answer: string, question: string, sources: string[]) {
  const expected = constraints(question);
  if (!expected.length) return answer;
  const warnings = new Set<string>();
  const proof = sources.flatMap((s) => compact(s).split(/[,;。！？!?]/)).filter(Boolean);
  const parts = sections(answer);
  for (const need of expected) {
    const components = need.parts ?? [need];
    const matches = components.map((part) => proof.filter((s) => part.supports(s)));
    const full = proof.filter((s) => need.supports(s));
    const unit = need.boundUnit && compact(need.boundUnit);
    const seen = new Set<Need>();
    let withheld = false;
    for (let i = 0; i < parts.length; i++) {
      const s = compact(noCode(parts[i]));
      if (!s) continue;
      let ok = true;
      if (unit) {
        const values = imposed(s, unit, true);
        if (values.length && (limit.test(s) || need.supports(s) || s.length <= unit.length + 8)) {
          ok = full.some((p) => values.every((v) => imposed(p, unit).includes(v)));
        } else if (!values.length && need.supports(s)) ok = !!full.length;
      } else {
        const dates = days(s);
        const times = clocks(s);
        if (dates.length || times.length) {
          const relevant =
            need.due === 'both' && (!dates.length || !times.length) ? matches[dates.length ? 0 : 1] : full;
          ok = relevant.some(
            (p) => dates.every((v) => days(p).includes(v)) && times.every((v) => clocks(p).includes(v)),
          );
        }
      }
      if (!ok) {
        parts[i] = parts[i].replace(/[^\n]/g, '');
        withheld = true;
        continue;
      }
      if (missing.test(s))
        for (const part of components) {
          const knownGap = unit
            ? s.includes(unit)
            : part.due === 'day'
              ? /日期|哪天|周几|星期几|几号|截止时间/.test(s)
              : /时刻|时间|几点|截止/.test(s);
          if (knownGap) seen.add(part);
        }
    }
    if (withheld) warnings.add('模型写出的' + need.label + '无法从本次课堂原文核实，已省略。请向老师确认。');
    else {
      const gaps = components.filter((part, i) => !matches[i]?.length && !seen.has(part));
      if (gaps.length)
        warnings.add(
          '本次课堂文字中没有找到' +
            (gaps.length === components.length ? need.label : gaps[0].label) +
            '的明确依据。',
        );
    }
  }
  if (!warnings.size) return answer;
  const kept = parts
    .join('')
    .split('\n')
    .filter((s) => !s.trim() || noCode(s).replace(/[-*#：:\s]/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return [kept, '**待核对**\n' + [...warnings].join('\n')].filter(Boolean).join('\n\n');
}

export const withoutMarks = (text: string) =>
  text.replace(/〔据\d+〕(?:[ \t]*〔据\d+〕)*(?=[ \t。！.!]*\r?$)/gm, '').replace(/[ \t]+(?=\r?$)/gm, '');

// Help a learner spot a proposed value not found in the selected references.
// A matching number is never a verdict about the unit, sign, or reasoning.
export function untracedNumbers(answer: string, question: string, refs: Source[]) {
  if (answer.length > 16384) return [];
  const raw = noCode(answer);
  const seen = new Set<string>();
  const normal = (n: string) => String(Number(n));
  const gather = (text: string) => {
    for (const m of text.normalize('NFKC').matchAll(/\d+(?:\.\d+)?/g)) seen.add(normal(m[0]));
  };
  gather(question);
  for (const ref of refs) if (!ref.note) gather(ref.quote);
  for (const r of inspectArithmetic(withoutMarks(answer))) {
    if (r.status === 'match') gather(r.sides.at(-1)!.expression);
  }
  const missing = new Set<string>();
  for (const m of raw.matchAll(
    /(?<![a-zA-Z\d_.])[-+−]?(\d{1,13}(?:\.\d{1,10})?)\s*(%|°C|℃|kg|[cmk]?m|ml|像素|分钟|毫米|厘米|公里|千米|克|米|元|倍|人)(?![a-z])/gi,
  )) {
    if (!seen.has(normal(m[1]))) missing.add(m[0].trim());
    if (missing.size === 4) break;
  }
  return [...missing];
}
