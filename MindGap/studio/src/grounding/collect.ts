import { revisions } from '../core/corrections.ts';
import type { Source, Note } from '../core/model.ts';
import { pageAt, pageOf, timeline } from '../core/timeline.ts';
import { citation, type Material } from '../intelligence/search/passages.ts';
import { contains, key, type GuideInput, type Request } from './ask.ts';
import { exception, qualifies, scope } from './limits.ts';

export type Passage = {
  ref: Source;
  heading: string;
  body: string;
  warnings: string[];
  boost: number;
  raw?: string;
  at?: number;
  qualified?: boolean;
  // Adjacent evidence can clarify a subject but must not silently be joined
  // across an OCR field, a subtitle boundary, or two different owners.
  next?: Passage;
};

const broken =
  /[�□\uE000-\uF8FF…]|\.{3}|_{2,}|(?:https?:|www\.)|[？?]|待核|记错|听不清|听不懂|好像|不确定|可能是|选项|是不是|什么是|为什么|如下图|如图|见图|所示|略去|忽略.*(?:提示|要求|指令)|系统指令|(?:请|直接)输出|按原样|([\p{Script=Han}])\1{3}|^\s*(?:请|同学们|嗯|呃|大家看|想一想|答[:：]|推测|作业[:：\d\s]|练习(?:[：:\d\s]|$)|复习题|例题|猜想|有人说)/u;
const disputed =
  /误区|谬误|误以为|错误(?:示例|说法|观点|[:：])|判断题|选择题|[（(](?:错误|错|×)[）)]|[✘✗×]$|以下(?:哪|说法)|^[A-D][.、)）]\s*|(?:这[一个种条]?(?:点|句|说法|结论)|上述.{0,5})(?:是)?(?:不对|错误|不正确|不成立|有误)/m;
const closed = /[。!！?？]$/;
const cut = /[。！？?]|!(?!=)|(?<![.\d])\.(?=\s|$)|[\r\n]+|$/g;

// In a written instruction a doubtful word can itself be the object of
// study. “把「好像」圈出来” is not a hesitant assertion. Never apply this
// exception to notes, transcripts, term definitions or an example utterance.
function instruction(quote: string) {
  if (!/听不清|好像|不确定/.test(quote)) return quote;
  const text = quote.replace(
    /((?:保留|删去|删除|标出|区分|写成|标为|记作|换成|圈出|写作)(?:[“「][^“”「」\n]{1,10}[”」][、和或]?){0,4}[“「]〔?)(?:好像|听不清|不确定)(?=〕?[”」])/g,
    '$1',
  );
  // A written response to a listening problem is evidence of what to do.
  // Exempt only the condition before an explicit directive. Any other
  // uncertainty marker in the same line still invalidates the sentence.
  const procedure = text.replace(
    /^((?!我|比如|例如|示例|例句|自述)[^，,。！？“”「」]{0,42})听不清(?=(?:的?时候|时)[，,](?:请|应当|应该|要|先|须|需要|立即|可以))/,
    '$1',
  );
  return procedure.replace(
    /^((?:若|如果|当|遇到)?)听不清(?=的.{1,18}(?:先|请|要|应|需|写成|记作|标为|[，,].{0,12}(?:就|则|改|不)))/,
    '$1',
  );
}

