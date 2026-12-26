import type { Note, Source } from '../core/model.ts';
import { revisions } from '../core/corrections.ts';
import { pageOf, timeline } from '../core/timeline.ts';
import { citation } from '../intelligence/search/passages.ts';
import { queryOf } from '../intelligence/search/rank.ts';
import { ask, key, type Guide, type GuideInput } from './ask.ts';
import { collect, originalNote, type Passage } from './collect.ts';
import type { Similarity } from './focus.ts';
import { questions } from './goals.ts';
import { citations, place } from './index.ts';
import { numberOf, readings } from './relations.ts';
import { requirement, type Need } from './requirement.ts';
import { readingGuide } from './reconcile.ts';
import { compareLimit, hasMeasure, measured, offsets, substitute } from './measured.ts';
import { variants } from './versions.ts';

type Reading = Guide & { mode: '课堂对读' | '笔记核对' | '资料不足' | '出处对照' };
export const noteRequest =
  /(?:记下来的?|记的|记成|记错|写的|抄的|听成|笔记|这份记录|我的记录).{0,48}(?:对吗|对了[吗么]|反了|听错|记错|漏记|记反|相符|一样吗|[对错]不[对错]|哪[里儿]不对|出错|要改|正确|有误|错了|准确|对不|需要改|靠谱吗|对了|对吧|核对|改正|漏了|错在|(?:记|改|写|抄)[对全]了?[没吗么]|(?:能不能|能|可以)用.{0,14}吗|逐项(?:看|查|对))|(?:检查|核对|校对|纠正|订正|对照).{0,10}(?:笔记|我[的写]的?记录|这份记录|我记的)|(?:帮我|请)(?:看看|看下|看一下)(?:我的|这条)?笔记/;
const changing =
  /改(?:[为成作到在用放]|贴|选|换|口|过|动|了|的)|换(?:成|了|到|在|过|位置)|更正|改正|调整|原定|最[后终].{0,8}(?:版|决定|确定|采用)|原先.+现在|原来.+现在|到底.{0,12}为准/;
const revision =
  /(?<!不|没|未经|没有)(?:改(?:为|成|用|作|到|在|放|贴|选|去|拿|写成|交|看|从|回|按|由|走|做)|换成|换到|移到|调到|提前到|推迟到|更正(?!后)|作废|不再|取消原|实际(?:应|是|要)|以.{1,20}为准|应为)/;
const preserve = /(?:没错|没问题|保持原|不改|不动|不变|不用改|原样|照旧|还是按|仍按|照(?:课件|投影|原))/;
const tentative = /原先|原定|初步|暂(?:定|时|用|按)|之前|原来|草案|原版|拟[在定用]|预计|方案[一甲]/;
const why = /为什么|为啥|为何|原因|理由|干嘛|怎么会|有什么用|什么考虑|有啥用|出于什么/;
const cause =
  /因为|所以|否则|为(?:了|的是|避免|方便|区分|了避免|防止|保证|减少)|以免|只有这样|有利于|不然|难以|无法|影响|容易|会导致|才能|有限|装不下|拿不下|容不下|不够|看不|听不|来不及|不便|不利|会让|目的(?:是|在)|避免|便于|防止|造成|从而|以便|这样就|(?:太|过于|比较|非常|特别|很)[长短大小宽窄快慢高低]/;
const proposal =
  /(?:能不能|能否|可以|可不可以|是说|可否|是不是|就[够行]|必须|不[能用要该可]|要不要|是否|需不需要|够吗|能这(?:么|样).{0,8}吗)/;
const constraint =
  /只(?:能|用|需|有|要|[保留下写填选放交带算])|不要|禁止|不能|不应|不可|别|不[用必再许]|没[有做去走用]|仅限|不得|必须|拒绝|不变|不固定|不[会动]|至少|仍然|保持|否则/;
const contrast = /不要|禁止|不能|不应|不可|别|不[用必许]|不得|拒绝/;
const illustration = /^(?:例如|比如|以.{1,20}为例|假设|假如|举例|示例|例[:：])/;
const hypothetical = /^(?:如果|要是|一旦|若|当.{1,18}时|万一)/;
const repair = /抄错|写错|记错|填错|录错|标错|弄错|出错|有误/;
const checkAction = /怎么(?:检?查|核|确认|判)|如何(?:检?查|核对|确认|判)|才算|怎么知道/;
const verification = /检查|核对|确认|检验|比对|核实|复核|验证|观察/;
const orient = /对准|对齐|重合|平行|垂直|靠齐/;
const dimensions = /多(?:宽|高|长(?!时间)|厚|深)|宽高|尺寸分别/;
const compute = /(?:各|分别).{0,6}多少|(?:带我|帮我).{0,6}(?:算|分|推).{0,3}一遍|接着.{0,12}(?:推|算)|怎么算/;
const remedy =
  /^(?:改为|反而|换成|应(?:当|该)|请|要|需要|先|再|继续|保持|等到|建议|正确)|[，,](?:要|先|再|继续|安静|保持|等到|接着)|再.{1,8}(?:前|后|结束)/;
const combine = /分别|各[要自是含需有填写放用带]|两(?:种|个|份|张|边|组|项).{0,8}(?:弄反|区分|一样)|分别是/;
const pointing =
  /^(?:那|接着|然后|继续|再问)|前者|后者|第[一二三四五六七八九1-9](?:个|种|项|条|处|块|份|张|组)|这(?:个|种|样|么)|那(?:个|种|样|么|一)|刚才|上个|前面/;
const submit =
  /交(?:上去|作业|一|给|到|什么|哪些|吗|了|够)|提交|上交|要带|交什么|只.{2,24}(?:就行|可以吗|够吗|行吗)/;
