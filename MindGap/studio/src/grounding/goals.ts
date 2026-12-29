import { subject } from '../intelligence/voice.ts';
import { queryOf } from '../intelligence/search/rank.ts';
import { key, type Request } from './ask.ts';
import type { Passage } from './collect.ts';
import { scope, limit, scopePreference, attempt } from './limits.ts';

// Separate only independent requests. "是什么？为什么？" is one thought,
// not a licence to go looking for an unrelated cause on another page.
const elliptical =
  /^(?:那|那么)?(?:请)?(?:为什么|怎么回事|是什么原因|怎么会这样|什么情况下会这样|说说原因|解释一下|再详细点|能举例吗|对吗|是吗|如何理解)[？?。!！]*$/;
// A comma between two questions can also be just an introduction, a
// comparison, or a dependent follow-up. Require two named subjects and two
// requests. Keep a shared condition and carry a named qualification forward.
const inquiry =
  /怎么|什么|多少|如何|为什么|为啥|何时|哪[种边个一位份些]|(?<!好|前|后|这|那|第|近|每|有些|几|多做|多试|再试)几(?=[\p{Script=Han}]{1,3}[？?。]?$)|吗[？?。]?$/u;
function splitPair(chunk: string) {
  if (/分别|各自|哪个.+哪个|哪种.+哪种/.test(chunk)) return [chunk];
  const halves = /^(.*[，,。；;])?([^，,。；;]+)[，,；;]([^，,。；;]+)$/u.exec(chunk);
  if (!halves) return [chunk];
  const [, context = '', a, b] = halves;
  // A cause and the size of its remedy often share the only mention of
  // the problem. Keep the context when the second request asks for an
  // adjustment rather than naming a second quantity.
  if (
    /(?:怎么一.{1,10}就|为什么|为啥|怎么会)/.test(a) &&
    /(?:该|要|得|需要|应该)(?:多|少|再).{0,5}多少(?:呢|啊)?[？?。]?$/.test(b)
  )
    return [chunk];
  if (
    a.length < 4 ||
    b.length < 5 ||
    !inquiry.test(a) ||
    !inquiry.test(b) ||
    /^(?:我?想|为了|打算|比如|例如|如果|要是|假如|不管|不知|听说|假设|当|虽然|先问|请问一下)/.test(a) ||
    /^(?:还要|还用|这样|这时|那么|还是|或者|那|所以|是不是|哪个|哪种|它|该怎么|要不要|能不能|还需|是否|为什么|如果)/.test(
      b,
    )
  )
    return [chunk];
  // With no new subject, a repeated time/position cue gives the two ends
  // of one interval. Splitting loses the activity before the second end.
  const endpoint = /^(?:[\p{Script=Han}]{0,2}(?:到|至)|从)?(哪一?[\p{Script=Han}]|何时|什么时候)/u.exec(
    b,
  )?.[1];
  if (endpoint && a.includes(endpoint)) return [chunk];
  const repeated = /^(.{2,8}?)(?=能|会|怎么|如何|需|可[以否]|应|要|还|是|有|该|得)/.exec(b)?.[1];
  const premise = repeated && context.split(/[，,。；;]/).find((s) => s.endsWith(repeated));
  const shared = /^(?:以|在|如果|当|已知|假设|设|假定|给定)[^。；;]{2,42}[，,]$/.test(context);
  const condition =
    repeated && premise?.slice(0, -repeated.length).replace(/^(?:还有|以及|另有)(?:一[份个条])?/, '');
  return [context + a + '？', (condition || (shared ? context : '')) + b];
}
// A shared case may ask for two *actions*, each governed by a different
// section. Don't split noun comparisons or infer a second unstated action.
export function activities(raw: string) {
  const m =
    /^([^?？]{0,220}[。，,；;])?([\p{Script=Han}]{3,12})[和与、]([\p{Script=Han}]{3,12})(?:各自?|分别)([应该要]*?(?:怎么(?:办|处理|做|操作)|如何(?:处理|做|操作)?)[?？]?)$/u.exec(
      subject(raw),
    );
  if (!m) return;
  const actions = [m[2], m[3]];
  if (actions[0] === actions[1] || actions.some((a) => !/^[写选画填做记拍抄算改读标交发排印编存]/.test(a)))
    return;
  return actions.map((label) => ({ label, question: (m[1] ?? '') + label + m[4] }));
}