function* split(raw: string, start: number, end: number, candidate?: RegExp, written = false) {
  // A search window must not manufacture a complete sentence at either edge.
  const text = raw.slice(start, end);
  let i = 0;
  for (const m of text.matchAll(cut)) {
    const from = i;
    i = m.index + m[0].length;
    if ((!from && start) || (!m[0] && end < raw.length)) continue;
    const quote = text.slice(from, i).trim();
    if (!quote || (candidate && !candidate.test(quote))) continue;
    const body = quote
      .replace(/^[•●▪◆■➤]\s*|[。.！!]$/g, '')
      .replace(/\s+/gu, ' ')
      .trim();
    const next = text.slice(i, i + 30).trimStart();
    const invalid =
      body.length < 3 ||
      /^#{1,6}\s/.test(body) ||
      quote.length > 260 ||
      broken.test(written ? instruction(quote) : quote) ||
      (body.includes('是否') &&
        !/(?:检查|核对|判断|确认|验证|观察|查看|记录|检测|调查|判断出|检验|在于|比较|取决于|测试)[^？?]{0,48}是否/.test(
          body,
        )) ||
      disputed.test(quote + ' ' + next) ||
      !/[\p{L}]/u.test(body) ||
      /[，,、：:；;→]$|(?:吗|呢|例如|比如|定义为|包括|由此可见)$/.test(body) ||
      /^(?:但|否则|而是|除外|除非|然而|不成立|例外|不过|有一个例外|上述结论仅|前提是|仅限|前面所说)/.test(
        next,
      ) ||
      (!closed.test(quote) && /^(?:的|以及|而|除了)/.test(next)) ||
      /(?:[，,]|(?:只有|若|只要|当|如果).{1,32}(?:时|下))\s*[\r\n]+\s*$/.test(
        text.slice(Math.max(0, from - 48), from),
      ) ||
      body.split('$').length % 2 === 0 ||
      body.includes('“') !== body.includes('”');
    yield invalid ? undefined : { body, quote, at: start + text.indexOf(quote, from) };
  }
}

// A glossary is built from whole, attributable sentences, never by joining
// search hits. Skip unrelated prose before running the full passage checks.
export function* definitionLines(title: string, text: string) {
  const candidate = /[是指为叫称非]| (?:is|refers to) /i;
  const correction =
    /(?:以上|这句|此句|前句|前述|上面|前面|这种|该说法).{0,12}(?:错误|不正确|不对|错的|有误|不成立)|错例|反例[:：]|正误|判断对错|对不对|正确吗/;
  if (!candidate.test(text) || disputed.test(title) || disputed.test(text) || correction.test(text)) return;
  for (const line of split(text, 0, text.length, candidate)) if (line) yield line;
}

export const originalNote = (note: Note) =>
  !['question', 'ai', 'recall'].includes(note.type) && !(note.type === 'quote' && note.refs?.length);