const deliverable =
  /应交|要交|提交|交(?:给|上|到|一|来|齐)|上交|附上|一起交|另带|同时带|还要|都要|须带|包括|包含/;
const detail =
  /(?:列出|需要|放|标|写|填|印|贴|呈现|提供|准备|包含|保留|拍|带)(?:哪|什么|啥|几)|什么(?:内容|信息)|各要|哪些东西/;
const list =
  /包括|包含|需(?:要|求)|列(?:出|明)|写|放|填|标出|保留|留(?:下|给)|应当|要有|只[用能准]|[、；]|(?:一[份张件]|一项).+另/;
const audience = /(?:面向|给|找|请|招|选|让|帮|为|邀请|适合|服务|针对)(?:哪(?:些|种|类)|谁)|什么人|对象|受众/;
const user =
  /(?:给|找|供|请|选|让|邀请|招|面向|服务|适合|针对|专门供).{1,32}(?:人|同学|学生|者|员|群体|用户|观众|客户|读者|新手|群众|小组|成员)|对象是|受众是/;
const clean = (s: string) => s.replace(/[？?！!。]+$/u, '').trim();

function namedRequirement(s: string): Need | undefined {
  // A requirement attached to one attribute doesn't certify all attributes.
  // Keep the unknown noun phrase rather than answering from a nearby number.
  const normalized = clean(s).replace(/(?:了吗|呢|吗|么|了|吧)$/u, '');
  const field =
    /(?:规定|指定|明确|要求|推荐).{0,6}?(?:什么|哪个|哪种|哪一[类种]|哪些)([\p{L}]{2,10})$/u.exec(
      normalized,
    )?.[1] ??
    /(?:^|关于|对于|时|对|的|[,，；;])([\p{L}]{2,9}?)(?:有(?:没有|什么)?|是否有|有无)(?:明确|具体|特殊|硬性|统一)?(?:要求|规定|限制|标准|说明)$/u.exec(
      normalized,
    )?.[1];
  if (!field || /办法|具体|东西|规定|限制|要求|内容|我们|还有|有没有|必须/.test(field)) return;
  const term = field.replace(/^(?:还|另|老师|要|用|在|这个|这种)/, '');
  if (term.length < 2) return;
  const noun = term.slice(-2);
  return {
    label: '「' + term + '」的具体要求',
    supports: (text) => text.includes(term) || text.includes(noun),
  };
}

type Part = { topic: ReturnType<typeof queryOf>; text: string; need?: Need };
const normalize = (s: string) =>
  s.replace(/([抄填写标录])(?:有误|错误)/g, '$1错').replace(/[下上左右]沿/g, (s) => s[0] + '边');
function parts(input: GuideInput) {
  const chunks = questions(input.question) ?? input.question.split(/(?<=[?？])/);
  return chunks
    .map((x) => x.trim())
    .filter((x) => x && !/^(?:我怕|我担心|我有点|不太明白|谢谢|麻烦了|我总是|我老是)/.test(x))
    .flatMap((text) => {
      const split =
        /^(.+(?:怎么|如何|哪[条种张块儿个里]|什么).*)[，,；;]([^，,；;。]{1,22}(?:几|多少|何时|截止)[^，,；;。]*)$/.exec(
          text,
        );
      return split && chunks.length < 3 && !combine.test(text) ? [split[1] + '？', split[2]] : [text];
    })
    .map((text): Part => {
      const q = ask({ ...input, question: text });
      const need = namedRequirement(text) ?? requirement(text, q);
      const tail = text
        .split(/[。！!]/)
        .at(-1)
        ?.trim();
      // In “...我要重做。支架怎么摆？” the operation belongs to the
      // stand, not every noun in the opening sentence.
      const subject = tail && /^[\p{L}]{2,12}(?:怎么|如何|从什么|要怎么|该怎么)/u.test(tail) ? tail : text;
      return { text, topic: queryOf(normalize(subject)), need };
    });
}

function match(topic: Part['topic'], body: string) {
  const hit = topic.compare(normalize(key(body)));
  return Math.min(hit.hits, 4) * 0.081 + hit.weak * 0.09 + hit.lexical * 0.18;
}

// The note is the claim being checked. It must never compete with the
// lecturer's statement for the position of best answer.
function selectedNote(input: GuideInput): Note | undefined {
  const { lesson: l, page, question } = input;
  const notes = l.notes.filter((n) => n.type === 'note' && !n.sample && originalNote(n) && !!n.text.trim());
  if (input.note) return notes.find((n) => n.id === input.note && pageOf(l, n) === page);
  const old = revisions(l).current;
  // An explicit page number or a unique title fragment can move the check.
  // “那页” on its own, or an equally good match on two pages, cannot.
  const pageNo = /(?:\bP\s*(\d+)\b|第\s*(\d+|[一二三四五六七八九])\s*页)/i.exec(question);
  const title = /([^，,。？！?]{2,26})那一?页/.exec(question)?.[1];
  let target = page;
  if (pageNo) target = numberOf(pageNo[1] ?? pageNo[2]) - 1;
  else if (/上一?页|前一页/.test(question)) target--;
  else if (/下一?页/.test(question)) target++;
  else if (/那一?页/.test(question)) {
    if (!title) return;
    const suffix = key(title.replace(/^(?:我在|在|关于|看|课件|我记在|请核对)/, '').replace(/的$/, ''));
    const matching = l.slides
      .flatMap((s, i) => {
        const name = key(s.title);
        for (let n = Math.min(20, suffix.length); n >= (suffix.length === 2 ? 2 : 3); n--) {
          if (name.includes(suffix.slice(-n))) return [{ i, n }];
        }
        return [];
      })
      .sort((a, b) => b.n - a.n);
    if (!matching.length || matching[1]?.n === matching[0].n) return;
    target = matching[0].i;
  } else if (!/这(?:一)?页|本页/.test(question)) {
    const named = notes.filter(
      (n) =>
        !old.has(n.id) &&
        n.text.trim().length >= 4 &&
        question.includes(n.text.trim().replace(/[。！]$/, '')),
    );
    if (named.length) return named.length === 1 ? named[0] : undefined;
  }
  const candidates = notes.filter((n) => !old.has(n.id) && pageOf(l, n) === target);
  if (candidates.length === 1) return candidates[0];
  const topic = queryOf(question);
  const ranked = candidates
    .map((n) => ({ n, fit: match(topic, n.text.slice(0, 600)) }))
    .sort((a, b) => b.fit - a.fit);
  if (ranked.length >= 2 && ranked[0].fit > 0.16 && ranked[0].fit - ranked[1].fit > 0.09) return ranked[0].n;
}