export const timedSpeech =
  /(?:何时|什么时候|什么情况下|等多久|多久后).{0,24}(?:(?:说|问|念|读|回答|提示|提醒)(?:些|点)?什么|怎么(?:说|问|回答|提示|提醒)|哪一句话)[？?]?$/;

export function questions(raw: string, tasks = activities(raw)) {
  if (tasks) return tasks.map((t) => t.question);
  const text = subject(raw);
  if (timedSpeech.test(text)) return;
  const chunks = text
    .split(/(?<=[?？])/)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap(splitPair);
  if (chunks.length < 2 || chunks.length > 3 || chunks.some((s) => s.length < 5 || elliptical.test(s)))
    return;
  if (
    chunks.some(
      (s) => !/[?？]$/.test(s) && !/(?:为何|什么|哪些|哪种|怎样|怎么|哪里|如何|谁|几时|多少)/.test(s),
    )
  )
    return;
  return chunks;
}

// Learn what kind of evidence the question needs, not just the subject.
// These cues break close ties, and never license a new statement.
const nextMove = /接下来|然后|怎么继续|之后|剩下|接着怎么|下一步/;
const continuation = /后.{0,12}(?:要|应|需|会|再|才|进行|重新)|剩余|重新|再次|接下来|下一步|接着|然后|随后/;
const roles = [
  [
    /(?:怎样|怎么|如何)(?:来)?(?:安排|排列|排序|组织|布置)|先(?:看到|读到|写|放)/,
    /(?:最|放在|排在|移到)(?:前面|前边|开头|前端|首位)|按.{1,20}(?:递增|递减|排序|排列|组织)|先.{1,20}[，,]再/,
  ],
  [
    /(?:能|可以|只能)(?:说明|证明|表明|反映)什么/,
    /(?:可|可以|能|足以|只能|仅能|无法|用来)(?:说明|证明|表明|反映|表示|代表)/,
  ],
  [
    /要不要|该不该|值不值得|值得.+吗|是否(?:应该|值得)|该怎么判断/,
    /(?:如果|只要|只有|若|当|除非|一旦).{2,58}(?:就|才|则|应当|不应|值得|建议|可以|不可)/,
  ],
  [
    /哪边|哪一?方|谁更|哪[种个项].{0,10}(?:较|更|多|少|高|低|快|慢|大|小)/,
    /[大高小低多快慢早少优长短晚]于|比.{1,16}(?:更|多|少|高|低|快|慢|大|小)|相等|一样|相同/,
  ],
  [
    /为什么|原因|为何|目的|怎么会|用意|好处/,
    /因为|为了|目的是|由于|以免|防止|导致|避免|有助于|因此|从而|以便|便于/,
  ],
  [
    /用什么|放在哪|用哪|放进哪|存在哪|存到哪|哪种工具/,
    /用.{1,24}(?:存|记|放|做|进行)|存入|放入|装在|保存在|保留在|交给|(?:用|使用|采用)[^，,。]{2,20}$/,
  ],
  [
    /先.{0,6}(?:估|确认|知道|准备|确定|判断)|预先|前.{0,4}(?:要|得|需要|应该)|前提/,
    /之前|事先|预先|前.{0,6}(?:得|要|必须|需要|应当)|先.{0,4}(?:估|确认|知道|准备|确定|判断)/,
  ],
  [nextMove, continuation],
  [
    /(?:能|可以)(?:看|到|走|留|找|查|读|选).{0,6}哪些|范围|覆盖/,
    /只(?:能|有|可|包含|允许)|仅(?:限|能|有)|以内|范围|至多/,
  ],
  [scope, limit],
  [/第二次|再一次|再次|重复/, /第二次|再(?:次|度)|以后|后续|重复/],
  [
    /按什么|以什么|看什么|如何选择|依据|取决于/,
    /按照|按.{1,18}(?:顺序|先后|排序|排列)|依据|根据|取决于|选择|比较|跟着/,
  ],
] as const;

