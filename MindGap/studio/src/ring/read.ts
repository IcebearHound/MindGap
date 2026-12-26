import type { Cue, Lesson, Source } from '../core/model.ts';
import { segmentAt } from '../core/timeline.ts';
import { citation } from '../intelligence/search/passages.ts';
import { advance, occupied, type Action, type Board, type Ring, type Step } from './queue.ts';

type Sheet = { page: number; quote: string; body: string; text: string };
type Evidence = { state: Ring; refs: Source[] };
export type Example = Evidence &
  ({ kind: 'board'; initial: Board; steps: Step[] } | { kind: 'judge'; original: Ring; corrected: boolean });

const compact = (s: string) => s.normalize('NFKC').replace(/[\s$*\x60]/g, '');
const number = /[0-9零〇一二两三四五六七八九十]{1,4}/.source;
function value(s: string) {
  if (/^\d{1,2}$/.test(s)) return +s;
  const digits = '零一二三四五六七八九';
  const n = s.replace(/两/g, '二').replace(/〇/g, '零');
  if (n.length === 1 && digits.includes(n)) return digits.indexOf(n);
  const tens = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(n);
  return tens ? digits.indexOf(tens[1] || '一') * 10 + digits.indexOf(tens[2] || '零') : NaN;
}

const doubtful =
  /听不清|不确定|也许|可能是|推测|待核|猜测|好像|误区|错误示范|反例|不成立|有误|错误|不正确|不是|不对|[�□…]|\.{3}/;
const judgement = /判断题|判空题|判满题|判断(?:是否|队空|队满|队列状态)/;
const beginning = /初始|起初|最初|一开始|刚开始|开始时|操作前|演示前/;
const demoStep = new RegExp('第(' + number + ')步');
const countSteps = new RegExp('(' + number + ')步(?:之后|后|走|做|执行|结束|完成|操作)');
const done = new RegExp('(?:做完|走完|执行了?|演示了?|完成|做了|了前)(' + number + ')步');
const change = /更正|改成|改为|改到|改回|修正|纠正|改过|改的|改了|口误|笔误/;
const location = /黑板|板书/;
const position =
  /front|rear|指针|队头|队首|队尾|下标|几[个人位]|多少|顺序|次序|排序|谁|哪[一几]?[格个人位]|编号|长度|空满|状态|队满|队空|位置/i;

// A deictic question is about the displayed exercise, not a similarly
// named one on another slide or in the parent branch.
const here = /这(?:一|个)?(?:道|个|小)?题|本题|本页|这(?:一)?页|这张(?:幻灯片|投影片)|(?:当前|本)页的?例题/;

function target(question: string, context: string, slide?: Lesson['slides'][number]) {
  const q = compact(question);
  if (
    q.length > 500 ||
    /假如|假设|如果|要是|换成|笔记|记的|作业|提交|代码|原话|原文|定义|反例|再(?:来|出队|入队)|(?:front|rear)(?:=|为|是|改成|改为)[\d零一二三四五六七八九十]/i.test(
      q,
    )
  )
    return;
  const local = here.test(q);
  const corrected = change.test(q) || /改正|改完|订正|修订|改口/.test(q);
  const test =
    judgement.test(q) ||
    /投影|判[满空]/.test(q) ||
    (local
      ? !!slide &&
        judgement.test(compact(slide.title + '。' + slide.text)) &&
        /队空|队满|空还是满|队列|指针|front|rear/i.test(q)
      : corrected && judgement.test(context));
  const start = beginning.test(q);
  const nth = demoStep.exec(q) ?? countSteps.exec(q) ?? done.exec(q);
  const run = !/演示前/.test(q) && (nth || /演示|操作后|操作完|执行后|走完|做完|这几步/.test(q));
  if (test) {
    if (
      start ||
      run ||
      location.test(q) ||
      !/队空|队满|空还是满|判[空满]|怎么判|算|状态|结果|结论|答案|指针|front|rear/i.test(q)
    )
      return;
    return { kind: 'judge' as const, needChange: corrected };
  }
  if (!position.test(q) || (start && run) || !/队|front|rear|叫号|下标|格|指针|排了|排着/i.test(q + context))
    return;
  if (run) {
    if ((q.match(new RegExp(demoStep, 'g'))?.length ?? 0) > 1 || /第.+步(?:前|之前)/.test(q)) return;
    return { kind: 'run' as const, through: nth ? value(nth[1]) : undefined };
  }
  if (start || location.test(q)) return { kind: 'initial' as const };
}