type Row = { p: Passage; score: number; sim: number; words: number; common: number; prior: boolean };
const rule = (p: Passage) => p.ref.kind === '课件';
const spoken = (p: Passage) => p.ref.kind === '转写';
const byScore = (a: Row, b: Row) => b.score - a.score;
function order(a: Passage, b: Passage) {
  return a.ref.page - b.ref.page || a.ref.time - b.ref.time || (a.at ?? 0) - (b.at ?? 0);
}
const cleanText = (s: string) => normalize(s.normalize('NFKC').toLowerCase());

// Resolve “the other one” only against sentences that really occur in
// a previous citation and still exist. Never treat generated prose as data.
function referred(p: Passage, refs: Source[]) {
  return refs.some(
    (s) =>
      s.lesson === p.ref.lesson &&
      s.page === p.ref.page &&
      s.kind === p.ref.kind &&
      s.time === p.ref.time &&
      s.quote.includes(p.ref.quote),
  );
}
function ordinal(question: string, rows: Row[]) {
  const n = /第([一二三四五六七八九1-9])(?:个|种|项|条|处|块|份|张|组)/.exec(question)?.[1];
  const items = rows.filter((r) => r.prior && rule(r.p)).sort((a, b) => order(a.p, b.p));
  if (items.length < 2) return;
  if (n) return items[numberOf(n) - 1];
  if (items.length === 2)
    return /后者/.test(question) ? items[1] : /前者/.test(question) ? items[0] : undefined;
}
function answers(part: Part, p: Passage) {
  const t = part.text,
    body = p.body;
  return (
    (audience.test(t) && user.test(body) ? 0.15 : 0) +
    (detail.test(t) && list.test(body) ? 0.1 : 0) +
    (submit.test(t) && deliverable.test(body) ? 0.14 : 0) +
    (why.test(t) && cause.test(body) ? 0.11 : 0) +
    (changing.test(t) && (revision.test(body) || tentative.test(body)) ? 0.14 : 0) +
    (proposal.test(t) && constraint.test(body) ? 0.145 : 0) +
    (repair.test(t) && repair.test(body) ? 0.14 : 0) +
    (checkAction.test(t) && verification.test(body) ? 0.12 : 0) +
    (dimensions.test(t) && hasMeasure(body) ? 0.1 : 0) +
    (/对(?:准|齐)?哪/.test(t) && orient.test(body) ? 0.12 : 0) +
    (part.need?.supports(body) ? 0.15 : 0)
  );
}

async function rank(input: GuideInput, goals: Part[], note: Note | undefined, similar?: Similarity) {
  const l = input.lesson,
    q = ask(input);
  const prompt = note ? note.text.slice(0, 200) : input.question;
  const topic = queryOf(normalize(prompt));
  const follow = !!input.context && pointing.test(input.question);
  const previous = follow ? (input.previousRefs ?? []) : [];
  const nearby = new Set<number>();
  for (const r of [...previous, ...input.refs]) {
    if (nearby.size >= 2) break;
    if (r.page !== input.page && r.lesson === l.id && l.slides[r.page] && !r.note && r.quote)
      nearby.add(r.page);
  }
  const frames = timeline(l);
  // On a short deck, look for fields on other slides even if retrieval
  // used its slots on captions. Only the shortlist is sent to the model.
  if (!note && l.slides.length <= 8 && l.slides.reduce((n, s) => n + s.text.length, 0) <= 5000)
    l.slides.forEach((_, i) => nearby.add(i));
  const all = collect(input, q, nearby);
  const onSlide =
    !note &&
    all.some((a) => rule(a) && a.ref.page === input.page && topic.compare(cleanText(a.body)).hits >= 2);
  const anchored = new Set(
    onSlide
      ? all
          .filter((p) => spoken(p) && p.ref.page === input.page && topic.compare(cleanText(p.body)).hits > 0)
          .map((p) => p.ref.time)
      : [],
  );
  const usable = all.filter(
    (p) =>
      (rule(p) || spoken(p)) &&
      p.body.length >= 4 &&
      (!p.warnings.length ||
        (spoken(p) &&
          !p.warnings.some((w) => w.includes('自动')) &&
          (frames[p.ref.page].method === 'text' || (p.ref.page === input.page && anchored.has(p.ref.time))))),
  );
  const ranked = usable
    .map((p): Row => {
      const prior = referred(p, previous);
      const common = match(topic, p.body);
      const words = topic.compare(cleanText(p.body)).hits;
      const asks = Math.max(0, ...goals.map((g) => match(g.topic, p.body) + answers(g, p)));
      const score =
        common * 0.7 +
        asks * 0.65 +
        (p.ref.page === input.page ? 0.072 : 0) +
        (prior ? 0.14 : 0) +
        (rule(p) ? 0.034 : 0);
      return { p, prior, words, common, score, sim: 0 };
    })
    .sort(byScore);
  const rows: Row[] = [];
  let budget = 1450;
  for (const row of ranked) {
    if (rows.length === 32) break;
    if (row.p.body.length + 6 > budget) continue;
    budget -= row.p.body.length + 6;
    rows.push(row);
  }
  const fits =
    rows.length && similar
      ? await similar(
          prompt.slice(0, 215),
          rows.map((r) => r.p.body),
        )
      : [];
  rows.forEach((r, i) => {
    r.sim = fits[i] ?? 0;
    if (r.sim) r.score += (r.sim - 0.5) * 0.85;
  });
  return { rows: rows.sort(byScore), all, usable, topic };
}