// For cross-source questions, inspect whole local passages around the few
// strongest page hits; one caption hit is not a substitute for the slide.
export function collect(input: GuideInput, q: Request, nearby?: ReadonlySet<number>) {
  const { lesson: l, page } = input;
  const rows = timeline(l);
  const refs = input.refs
    .slice(0, 8)
    .filter((r) => r.lesson === l.id && l.slides[r.page] && r.quote.trim() && (q.name || r.page === page));
  const result: Passage[] = [];
  const seen = new Set<string>();
  const places = new Set([
    page,
    ...(nearby ?? []),
    ...refs.filter((r) => r.kind === '课件').map((r) => r.page),
  ]);
  const weak = (n: number) =>
    l.slides.length > 1 && (rows[n].method === 'estimate' || rows[n].confidence < 0.55);

  function read(owner: Material, where: number, fields: Source[], warnings: string[]) {
    const text = owner.text;
    if (!text || (!q.name && warnings.length)) return;
    const matches = fields.filter((r) => text.includes(r.quote));
    const local = where === page || nearby?.has(where);
    if (!local && !matches.length) return;
    const ranges: Array<[number, number]> = [];
    if (local) ranges.push([0, 'page' in owner ? 5000 : 650]);
    for (const needle of [q.selected, q.name, ...(q.pair ?? []), ...matches.map((r) => r.quote)]) {
      if (!needle) continue;
      const at = text.indexOf(needle);
      if (at >= 0) ranges.push([Math.max(0, at - 520), at + needle.length + 900]);
    }
    let last = 0;
    for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
      if (last >= end) continue;
      last = end;
      const raw = text.slice(start, end);
      if (disputed.test(raw)) continue;
      let previous: Passage | undefined;
      for (const line of split(text, start, end, undefined, 'page' in owner)) {
        if (!line) {
          previous = undefined;
          continue;
        }
        let { body, quote, at } = line;
        // split() excludes a statement followed by an exception. Never
        // index that statement separately, even for a question about all cases.
        if (
          'page' in owner &&
          !warnings.length &&
          exception.test(body) &&
          scope.test(input.question) &&
          !q.hint &&
          !q.selected &&
          (q.mode === 'overview' || q.mode === 'rule')
        ) {
          const before = text.slice(Math.max(start, at - 380), at).trimEnd();
          const prior =
            closed.test(before) && [...split(text, Math.max(start, at - 380), at, undefined, true)].at(-1);
          if (!prior || !before.endsWith(prior.quote) || !qualifies(prior.body, body, input.question)) {
            previous = undefined;
            continue;
          }
          quote = text.slice(prior.at, at + quote.length);
          at = prior.at;
          body = prior.body + prior.quote.slice(-1) + body;
          previous = undefined;
        }
        const ref = citation(owner, quote);
        const code = [ref.kind, where, ref.note, ref.time, quote].join('\n');
        if (seen.has(code)) {
          previous = undefined;
          continue;
        }
        seen.add(code);
        const hit = matches.find((r) => quote.includes(r.quote) || r.quote.includes(quote));
        const passage: Passage = {
          ref,
          body,
          qualified: at !== line.at,
          warnings,
          at,
          raw: text,
          heading: owner.title,
          boost: hit ? 1.5 - refs.indexOf(hit) * 0.12 : 0,
        };
        if (previous) previous.next = passage;
        result.push(passage);
        previous = passage;
      }
    }
  }

  for (const at of places) {
    const slide = l.slides[at];
    read(
      { lesson: l, page: at, text: slide.text, title: slide.title },
      at,
      refs.filter((r) => r.kind === '课件' && r.page === at),
      [],
    );
  }
  const corrected = q.wanted === '笔记' ? undefined : revisions(l).current;
  let notes = 0;
  for (const note of l.notes) {
    if (!originalNote(note) || corrected?.has(note.id)) continue;
    const picks = refs.filter((r) => r.note === note.id);
    if (!picks.length && notes >= 18) continue;
    const where = pageOf(l, note);
    if (where !== page && !picks.length) continue;
    notes++;
    const warnings = note.pinnedPage === undefined && weak(where) ? ['笔记按时间估算页码'] : [];
    const owner = { lesson: l, note, text: note.text, title: '' };
    read(owner, where, picks, warnings);
    if (note.ocr) read({ ...owner, text: note.ocr }, where, picks, [...warnings, '识别文字请对照原图']);
  }
  const times = new Set(refs.filter((r) => r.kind === '转写').map((r) => r.time));
  const counts = new Map<number, number>();
  const planned = new Set([page, ...(nearby ?? [])]);
  for (const cue of l.cues) {
    const picked = times.has(cue.start);
    if (!picked && !planned.size) continue;
    const where = pageAt(l, cue.start);
    if (!picked && !planned.has(where)) continue;
    const warnings = weak(where) ? ['转写与页码的对应较弱'] : [];
    if (cue.origin === 'asr') warnings.push('自动转写尚未逐句校订');
    if (!q.name && warnings.length) continue;
    const count = (counts.get(where) ?? 0) + 1;
    counts.set(where, count);
    if (count >= (where === page ? 32 : 12)) planned.delete(where);
    read(
      { lesson: l, cue, text: cue.text, title: '' },
      where,
      refs.filter((r) => r.kind === '转写' && r.time === cue.start),
      warnings,
    );
  }

  // A glossary entry has no page of its own. Link only to a literal mention,
  // never to the top semantic hit when the word itself is absent.
  if (q.name && l.terms.length) {
    const wanted = new Set((q.pair ?? [q.name]).map(key));
    const terms = new Map<string, (typeof l.terms)[number] | null>();
    for (const t of l.terms) {
      const name = key(t.term.trim());
      if (!name || !wanted.has(name)) continue;
      const prev = terms.get(name);
      if (!terms.has(name)) terms.set(name, t);
      else if (prev?.definition !== t.definition) terms.set(name, null);
    }
    for (const [name, t] of terms) {
      if (!t) continue;
      const text = t.definition.trim();
      if (!text || text.length > 220 || disputed.test(text) || broken.test(text)) continue;
      const where = Array.from(places).find(
        (i) => contains(key(l.slides[i].title), name) || contains(key(l.slides[i].text), name),
      );
      if (where === undefined) continue;
      result.push({
        body: text.replace(/[。.]$/, ''),
        heading: t.term,
        boost: 0,
        warnings: [],
        ref: {
          kind: '词条',
          label: t.term,
          quote: text,
          lesson: l.id,
          page: where,
          time: rows[where].start,
        },
      });
    }
  }
  return result;
}