// If a concrete situation is the closest sentence, the rule beside it
// may be the only one to state the next move being asked for.
export function expands(question: string, main: string, other: string) {
  if (nextMove.test(question) && /举例|例如|比作|比喻|看作|看成|视为|模拟|画成|案例|例子/.test(main))
    return continuation.test(other);
  return false;
}

export function cues(question: string, q: Request) {
  const clues = roles.filter(([want]) => want.test(question));
  const preference = scopePreference(question);
  const topic = key(question);
  const subjects = compared(question, q)?.pair;
  return (p: Passage) => {
    const heading = key(p.heading);
    const scoped = heading.length >= 3 && heading.length <= 26 && topic.includes(heading);
    const label = (scoped ? 0.05 : 0) + (subjects?.some((s) => p.body.includes(s)) ? 0.14 : 0);
    const fit = clues.some(([, answer]) => answer.test(p.body));
    const process = q.mode === 'steps' && /先.{2,60}[，,；;](?:再|然后|其次|接着|最后)/.test(p.body);
    // A common word (e.g. “读者”) also occurs in unrelated chapters.
    // Prefer a heading with more than one topical match when the sentence
    // itself describes the operation that was asked for.
    const inSection = fit && !scoped && heading.length <= 32 && q.lookup.compare(heading).hits >= 2;
    return label + (fit ? 0.1 : 0) + (inSection ? 0.06 : 0) + (process ? 0.06 : 0) + preference(p.body);
  };
}

// If the learner asks "when doing X, should I ...?", evidence about X
// must compete with the often longer description of the ordinary case.
// A shared word for the action alone is insufficient: look for a second
// match from the rest of the question, outside the named condition.
export function situation(question: string, passages: Passage[], q: Request) {
  if (q.mode === 'compare' || q.selected || q.hint) return;
  const ordinal = attempt(question, passages, q.wanted);
  if (ordinal) return ordinal;
  const match =
    /^(?:请问)?(?:在|当|若|如果)?([\p{Script=Han}]{2,12}?)(?:的?时候|时|期间|的情况下)(?:[，,]|(?=还|要|需|应|得|能|可|该|怎么|是否))(.{4,})$/u.exec(
      subject(question),
    );
  if (!match || /^(?:平常|有的|一般|我们|同学|上课|学习|复习|老师讲)$/.test(match[1])) return;
  const stage = key(match[1]).replace(/^(?:办理|进行)(?=..)/, '');
  const rest = queryOf(key(match[2]));
  const matches = passages.filter((p) => {
    if (p.warnings.length || p.ref.kind === '词条' || (q.wanted && p.ref.kind !== q.wanted)) return false;
    const body = key(p.body);
    return (
      (body.includes(stage) || key(p.heading) === stage) && rest.compare(body.replaceAll(stage, ' ')).hits > 0
    );
  });
  if (matches.length) return new Set(matches);
  // An explicit exception or repeat action isn't covered by a rule
  // expressly limited to the first attempt. Keep the gap visible.
  if (
    /^(?:补|续|换|再次|重新|第二次)/.test(stage) &&
    passages.some((p) => /首次|初次|第一次|初次办理/.test(p.body) && rest.compare(key(p.body)).hits > 0)
  )
    return new Set<Passage>();
}

// Resolve just the named ends of a contrast. Keep the original question
// intact when ranking the kind of distinction requested.
export function compared(question: string, q: Request) {
  const both =
    /(?:分别|两者|二者|哪(?:种|个).+哪(?:种|个)|各(?:按|自|选|有|用|是)|另一个|一方面.+另一方面)/.test(
      question,
    ) || q.mode === 'compare';
  if (!both) return;
  const named = question
    .split(/[，,。；;：:？?]/)
    .filter((s) => /(?:跟|和|与|、)/.test(s))
    .at(-1);
  const terms = named
    ?.split(/跟|和|与|、/)
    .map((x) =>
      x.replace(/(?:分别|各[按自选有用是]|有何|有什么|是不是|一样吗|怎么|如何|哪些).+?$/, '').trim(),
    );
  return { pair: terms?.length === 2 && terms.every((s) => s.length >= 2) ? terms : q.pair };
}