// A corrected value or place needs both the earlier statement and the
// spoken change. Require an actual bridge, not simply a shared page.
function amendment(slides: Row[], voice: Row[]) {
  const pairs = voice
    .filter((r) => revision.test(r.p.body) && !illustration.test(r.p.body) && !hypothetical.test(r.p.body))
    .flatMap((v) => {
      const changes = queryOf(v.p.body);
      return slides
        .map((w) => {
          const shared = changes.compare(cleanText(w.p.body)).hits;
          const original = tentative.test(w.p.body);
          if (!w.words && !v.words && !w.prior && !v.prior) return;
          if (!shared && !(original && v.words && w.words)) return;
          if (!original && shared < 2 && (!w.words || !v.words)) return;
          const speech = measured(v.p.body).match(/\d+(?:\.\d+)?[a-zA-Z]+/g);
          const sameReading = measured(w.p.body)
            .match(/\d+(?:\.\d+)?[a-zA-Z]+/g)
            ?.some((value) => speech?.includes(value));
          return {
            v,
            w,
            score: shared * 0.12 + w.score + v.score + (original ? 0.24 : 0) + (sameReading ? 0.45 : 0),
          };
        })
        .filter((x) => !!x);
    })
    .sort((a, b) => b.score - a.score);
  if (!pairs.length || (pairs[1] && pairs[0].v !== pairs[1].v && pairs[0].score - pairs[1].score < 0.1))
    return;
  return pairs[0];
}

function neighbour(a: Row, b: Row) {
  return (
    a.p.next === b.p ||
    b.p.next === a.p ||
    (spoken(a.p) && spoken(b.p) && Math.abs(a.p.ref.time - b.p.ref.time) <= 12)
  );
}

