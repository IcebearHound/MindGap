import { queryOf } from '../intelligence/search/rank.ts';
import { ask, type GuideInput } from './ask.ts';
import { collect, type Passage } from './collect.ts';

// Handouts often put the warning *outside* an otherwise well-formed rule.
// Such text may still be useful to read, but not to make a decision.
export function inForce(p: Passage) {
  const stale =
    /反例|错例|误区|反面|旧规|旧版|过时|作废|废止|已撤|已取消|停用|弃用|撤回|失效|不再(?:采用|执行|适用|有效)|例题|示范|仅供|假想|假定|假设/;
  if (
    stale.test(p.heading) ||
    /错误|有误/.test(p.heading) ||
    stale.test(p.body) ||
    /^(?:举例|例如|比如)/.test(p.body)
  )
    return false;
  if (p.raw && p.at != null) {
    const before =
      p.raw
        .slice(Math.max(0, p.at - 160), p.at)
        .trim()
        .split(/[。\n]/)
        .filter(Boolean)
        .at(-1) ?? '';
    const after = p.raw
      .slice(p.at + p.ref.quote.length, p.at + p.ref.quote.length + 120)
      .trim()
      .split(/[。\n]/)[0];
    const restrict = /仅限|例外|只适用|仅适用|只用于|只对|不适用|只在|仅在|前提是/;
    if (
      stale.test(before) ||
      /以下.{0,15}(?:错误|有误)/.test(before) ||
      restrict.test(before) ||
      restrict.test(after) ||
      (/^(?:但|然而|除非|否则|不过|以上|上述|上面|刚才|这(?:句|条|个|种|样|是|一)|此(?:处|句|做法)|注意|更正)/.test(
        after,
      ) &&
        (stale.test(after) || /有误|错误|不对|不可|不行|是错的|禁止|不成立|并非|有条件/.test(after)))
    )
      return false;
  }
  return true;
}

// Adjacency in a result list is not a link. Respect owners, omitted lines,
// uncertain fragments and blank lines separating two different exercises.
export function nextSentence(p: Passage) {
  const next = p.next;
  if (!next || next.warnings.length || p.at == null || next.at == null || !p.raw) return;
  const between = p.raw.slice(p.at + p.ref.quote.length, next.at);
  return /^[ \t]*(?:\r?\n[ \t]*)?$/.test(between) ? next : undefined;
}

// A previous turn is a pointer, never a document. Re-read its exact span
// against today's source. No prefix/suffix search or nearest-page fallback.
export function reread(input: GuideInput): Passage[] {
  const ref = input.previous;
  if (!ref || ref.lesson !== input.lesson.id || !ref.quote || ref.kind === '词条') return [];
  const q = ask(input);
  if (q.hint || q.selected || (q.wanted && q.wanted !== ref.kind)) return [];
  const rows = collect({ ...input, refs: [ref] }, q);
  const anchors = rows.filter(
    ({ ref: r, raw, at, warnings }) =>
      !warnings.length &&
      r.kind === ref.kind &&
      r.page === ref.page &&
      r.note === ref.note &&
      (r.kind === '课件' || r.time === ref.time) &&
      raw &&
      at != null &&
      raw.indexOf(ref.quote) === at &&
      raw.lastIndexOf(ref.quote) === at,
  );
  if (anchors.length !== 1) return [];
  const end = anchors[0].at! + ref.quote.length;
  const used: Passage[] = [];
  for (let p: Passage | undefined = anchors[0]; p && p.at! < end; p = nextSentence(p)) {
    if (!inForce(p)) return [];
    used.push(p);
    if (p.at! + p.ref.quote.length === end) return used;
  }
  return [];
}

const location =
  /(?:在|至|放进|放入|存入|移到|放到|写到|记到|贴到)[^，,。；;]{1,14}(?:面|边|侧|栏|角|处|旁|背|页|内|里|下方|上方|中间|顶部|底部|位置|末尾|开头|附近|中央|夹|柜|盒|箱|袋)/;
