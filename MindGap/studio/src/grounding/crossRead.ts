import type { Note, Source } from '../core/model.ts';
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
import { variants } from './versions.ts';

type Reading = Guide & { mode: '课堂对读' | '笔记核对' | '资料不足' | '出处对照' };
export const noteRequest =
  /(?:记下来的?|记的|记成|记错|写的|抄的|听成|我的?笔记|这条笔记|这份记录|笔记上).{0,48}(?:对吗|对了[吗么]|反了|听错|记错|漏记|记反|相符|一样吗|[对错]不[对错]|哪[里儿]不对|出错|要改|正确|有误|错了|准确|对不|需要改|靠谱吗|对了|对吧|核对|改正|漏了|错在)|(?:帮我|请|对照)?.{0,5}(?:检查|核对|校对|纠正|订正).{0,10}(?:笔记|记录|我记的)/;
const changing =
  /改(?:[为成作到在用放]|贴|选|换|口|过|动|了|的)|换(?:成|了|到|在|过|位置)|更正|改正|调整|原定|最[后终].{0,8}(?:版|决定|确定|采用)|原先.+现在|原来.+现在|到底.{0,12}为准/;
const revision =
  /(?<!不|没|未经|没有)(?:改(?:为|成|用|作|到|在|放|贴|选|去|拿|写成|交|看|从|回|按|由|走|做)|换成|换到|移到|调到|提前到|推迟到|更正|作废|不再|取消原|实际(?:应|是|要)|以.{1,20}为准|应为)/;
const tentative = /原先|原定|初步|暂(?:定|时|用|按)|之前|原来|草案|原版|拟[在定用]|预计|方案[一甲]/;
const why = /为什么|为啥|为何|原因|理由|干嘛|怎么会|有什么用|什么考虑|有啥用|出于什么/;
const cause =
  /因为|所以|否则|为(?:了|的是|避免|方便|区分|了避免|防止|保证|减少)|以免|只有这样|有利于|不然|难以|无法|影响|容易|会导致|才能|有限|装不下|拿不下|容不下|不够|看不|听不|来不及|不便|不利|会让|目的(?:是|在)|避免|便于|防止|造成|从而|以便|这样就|(?:太|过于|比较|非常|特别|很)[长短大小宽窄快慢高低]/;
const proposal =
  /(?:能不能|能否|可以|可不可以|是说|可否|是不是|就[够行]|必须|不[能用要该可]|要不要|是否|需不需要|够吗)/;
const constraint =
  /只(?:能|用|需|有|要|[保留下写填选放交带算])|不要|禁止|不能|不应|不可|别|不[用必再许]|没[有做去走用]|仅限|不得|必须|拒绝|不变|不固定|不[会动]|至少|仍然|保持|否则/;
const contrast = /不要|禁止|不能|不应|不可|别|不[用必许]|不得|拒绝/;
const remedy =
  /^(?:改为|反而|换成|应(?:当|该)|请|要|需要|先|再|继续|保持|等到|建议|正确)|[，,](?:要|先|再|继续|安静|保持|等到|接着)|再.{1,8}(?:前|后|结束)/;
const combine = /分别|各[要自是含需有填写放用带]|两(?:种|个|份|张|边|组|项).{0,8}(?:弄反|区分|一样)|分别是/;
const pointing =
  /前者|后者|第[一二三四五六七八九1-9](?:个|种|项|条|处|块|份|张|组)|这(?:个|种|样|么)|那(?:个|种|样|么|一)|刚才|上个|前面/;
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
function parts(input: GuideInput) {
  const chunks = questions(input.question) ?? input.question.split(/(?<=[?？])/);
  return chunks
    .map((x) => x.trim())
    .filter((x) => x && !/^(?:我怕|我担心|我有点|不太明白|谢谢|麻烦了|我总是|我老是)/.test(x))
    .map((text): Part => {
      const q = ask({ ...input, question: text });
      const need = namedRequirement(text) ?? requirement(text, q);
      return { text, topic: queryOf(text), need };
    });
}