type Selection = {
  selected: Set<Row>;
  change?: { v: Row; w: Row; keep?: Row };
  summary?: string;
  partial?: string;
};
function limitSteps(
  group: Row[],
  limit: NonNullable<ReturnType<typeof compareLimit>>,
): Selection | undefined {
  const basis = group.find((r) => r.p === limit.p);
  if (!basis) return;
  const selected = new Set([basis]);
  const orderByTime = group
    .filter((r) => spoken(r.p) && !illustration.test(r.p.body))
    .sort((a, b) => order(a.p, b.p));
  const stops = orderByTime.filter((r) =>
    /(?:超(?:过|了|限|出)|越界).{0,9}(?:停|别|不|不能|暂缓|暂停)/.test(r.p.body),
  );
  if (stops.length === 1) {
    const stop = stops[0];
    const boundary = orderByTime.find(
      (r) => r.p.next === stop.p && /算通过|算合格|达标|也可以/.test(r.p.body),
    );
    if (boundary && limit.inclusive) selected.add(boundary);
    selected.add(stop);
    const after = orderByTime[orderByTime.indexOf(stop) + 1];
    if (after && neighbour(stop, after) && /先.{1,25}再/.test(after.p.body)) {
      selected.add(after);
      const next = orderByTime.find((r) => r.p === after.p.next);
      if (next && /仍|还|无误|没错/.test(next.p.body) && /超|越界/.test(next.p.body)) selected.add(next);
    }
  }
  return { selected, summary: limit.answer };
}
function choose(
  rows: Row[],
  goals: Part[],
  question: string,
  note: Note | undefined,
  follow: boolean,
): Selection | undefined {
  const slides = rows.filter((r) => rule(r.p)),
    voice = rows.filter((r) => spoken(r.p));
  const selected = new Set<Row>();
  const use = (r?: Row) => {
    if (r && ![...selected].some((x) => x.p.body === r.p.body)) selected.add(r);
  };
  const causal = why.test(question);
  const mentioned = (r: Row) => !!r.words || r.sim >= 0.6 || r.prior;
  const hasTopic = (r: Row) => (r.words > 0 && r.common > 0.085) || r.sim >= 0.64 || r.prior;
  const named = ordinal(question, rows);
  const change = changing.test(question) || note ? amendment(slides, voice) : undefined;
  if (change) {
    use(change.w);
    use(change.v);
    const theme = queryOf(change.w.p.body + ' ' + change.v.p.body);
    const reasons = voice
      .filter((c) => c !== change.v && neighbour(c, change.v) && c.p.body.length >= 6)
      .map((c) => {
        const overlap = theme.compare(cleanText(c.p.body)).hits;
        const distance = Math.abs(c.p.ref.time - change.v.p.ref.time);
        return { c, overlap, distance };
      })
      .filter(
        ({ c, overlap }) =>
          (overlap || c.words || c.sim > 0.6) &&
          (cause.test(c.p.body) || (causal && !revision.test(c.p.body))),
      )
      .sort(
        (a, b) =>
          Number(cause.test(b.c.p.body)) - Number(cause.test(a.c.p.body)) ||
          b.overlap - a.overlap ||
          a.distance - b.distance,
      );
    use(reasons[0]?.c);
    const keep = voice.find(
      (r) =>
        r !== change.v &&
        preserve.test(r.p.body) &&
        Math.abs(change.v.p.ref.time - r.p.ref.time) <= 15 &&
        (r.words || match(theme, r.p.body) > 0.08 || /照(?:投影|课件|原)/.test(r.p.body)),
    );
    if (keep) {
      use(keep);
      // “The other value stays as projected”: recover the corresponding
      // line as well, not just the old cell or the words “no change”.
      const paired = slides.find(
        (r) => r !== change.w && neighbour(r, change.w) && r.words && hasMeasure(r.p.body),
      );
      if (paired && !hasMeasure(keep.p.body)) use(paired);
      const check = voice.find(
        (r) => r !== change.v && r !== keep && neighbour(keep, r) && r.words >= 2 && contrast.test(r.p.body),
      );
      if (check) {
        use(check);
        const detail = slides.find((r) => !selected.has(r) && r.words && orient.test(r.p.body));
        if (detail) {
          use(slides.find((r) => r.p.next === detail.p && /就是|即为|叫作/.test(r.p.body)));
          use(detail);
        }
      }
    }
    return { selected, change: { ...change, keep } };
  }
  if (named) use(named);
  if (note) {
    // Prefer the rule applying to the exact condition in the student's
    // note. Keep exceptions next to their own subject.
    const anchor = slides.find((r) => r.words && hasTopic(r));
    if (!anchor) {
      // A recording without a usable slide can stand on its own if the
      // actual phrase occurs in a caption with a reliable location.
      const primary = voice.find((r) => !r.p.warnings.length && r.words >= 2 && r.common > 0.19);
      if (!primary) return;
      use(primary);
      if (contrast.test(primary.p.body))
        use(
          voice.find(
            (r) =>
              r !== primary &&
              !r.p.warnings.length &&
              neighbour(r, primary) &&
              r.p.ref.time >= primary.p.ref.time &&
              remedy.test(r.p.body),
          ),
        );
      return { selected };
    }
    use(anchor);
    const who = audience.test(question) || user.test(note.text);
    if (who) use(slides.find((r) => user.test(r.p.body) && neighbour(r, anchor)));
    for (const r of slides)
      if (
        neighbour(r, anchor) &&
        r !== anchor &&
        (r.words > 0 || (r.sim > 0.57 && (constraint.test(r.p.body) || remedy.test(r.p.body)))) &&
        r.score >= anchor.score - 0.37 &&
        !(!r.words && /^(?:若|如果|当|一旦|.{1,8}时[，,])/.test(r.p.body))
      )
        use(r);
    // Keep the alternative that follows a prohibition. “Don't do X”
    // alone does not tell the student what to do instead.
    if (contrast.test(anchor.p.body))
      use(
        slides.find(
          (r) =>
            r.p === anchor.p.next &&
            remedy.test(r.p.body) &&
            !/^(?:若|如果|当|一旦|.{1,8}时[，,])/.test(r.p.body),
        ),
      );
    const h = queryOf(anchor.p.body);
    const said = voice.find(
      (v) =>
        hasTopic(v) &&
        (match(h, v.p.body) > 0.085 || (constraint.test(v.p.body) && (v.words || v.sim > 0.64))),
    );
    use(said);
    if (said && compute.test(question)) {
      // Prefer the formula and a reported result over a threshold or an
      // aside about last week's exercise.
      const formula = slides.find(
        (r) =>
          /等于|乘以|除以|相加|相减|计算公式/.test(r.p.body) &&
          goals.some((g) => g.topic.compare(cleanText(r.p.body)).hits >= 2),
      );
      if (formula) {
        use(formula);
        const reported = voice.filter(
          (r) =>
            hasMeasure(r.p.body) &&
            /得到|结果|算出|读出|测得|复核/.test(r.p.body) &&
            !illustration.test(r.p.body),
        );
        if (reported.length === 1) use(reported[0]);
        return { selected, partial: '找到了选用的办法和公式，尚未算出各项结果。' };
      }
    }
    if (said && selected.size < 4) {
      const support = [...selected].filter((r) => rule(r.p)).map((r) => queryOf(r.p.body));
      const extra = voice
        .filter((r) => r !== said && neighbour(r, said) && r.p.body.length >= 7)
        .map((r) => ({
          r,
          overlap: Math.max(...support.map((t) => t.compare(cleanText(r.p.body)).hits)),
        }))
        .filter(({ r, overlap }) => overlap >= 2 || (constraint.test(r.p.body) && (overlap || r.words >= 2)))
        .sort((a, b) => b.overlap - a.overlap || byScore(a.r, b.r));
      use(extra[0]?.r);
    }
    return { selected };
  }

  // Cover each different question before using the remaining space for
  // context. A bare mention of the object never satisfies a measured field.
  for (const g of goals) {
    // In “if space runs out, use thumbnails” matching only the action
    // does not show the condition holds. Look for the condition itself.
    const fit = (r: Row) => {
      const body = r.p.body;
      if (illustration.test(body) || (g.need && !g.need.supports(body))) return false;
      const progression = /越.+越|愈.+愈|逐渐|越来越/;
      if (!hypothetical.test(body) || (follow && progression.test(question) && progression.test(body)))
        return true;
      const premise = body.split(/[，,]/)[0].replace(/^(?:如果|要是|一旦|若|万一|当)/, '');
      return g.topic.compare(cleanText(premise)).hits > 0;
    };
    const relevant = (r: Row) =>
      g.topic.compare(cleanText(r.p.body)).hits > 0 || (mentioned(r) && answers(g, r.p) > 0.08);
    const value = (r: Row) => match(g.topic, r.p.body) + r.score * 0.27 + answers(g, r.p);
    const byFit = (a: Row, b: Row) => value(b) - value(a);
    const prose = slides.filter((r) => fit(r) && relevant(r)).sort(byFit);
    const spoken = voice.filter((r) => fit(r) && relevant(r)).sort(byFit);
    const decision = proposal.test(g.text) || submit.test(g.text);
    const ruling =
      decision &&
      spoken.find((r) =>
        submit.test(g.text)
          ? deliverable.test(r.p.body)
          : constraint.test(r.p.body) &&
            (!hypothetical.test(r.p.body) || follow || /如果|要是|假如|越.+越/.test(question)),
      );
    if (!named || g.need) {
      const top = prose[0];
      if (top && (!ruling || answers(g, top.p) || g.need || !causal)) use(top);
      if (top && checkAction.test(g.text) && verification.test(top.p.body)) {
        use(slides.find((r) => r.p.next === top.p && /^先/.test(r.p.body) && (r.words || r.sim > 0.6)));
        const action = queryOf(top.p.body);
        const qualifiers = slides.filter(
          (r) =>
            r !== top &&
            /^(?:检查|核对|比对)时/.test(r.p.body) &&
            /[，,](?:别|不要|不|不能)/.test(r.p.body) &&
            action.compare(cleanText(r.p.body)).hits >= 2,
        );
        if (qualifiers.length === 1) use(qualifiers[0]);
      }
      if (
        (combine.test(g.text) || submit.test(g.text)) &&
        prose[1] &&
        (!dimensions.test(g.text) || hasMeasure(prose[1].p.body)) &&
        (answers(g, prose[1].p) > 0 || value(prose[1]) > 0.18)
      )
        use(prose[1]);
    }
    if (ruling) use(ruling);
    else if (
      spoken.length &&
      (!decision || !hypothetical.test(spoken[0].p.body)) &&
      (!prose.length ||
        (!g.need &&
          (submit.test(g.text) ||
            named ||
            (!combine.test(g.text) &&
              /怎么|如何|哪儿/.test(g.text) &&
              g.topic.compare(cleanText(spoken[0].p.body)).hits > 0 &&
              (spoken[0].words >= 3 ||
                (g.topic.compare(cleanText(prose[0].p.body)).hits > 0 &&
                  queryOf(prose[0].p.body).compare(cleanText(spoken[0].p.body)).hits > 0))) ||
            value(spoken[0]) > value(prose[0]) + 0.07 ||
            (constraint.test(spoken[0].p.body) && !combine.test(question)))))
    )
      use(spoken[0]);
  }
  const said = [...selected].find((r) => spoken(r.p));
  if (repair.test(question) && said && repair.test(said.p.body)) {
    const correction = slides.find((r) => selected.has(r) && repair.test(r.p.body));
    if (correction) {
      use(
        slides.find(
          (r) =>
            r.p === correction.p.next &&
            /^(?:把|再|然后|将|并|在|另)/.test(r.p.body) &&
            queryOf(correction.p.body).compare(cleanText(r.p.body)).hits > 0,
        ),
      );
      use(
        voice.find(
          (r) =>
            r !== said &&
            neighbour(said, r) &&
            r.p.ref.time >= said.p.ref.time &&
            /还(?:请|要|需)|再|别忘|同时/.test(r.p.body),
        ),
      );
    }
  }
  if (combine.test(question) && /分别从|从哪儿来|怎么算|怎么看/.test(question)) {
    const basis = voice.find((r) => r.words >= 2 && /加|减|乘|除|算出|算回/.test(r.p.body));
    if (basis) {
      use(basis);
      use(
        voice.find(
          (r) =>
            r.p === basis.p.next &&
            /^(?:你要|要是|如果|假如|否则)/.test(r.p.body) &&
            /(?:就|还|也|只|会)/.test(r.p.body),
        ),
      );
      const source = voice.find(
        (r) =>
          r.words &&
          r !== basis &&
          r.p.ref.time < basis.p.ref.time &&
          basis.p.ref.time - r.p.ref.time <= 15 &&
          /已知|给定|原始|起点|开始|第一次|初始/.test(r.p.body),
      );
      if (source) {
        use(source);
        use(voice.find((r) => r.p === source.p.next && /加|减|算|再|最后/.test(r.p.body)));
      }
    }
  }
  if (dimensions.test(question) && compute.test(question)) {
    const start = slides.find((r) => selected.has(r) && hasMeasure(r.p.body));
    const step = start && slides.find((r) => r.p === start.p.next && hasMeasure(r.p.body));
    if (step) {
      use(step);
      use(slides.find((r) => r.p === step.p.next && hasMeasure(r.p.body)));
    }
  }
  if (follow && compute.test(question)) {
    for (const step of voice.filter((r) => selected.has(r))) {
      use(
        voice.find(
          (r) =>
            r.p === step.p.next &&
            /^(?:先|把|再|接着|然后)/.test(r.p.body) &&
            /相加|相减|算出|得到|代入/.test(r.p.body),
        ),
      );
    }
    for (const step of slides.filter((r) => selected.has(r))) {
      use(slides.find((r) => r.p === step.p.next && /算出|得到|接着|继续|再算/.test(r.p.body)));
      use(
        slides.find(
          (r) =>
            /加|减/.test(r.p.body) &&
            r !== step &&
            queryOf(step.p.body).compare(cleanText(r.p.body)).hits >= 2,
        ),
      );
    }
  }
  if (causal) {
    const causeRow = voice.find((r) => cause.test(r.p.body) && (said ? neighbour(r, said) : mentioned(r)));
    use(causeRow);
    // In speech a reason often spans two neighbouring captions: first
    // the physical constraint, then its consequence. Keep separate times.
    if (causeRow) {
      const prior = voice
        .filter((r) => r.p.ref.time < causeRow.p.ref.time && neighbour(r, causeRow))
        .sort((a, b) => order(b.p, a.p))[0];
      if (
        prior &&
        (prior.words ||
          prior.sim >= 0.53 ||
          cause.test(prior.p.body) ||
          (/^(?:否则|不然|所以|因此|这样)/.test(causeRow.p.body) && prior.p.body.length >= 8))
      )
        use(prior);
    }
    if (!named) use(slides.find((r) => cause.test(r.p.body) && mentioned(r)));
    if (said)
      use(voice.find((r) => neighbour(said, r) && r !== said && constraint.test(r.p.body) && r.words > 0));
  }
  if (submit.test(question) && !follow) use(slides.find((r) => deliverable.test(r.p.body) && mentioned(r)));
  if (!selected.size) return;
  return {
    selected,
    partial:
      compute.test(question) && (follow || dimensions.test(question))
        ? '这里只列出计算依据，尚未逐项算出结果。'
        : undefined,
  };
}