const place =
  /^(?:那|再|然后|还|它|这个|应该|该|要|应){0,5}(?:放|写|记|抄|画|贴|存|摆)(?:到|进|在)?(?:哪儿|哪里|何处|哪一?(?:[边面栏侧]|个位置))(?:呢)?[?？]?$/;
const diagram =
  /^(?:那|在)?(?:图|图纸|示意图|插图)[上中里](?:还|另|需|应该|要|再|得|怎么|该|应)*(?:补|标|画|加)(?:上|充|出|注)?什么[?？]?$/;
const annotate = /(?:另|再|还|同时|并|也|补|需要|应当|须|要).{0,5}(?:绘|画|标出|标注|圈出|标明|标记)/;
const timed = /计时|计秒|开始等待|开始数|等待时间|倒计时/;
export const instruction =
  /(?:^|[，,；;])(?:则|就)?([\p{Script=Han}]{0,8}?)(?:应当|应|只|要|可以|才|需|必须|只能|可)?(?:说|问|念|读|回答|提示|提醒|告知|喊|告诉)(?:一次|一声|出)?[“「]([^”」]{2,60})[”」]/u;

// A dependent “放在哪儿？” must not retrieve an unrelated place. The
// first answer can already cover it; otherwise accept a linked action.
export function dependent(input: GuideInput) {
  const placement = place.test(input.question);
  if (!placement && !diagram.test(input.question)) return;
  const used = reread(input);
  const last = used.at(-1);
  const label = placement ? '对应的放置位置' : '需要在图上补充的标记';
  if (!last) return { label };
  const role = placement ? location : annotate;
  if (used.some((p) => role.test(p.body))) return { label, covered: used };
  const next = nextSentence(last);
  if (next && inForce(next) && role.test(next.body)) {
    const object = /(?:填写|写下|写上|记下|写清|登记|标出|抄下|记录)([\p{L}]{2,10})$/u.exec(last.body)?.[1];
    const shared =
      object && placement
        ? next.body.includes(object)
        : queryOf(
            last.body.replace(/填写|需要|时候|记录|写下|记下|该怎么|然后|必须|规定|要求/g, ' '),
          ).compare(next.body).hits >= (placement ? 2 : 1);
    if (shared || (placement && /^(?:然后|接着|再)?(?:把它|将其)(?:写|记|放|画|摆|存|贴|抄)/.test(next.body)))
      return { label, extra: next };
  }
  return { label };
}

// A timing origin alone doesn't answer “when may I intervene, and what
// should I say?”. Keep the actual instruction, including any immediate limit.
export function timing(main: Passage, pool: Passage[], question: string) {
  const prev = pool.find((p) => !p.warnings.length && nextSentence(p) === main);
  const start = timed.test(main.body) ? main : prev && timed.test(prev.body) ? prev : undefined;
  const action = instruction.test(main.body) ? main : start && nextSentence(start);
  const spoken = action && instruction.exec(action.body);
  const speaker = /[，,](?:我|我们)/.test(question)
    ? undefined
    : /^([\p{Script=Han}]{2,6}?)(?:遇到|碰到|何时|什么时候|应当|该怎么)/u.exec(question)?.[1];
  if (
    !action ||
    !spoken ||
    !inForce(action) ||
    (start && !inForce(start)) ||
    /会|不|没|未|拒|别|禁|可能|打算|准备|想|^(?:他|她|他们|她们)$/.test(spoken[1]) ||
    (speaker && spoken[1] && !spoken[1].includes(speaker)) ||
    !/(?:若|如果|当|一旦|只有|只要|才|时[，,]|分钟|秒|小时)/.test(action.body)
  )
    return { gap: true, used: start ? [start] : [] };
  const used = start && start !== action ? [start, action] : [action];
  const limit = nextSentence(action);
  if (
    limit &&
    /(?:不要|不得|禁止|严禁|不许|不能|切勿|不可).{0,32}(?:说|问|读|念|提示|提醒|回答|指示|指向|喊|开口)/.test(
      limit.body,
    )
  )
    used.push(limit);
  return { gap: false, used };
}