const reserve = /(?:预?留(?:出|下)?|空出|牺牲)(?:一|1)个?(?:空)?(?:位置|单元|格|位|空间)/;
const conflict =
  /(?:不|无需|不用|取消)(?:再|需要)?(?:预?留|空出|牺牲)|rear指向(?:队尾元素|最后|末尾)|front指向(?:队头|队首)(?:的)?前|(?:相等|重合|front={1,2}rear)(?:时|表示|代表|说明|即为|则|为|,){0,3}(?:队列已?满|队满)|(?:front|rear)(?:后退|减[一1]|(?:前进|加|\+)[^一1])|(?:出队[^,;。]{0,8},?rear|入队[^,;。]{0,8},?front)(?:前进|加)/i;
const range = new RegExp(
  '(?:下标|索引|编号)(?:是|为|从|:)?(' + number + ')(?:至|到|~|—|-|\\.\\.)(' + number + ')',
  'g',
);
const sizeRule = new RegExp(
  '(?:数组(?:长度|大小|长)|模数)(?:为|是|=|:)?(' +
    number +
    ')|(' +
    number +
    ')个?格(?:子|数组)|对(' +
    number +
    ')取[余模]|%(' +
    number +
    ')',
  'g',
);

function convention(sheets: Sheet[]) {
  const rules = sheets.filter(({ body }) => reserve.test(body));
  if (rules.length !== 1) return;
  const rule = rules[0];
  const s = rule.body;
  if (
    doubtful.test(rule.text) ||
    /[?]/.test(s) ||
    !/front(?:指向|指的?是)(?:队头|队首|第一个元素)/i.test(s) ||
    !/rear(?:指向|指的?是)(?:下[一1](?:次|个)?[^。;,]{0,14}(?:空格|空位|位置|写入|下标)|队尾(?:的)?下[一1]格)/i.test(
      s,
    ) ||
    !/(?:指针(?:相等|重合)|front(?:和|与|、)rear(?:相等|重合)|front={1,2}rear)(?:时|就|则|表示|代表|说明|即为|为|,){0,3}(?:队列为空|队列空|队空)/i.test(
      s,
    )
  )
    return;

  const ranges = Array.from(s.matchAll(range));
  if (ranges.length !== 1 || value(ranges[0][1]) !== 0) return;
  const size = value(ranges[0][2]) + 1;
  if (!(size >= 2 && size <= 99)) return;
  for (const { text } of sheets) {
    if (conflict.test(text)) return;
    for (const [, first, last] of text.matchAll(range)) {
      if (value(first) !== 0 || value(last) !== size - 1) return;
    }
    for (const [, ...ns] of text.matchAll(sizeRule)) {
      if (value(ns.find(Boolean)!) !== size) return;
    }
    for (const [, last, first] of text.matchAll(
      new RegExp('从(' + number + ')[^。;,]{0,12}?回到(' + number + ')', 'g'),
    )) {
      if (value(last) !== size - 1 || value(first) !== 0) return;
    }
    for (const [, max] of text.matchAll(
      new RegExp('(?:最多|至多)(?:同时)?(?:可|能)?(?:存放|放|存|排|容纳)?(' + number + ')', 'g'),
    )) {
      if (value(max) !== size - 1) return;
    }
  }
  return { rule, size };
}

const assignment = new RegExp('(front|rear)(?:=|为|是|:)(' + number + ')(?=$|[。;,、和])', 'gi');
function stem(sheets: Sheet[], size: number, judge: boolean) {
  const candidates = sheets.filter(({ text, body }) => {
    if (!/(?:front|rear)(?:=|为|是|:)[0-9零一二三四五六七八九十]/i.test(body)) return false;
    return judge ? judgement.test(text) : !judgement.test(text);
  });
  if (candidates.length !== 1) return;
  const sheet = candidates[0];
  if (
    doubtful.test(judge ? sheet.text.replace(/(?:两者|二者)?都不是/g, '') : sheet.text) ||
    /(?:如果|假设|若)[^。]{0,12}(?:front|rear)=[0-9]/i.test(sheet.body)
  )
    return;
  if (!judge && !beginning.test(sheet.text) && !location.test(sheet.text)) return;
  if (judge && beginning.test(sheet.text)) return;
  const matches = Array.from(sheet.body.matchAll(assignment));
  if (matches.length !== 2 || matches[0][1].toLowerCase() === matches[1][1].toLowerCase()) return;
  const at = (p: string) => value(matches.find((m) => m[1].toLowerCase() === p)![2]);
  const front = at('front'),
    rear = at('rear');
  if (!(front < size && rear < size)) return;
  return { sheet, original: { size, front, rear } };
}