function match(topic: Part['topic'], body: string) {
  const hit = topic.compare(key(body));
  return Math.min(hit.hits, 4) * 0.081 + hit.weak * 0.09 + hit.lexical * 0.18;
}

// The note is the claim being checked. It must never compete with the
// lecturer's statement for the position of best answer.
function selectedNote(input: GuideInput): Note | undefined {
  const { lesson: l, page, question } = input;
  const candidates = l.notes.filter(
    (n) => n.type === 'note' && !n.sample && originalNote(n) && !!n.text.trim() && pageOf(l, n) === page,
  );
  if (input.note) return candidates.find((n) => n.id === input.note);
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
const cleanText = (s: string) => s.normalize('NFKC').toLowerCase();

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
    (part.need?.supports(body) ? 0.15 : 0)
  );
}

async function rank(input: GuideInput, goals: Part[], note: Note | undefined, similar?: Similarity) {
  const l = input.lesson,
    q = ask(input);
  const prompt = note ? note.text.slice(0, 200) : input.question;
  const topic = queryOf(prompt);
  const follow = !!input.context && pointing.test(input.question);
  const previous = follow ? (input.previousRefs ?? []) : [];
  const nearby = new Set<number>();
  for (const r of [...previous, ...input.refs]) {
    if (nearby.size >= 2) break;
    if (r.page !== input.page && r.lesson === l.id && l.slides[r.page] && !r.note && r.quote)
      nearby.add(r.page);
  }
  const frames = timeline(l);
  const all = collect(input, q, nearby);
  const ranked = all
    .filter(
      (p) =>
        (rule(p) || spoken(p)) &&
        p.body.length >= 4 &&
        (!p.warnings.length ||
          (spoken(p) &&
            p.warnings.length === 1 &&
            frames[p.ref.page].method === 'text' &&
            !p.warnings[0].includes('自动'))),
    )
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
  return { rows: rows.sort(byScore), all, topic };
}