function conflict(used: Passage[], all: Passage[], input: GuideInput) {
  const rows = readings(all);
  for (const p of used) {
    const same = variants(p, all, rows, ask(input));
    if (same) return same;
  }
}

// A new subquestion can name a different operation. Demand a unique
// stronger literal match before leaving the selected page. A suggestion,
// previous answer or stale note is never used as a source for this step.
function complement(used: Passage[], usable: Passage[], goals: Part[], frame: number, prior: Passage[]) {
  const slides = usable.filter(rule);
  for (const { text, need } of goals) {
    const subject = text.split(/怎么|什么|如何|哪|多少|谁|几/)[0];
    if (goals.length === 1 || need || subject.length < 3 || /[，,。]/.test(subject)) continue;
    const topic = queryOf(normalize(subject));
    if (used.some((p) => topic.compare(cleanText(p.body)).hits > 0)) continue;
    const candidates = slides.filter(
      (p) => p.ref.page !== frame && !illustration.test(p.body) && topic.compare(cleanText(p.body)).hits >= 2,
    );
    if (candidates.length === 1 && !used.includes(candidates[0])) used.push(candidates[0]);
  }
  const focus = used.filter(spoken);
  for (const cue of focus) {
    if (prior.length && hypothetical.test(cue.body)) {
      const noun = /(?:核对|确认|检查|查)([\p{Script=Han}]{2,8})(?=[，,；;]|$)/u.exec(cue.body)?.[1];
      if (!noun) continue;
      const rules = slides.filter(
        (p) =>
          p.body.includes(noun) &&
          /(?:要|应|需|必须|确保|保持|不得|不能|不可|不许)/.test(p.body) &&
          !illustration.test(p.body),
      );
      if (rules.length === 1 && !used.includes(rules[0])) {
        // A past quote can establish what “that” means without being a
        // second answer to the learner's new, narrower condition.
        if (used.filter(rule).length === 1) {
          const past = used.find(rule)!;
          if (
            prior.includes(past) &&
            !past.body.includes(noun) &&
            !goals.some((g) => g.need || g.topic.compare(cleanText(past.body)).hits >= 2)
          )
            used.splice(used.indexOf(past), 1);
        }
        used.push(rules[0]);
      }
      const next = usable
        .filter((p) => spoken(p) && p.ref.page === frame && p.ref.time > cue.ref.time)
        .sort(order)[0];
      if (next && next.ref.time - cue.ref.time <= 12 && /先.{1,25}再/.test(next.body) && !used.includes(next))
        used.push(next);
    }
    if (orient.test(cue.body) && goals.some((g) => /对哪|怎么核/.test(g.text))) {
      const step = /第[一二三四五六七八九\d][道次步]/.exec(cue.body)?.[0];
      if (!step) continue;
      const target = slides.filter((p) => p.ref.page === frame && p.body.includes(step));
      if (target.length !== 1) continue;
      const start = slides.find((p) => p.next === target[0] && /^再/.test(target[0].body));
      for (const p of [start, target[0]]) if (p && !used.includes(p)) used.push(p);
    }
  }
}