const token = /[\p{Script=Han}A-Za-z0-9]{1,8}/u.source;
const member = new RegExp(
  '(?:^|[。;,、:])(?:其中)?(' +
    token +
    ')(?:位于|放在|占据|在|占)第?(' +
    number +
    ')(?:号)?(?:格子?|位)(?=$|[。;,、])',
  'gu',
);
function board(s: string, original: Ring): Board | undefined {
  const entries = Array.from(s.matchAll(member));
  const slots = occupied(original);
  if (!slots.length || entries.length !== slots.length || /[?]/.test(s)) return;
  const names = new Map(entries.map(([, name, index]) => [value(index), name]));
  if (slots.some((slot) => !names.has(slot))) return;
  return { ...original, items: slots.map((slot) => ({ slot, name: names.get(slot)! })) };
}

const incoming = new RegExp(
  '^(?:(?:把|将|让)?(?:刚到的|新来的)?(' +
    token +
    ')(?:入队|排到队尾|加入队尾)|入队[:(]?(' +
    token +
    ')\\)?)$',
  'u',
);
const outgoing = new RegExp(
  '^(?:(?:叫走|请走|移走|出队)(?:队头的?|队首的?)?(' + token + ')?|(' + token + ')出队)$',
  'u',
);
function action(s: string): Action | undefined {
  if (doubtful.test(s) || /[?]|不|没有|或者|假如|如果|若|再|然后|改成/.test(s)) return;
  const out = outgoing.exec(s);
  if (out) return { op: '出队', name: out[1] || out[2] || '' };
  const add = incoming.exec(s);
  if (add) {
    const name = add[1] || add[2];
    if (!/出队|入队|排到|队头|队尾|一次|[和或]/.test(name)) return { op: '入队', name };
  }
}

type Line = { cue: Cue; s: string };
const ordinal = new RegExp('^(?:演示|示范|操作)?第(' + number + ')步[,、:]?(.+)$');
function stepsFor(lines: Line[], initial: Board, through?: number) {
  const steps: Step[] = [];
  const cues: Cue[] = [];
  let current = initial;
  for (const { s, cue } of lines) {
    if (!demoStep.test(s)) {
      if (/入队|出队|叫走|排到队尾|改为|改成/.test(s)) return;
      continue;
    }
    const m = ordinal.exec(s);
    if (!m || value(m[1]) !== steps.length + 1 || cue.origin === 'asr' || steps.length >= 12) return;
    const move = action(m[2]);
    const step = move && advance(current, move);
    if (!step) return;
    current = step.after;
    steps.push(step);
    cues.push(cue);
  }
  const count = through ?? steps.length;
  if (!(count > 0 && count <= steps.length)) return;
  return { steps: steps.slice(0, count), cues: cues.slice(0, count) };
}

const correction = new RegExp(
  '^(front|rear)(还是|仍是|仍为|不变|改成|改为|改回|改到|更正为|修正为)(' + number + ')$',
  'i',
);
const pointerChange =
  /(?:front|rear|队头|队尾|指针).{0,8}(?:改|更正|修正)|(?:改|更正|修正)(?!后|过).{0,8}(?:front|rear|队头|队尾|指针)/i;
function amended(lines: Line[], original: Ring) {
  const state = { ...original };
  const cues: Cue[] = [];
  let pending: Cue | undefined;
  for (const { cue, s } of lines) {
    if (!pointerChange.test(s)) {
      if (/笔误|口误|改错|写错|有误/.test(s)) pending = cue;
      else if (
        /改成|改为|更正为|改到|修正为|改回|不改|撤回|以原.{0,6}为准|(?:front|rear|队头|队尾)(?:=|等于|是|为)[\d零一二三四五六七八九十]/i.test(
          s,
        )
      )
        return;
      continue;
    }
    if (cue.origin === 'asr' || pending?.origin === 'asr' || doubtful.test(s)) return;
    const body = s
      .replace(/队头(?:指针)?front/gi, 'front')
      .replace(/队尾(?:指针)?rear/gi, 'rear')
      .replace(/队头(?:指针)?/g, 'front')
      .replace(/队尾(?:指针)?/g, 'rear')
      .replace(/^(?:最终|最后|这题|判断题|再|请|把|将|更正[:,]){1,2}/, '');
    let changed = false;
    const mentioned = new Set<string>();
    for (const clause of body.split(/[,;、]/)) {
      const m = correction.exec(clause);
      if (!m) return;
      const p = m[1].toLowerCase() as 'front' | 'rear';
      const n = value(m[3]);
      if (!(n < state.size) || mentioned.has(p)) return;
      mentioned.add(p);
      if (change.test(m[2])) {
        state[p] = n;
        changed = true;
      } else if (state[p] !== n) return;
    }
    if (!changed) return;
    if (pending) cues.push(pending);
    cues.push(cue);
    pending = undefined;
  }
  if (!pending && cues.length <= 20) return { state, cues };
}