// A corrected value or place needs both the earlier statement and the
// spoken change. Require an actual bridge, not simply a shared page.
function amendment(slides: Row[], voice: Row[]) {
  const pairs = voice
    .filter((r) => revision.test(r.p.body))
    .flatMap((v) => {
      const changes = queryOf(v.p.body);
      return slides
        .map((w) => {
          const shared = changes.compare(cleanText(w.p.body)).hits;
          const original = tentative.test(w.p.body);
          if (!w.words && !v.words && !w.prior && !v.prior) return;
          if (!shared && !(original && v.words && w.words)) return;
          if (!original && shared < 2 && (!w.words || !v.words)) return;
          return { v, w, score: shared * 0.12 + w.score + v.score + (original ? 0.24 : 0) };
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

function choose(rows: Row[], goals: Part[], question: string, note: Note | undefined, follow: boolean) {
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
    return { selected, revision: true };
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
      return { selected, revision: false };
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
    return { selected, revision: false };
  }

  // Cover each different question before using the remaining space for
  // context. A bare mention of the object never satisfies a measured field.
  for (const g of goals) {
    const fit = (r: Row) => !g.need || g.need.supports(r.p.body);
    const relevant = (r: Row) =>
      g.topic.compare(cleanText(r.p.body)).hits > 0 || (mentioned(r) && answers(g, r.p) > 0.08);
    const value = (r: Row) => match(g.topic, r.p.body) + r.score * 0.27 + answers(g, r.p);
    const byFit = (a: Row, b: Row) => value(b) - value(a);
    const prose = slides.filter((r) => fit(r) && relevant(r)).sort(byFit);
    const spoken = voice.filter((r) => fit(r) && relevant(r)).sort(byFit);
    const decision = proposal.test(g.text) || submit.test(g.text);
    const ruling =
      decision &&
      spoken.find((r) => (submit.test(g.text) ? deliverable.test(r.p.body) : constraint.test(r.p.body)));
    if (!named || g.need) {
      const top = prose[0];
      if (top && (!ruling || answers(g, top.p) || g.need || !causal)) use(top);
      if (
        (combine.test(g.text) || submit.test(g.text)) &&
        prose[1] &&
        (answers(g, prose[1].p) > 0 || value(prose[1]) > 0.18)
      )
        use(prose[1]);
    }
    if (ruling) use(ruling);
    else if (
      spoken.length &&
      (!prose.length ||
        (!g.need &&
          (submit.test(g.text) ||
            named ||
            value(spoken[0]) > value(prose[0]) + 0.07 ||
            (constraint.test(spoken[0].p.body) && !combine.test(question)))))
    )
      use(spoken[0]);
  }
  const said = [...selected].find((r) => spoken(r.p));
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
  return { selected, revision: false };
}

function conflict(used: Passage[], all: Passage[], input: GuideInput) {
  const rows = readings(all);
  for (const p of used) {
    const same = variants(p, all, rows, ask(input));
    if (same) return same;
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
  const { rows, all, topic } = await rank(input, goals, note, similarity);
  if (!rows.length) return;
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
  const frame = note ? pages.find((r) => r.page === input.page) : pages[0];
  if (!frame) return;
  const { group, content } = frame;
  if (!note && !group.some((r) => rule(r.p))) return;
  const hits = topic.compare(cleanText(content));
  if (
    !group.some((r) => r.prior || (!note && r.words && r.sim >= 0.69)) &&
    (hits.hits < (note ? 1 : 2) || hits.weak < 0.12)
  )
    return;
  // A date, quantity, material, etc. is unknown unless a compatible
  // value exists. Do not report a gap if it appears on another page.
  const gaps: string[] = [];
  const active: Part[] = [];
  for (const g of goals) {
    if (g.need && !group.some((r) => g.need!.supports(r.p.body))) {
      if (all.some((p) => g.need!.supports(p.body))) return;
      gaps.push(g.need.label);
    } else active.push(g);
  }
  if (!active.length) return;
  const selection = choose(group, active, question, note, follow);
  if (!selection) return;
  const { selected } = selection;
  const used = [...selected].map((r) => r.p);
  const written = used.filter(rule).sort(order),
    speech = used.filter(spoken).sort(order);
  if (!written.length && (!note || !speech.length)) return;
  if (!note && !speech.length && written.length < 2 && !(gaps.length && active.some((g) => g.need))) return;
  if (!note && !speech.length && !gaps.length && !group.some((r) => spoken(r.p))) return;
  if (!note && !selection.revision && changing.test(question) && !combine.test(question)) return;
  if (!note && !selection.revision && conflict(used, all, input)) return;
  if (!note && active.some((g) => g.need && !used.some((p) => g.need!.supports(p.body)))) return;
  // Short paired answers keep two independent click targets, even on
  // one slide. The order of these addresses also disambiguates a follow-up.
  const sections =
    !note && !speech.length && written.length === 2 ? written.map((p) => p.ref) : citations(written);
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
    selection.revision,
  );
  if (guide.lead) lines.push(guide.lead);
  for (const ref of refs) lines.push('**' + place(ref) + '**\n' + ref.quote);
  if (gaps.length) lines.push('**尚缺依据**\n在可核对的材料里，没有找到' + gaps.join('、') + '。');
  if (speech.some((p) => p.warnings.length)) lines.push('转写与页码的对应较弱，请按时间核对。');
  if (q.depth === '详细' && guide.test && !gaps.length) lines.push('**自测**\n' + guide.test);
  return {
    mode: gaps.length ? '资料不足' : note ? '笔记核对' : '课堂对读',
    refs,
    answer: lines.join('\n\n'),
  };
}