export async function crossRead(input: GuideInput, similarity?: Similarity): Promise<Reading | undefined> {
  const l = input.lesson;
  if (
    input.material ||
    (l.sample && !input.checkNote) ||
    !l.slides[input.page] ||
    input.question.length > 520
  )
    return;
  const question = input.question,
    checking = input.checkNote || noteRequest.test(question);
  if (!checking && !l.cues.length) return;
  const q = ask(input);
  if (q.hint || (!checking && (q.counter || q.example || q.step || (q.wanted && !changing.test(question)))))
    return;
  const note = checking ? selectedNote(input) : undefined;
  if (checking && !note) {
    if (input.note) return;
    return {
      mode: '资料不足',
      answer: '没能确定你指的是哪条记录。请打开要查的笔记，点「核对笔记」。',
      refs: [],
    };
  }
  const follow = !!input.context && pointing.test(question);
  const goals = parts(input);
  if (!goals.length || goals.length > 3) return;
  if (!note && goals.length < 2 && !follow && !combine.test(question) && !changing.test(question)) return;
  const page = note ? pageOf(l, note) : input.page;
  const { rows, all, topic, usable } = await rank({ ...input, page }, goals, note, similarity);
  if (!rows.length) return;
  const limit =
    !note &&
    compareLimit(
      question,
      usable.filter((p) => p.ref.page === page),
    );
  const pages = [...new Set(rows.map((r) => r.p.ref.page))]
    .map((page) => {
      const group = rows.filter((r) => r.p.ref.page === page);
      const content = group.map((r) => r.p.body).join('。');
      const score =
        match(topic, content) +
        group[0].score +
        (page === input.page ? 0.085 : 0) +
        (group.some((r) => r.prior) ? 0.1 : 0);
      return { group, score, page, content };
    })
    .sort((a, b) => b.score - a.score);
  const frame = note || limit ? pages.find((r) => r.page === page) : pages[0];
  if (!frame) return;
  const { group, content } = frame;
  if (!note && !group.some((r) => rule(r.p))) return;
  const hits = topic.compare(cleanText(content));
  const linkedAction =
    repair.test(question) &&
    [rule, spoken].every((kind) => group.some((r) => kind(r.p) && r.words && repair.test(r.p.body)));
  if (
    !limit &&
    !linkedAction &&
    !group.some((r) => r.prior || (!note && r.words && r.sim >= 0.69)) &&
    (hits.hits < (note ? 1 : 2) || hits.weak < 0.12)
  )
    return;
  // A date, quantity, material, etc. is unknown unless a compatible
  // value exists. Do not report a gap if it appears on another page.
  const gaps: string[] = [];
  const active: Part[] = [];
  for (const g of goals) {
    const need = g.need;
    const present = (n: Need) => group.some((r) => !illustration.test(r.p.body) && n.supports(r.p.body));
    if (!need || present(need)) {
      active.push(g);
      continue;
    }
    if (!note && usable.some((p) => !illustration.test(p.body) && need.supports(p.body))) return;
    const found = need.parts?.filter(present);
    const missing = need.parts?.find((n) => !present(n));
    if (found?.length === 1 && missing) {
      active.push({ ...g, need: found[0] });
      gaps.push(missing.label);
    } else gaps.push(need.label);
  }
  if (!note && !active.length) return;
  const selection = limit ? limitSteps(group, limit) : choose(group, active, question, note, follow);
  if (!selection) return;
  const { selected } = selection;
  const used = [...selected].map((r) => r.p);
  if (!note && !limit && !selection.change)
    complement(
      used,
      usable,
      active,
      frame.page,
      group.filter((r) => r.prior).map((r) => r.p),
    );
  const pending = goals.find((g) => g.need?.distance && gaps.includes(g.need.label))?.need;
  if (!note && !limit && !selection.change && pending?.distance) {
    const starts = used.filter(
      (p) => rule(p) && p.next && used.includes(p.next) && /^再从/.test(p.next.body),
    );
    if (starts.length === 1) {
      const steps = offsets(
        starts[0].body,
        starts[0].next!.body,
        usable.filter((p) => rule(p) && !illustration.test(p.body)),
      );
      if (steps && !used.includes(steps.p)) used.push(steps.p);
      if (steps?.answer && measured('1' + pending.distance.unit) === '1' + steps.unit) {
        const origin = pending.distance.origin;
        const from =
          origin === steps.origin
            ? '从「' + origin + '」起，'
            : '如果你说的「' + origin + '」就是「' + steps.origin + '」，';
        selection.summary = from + steps.answer;
        gaps.splice(gaps.indexOf(pending.label), 1);
      }
    }
  }
  if (selection.change) {
    const { w, v, keep } = selection.change;
    const step = substitute(
      question,
      w.p,
      v.p,
      keep?.p,
      usable.filter((p) => p.ref.page === page),
    );
    if (step) {
      if (!used.includes(step.p)) used.push(step.p);
      selection.summary = step.answer;
    } else if (active.some((g) => g.need)) selection.partial = '这里只核对了改动，尚未按新数值算出结果。';
  }
  const written = used.filter(rule).sort(order),
    speech = used.filter(spoken).sort(order);
  if (!written.length && (!note || !speech.length)) return;
  if (
    !note &&
    !speech.length &&
    written.length < 2 &&
    !(gaps.length && active.some((g) => g.need || g.topic.compare(cleanText(written[0].body)).hits >= 2))
  )
    return;
  if (!note && !speech.length && !gaps.length && !group.some((r) => spoken(r.p))) return;
  if (!note && !selection.change && changing.test(question) && !combine.test(question)) return;
  if (!note && !selection.change && conflict(used, all, input)) return;
  if (!note && active.some((g) => g.need && !used.some((p) => g.need!.supports(p.body)))) return;
  // Short paired answers keep two independent click targets, even on
  // one slide. The order of these addresses also disambiguates a follow-up.
  const sections =
    !note && !speech.length && written.length === 2
      ? written.map((p) => p.ref)
      : citations(written).flatMap((ref) =>
          ref.quote.split(/\n\s*\n/).map((quote) => ({ ...ref, quote: quote.trim() })),
        );
  const refs = sections.concat(citations(speech));
  if (note) {
    const quote = note.text.trim();
    if (quote.length > 900) return;
    refs.unshift(citation({ lesson: l, note, text: note.text, title: '' }, quote));
  }
  if (refs.length > 6) return;
  const lines: string[] = [];
  const guide = readingGuide(
    q,
    note?.text,
    refs.filter((s) => !s.note),
    selection.change?.v.p.ref,
    selection.change?.keep?.p.ref,
  );
  if (guide.lead) lines.push(guide.lead);
  if (selection.summary) lines.push(selection.summary);
  for (const ref of refs) lines.push('**' + place(ref) + '**\n' + ref.quote);
  if (selection.partial) lines.push(selection.partial);
  if (gaps.length) lines.push('**尚缺依据**\n在可核对的材料里，没有找到' + gaps.join('、') + '。');
  if (speech.some((p) => p.warnings.length)) lines.push('转写与页码的对应较弱，请按时间核对。');
  if (q.depth === '详细' && guide.test && !gaps.length) lines.push('**自测**\n' + guide.test);
  return {
    mode: note ? '笔记核对' : gaps.length ? '资料不足' : '课堂对读',
    refs,
    answer: lines.join('\n\n'),
  };
}