// 不把两次翻到同一页时的两段话串成一场演示。弱对齐必须另有板书队头的姓名印证。
function sameVisit(lesson: Lesson, cues: Cue[], named = false) {
  if (!cues.length) return true;
  const first = segmentAt(lesson, cues[0].start);
  if (!named && (first.method === 'estimate' || first.confidence < 0.55)) return false;
  return segmentAt(lesson, cues.at(-1)!.start).index === first.index;
}

export function readExample(
  lesson: Lesson,
  question: string,
  context = '',
  page?: number,
): Example | undefined {
  const slide = page === undefined ? undefined : lesson.slides[page];
  if (slide && slide.text.length > 12000) return;
  const task = target(question, context, slide);
  if (
    !task ||
    lesson.slides.length > 80 ||
    lesson.cues.length > 3000 ||
    lesson.slides.some((s) => s.text.length > 12000)
  )
    return;
  const sheets = lesson.slides.map(({ title, text }, page) => {
    const quote = text.replace(/^\s*#{1,6}\s+[^\n]+\n+/, '').trim();
    const body = compact(quote);
    return { page, quote, body, text: compact(title) + '。' + body };
  });
  const rules = convention(sheets);
  if (!rules) return;
  const found = stem(sheets, rules.size, task.kind === 'judge');
  if (!found || (here.test(compact(question)) && found.sheet.page !== page)) return;
  const { sheet, original } = found;
  const sources = [...new Set([sheet, rules.rule])];
  if (sources.some(({ quote, page }) => quote.length > 1200 || lesson.slides[page].title.includes(quote)))
    return;
  const refs = sources.map(({ page, quote }) => citation({ lesson, page, ...lesson.slides[page] }, quote));
  const lines: Line[] = [];
  for (const cue of lesson.cues) {
    const segment = segmentAt(lesson, cue.start);
    if (segment.page !== sheet.page) {
      if (task.kind === 'judge' && pointerChange.test(cue.text)) return;
      if (task.kind === 'run' && demoStep.test(cue.text) && /入队|出队|叫走|排到队尾/.test(cue.text)) return;
      continue;
    }
    if (
      cue.text.length > 600 ||
      cue.start < 0 ||
      cue.end > segment.end ||
      cue.start < (lines.at(-1)?.cue.end ?? 0)
    )
      return;
    lines.push({ cue, s: compact(cue.text).replace(/[。!.]$/, '') });
  }
  function withCues(cues: Cue[]) {
    return [
      ...refs.slice(0, 1),
      ...cues.map((cue) => citation({ lesson, cue, title: '', text: cue.text }, cue.text.trim())),
      ...refs.slice(1),
    ];
  }
  if (task.kind === 'judge') {
    const resolved = amended(lines, original);
    if (!resolved || (task.needChange && !resolved.cues.length) || !sameVisit(lesson, resolved.cues)) return;
    const { state, cues } = resolved;
    // 默认展开的两张证据卡同时放题面和最后一次有效更正。
    return { kind: 'judge', original, state, corrected: cues.length > 0, refs: withCues(cues.reverse()) };
  }
  if (lines.some(({ s }) => pointerChange.test(s) || /笔误|写错|口误/.test(s))) return;
  const initial = board(sheet.body, original);
  if (!initial) return;
  if (task.kind === 'initial') return { kind: 'board', initial, state: initial, steps: [], refs };
  const replay = stepsFor(lines, initial, task.through);
  if (!replay) return;
  const { steps, cues } = replay;
  const named = steps.some(
    (step, i) =>
      step.op === '出队' &&
      compact(cues[i].text).includes(step.name) &&
      initial.items.some(({ name }) => name === step.name),
  );
  if (!sameVisit(lesson, cues, named)) return;
  return { kind: 'board', initial, steps, state: steps.at(-1)!.after, refs: withCues(cues) };
}
