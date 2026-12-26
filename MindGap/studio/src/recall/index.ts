import type { Anchor, Lesson } from '../core/model.ts';
import { segmentsOf } from '../core/timeline.ts';
import { facts, fold, contrast, type Fact } from './facts.ts';
import {
  statements,
  disputed,
  missingCondition,
  missingPart,
  differentContext,
  comparable,
  premise,
  unambiguous,
  type Statement,
  type Excerpt,
  type Context,
} from './statements.ts';

export type RecallItem = Context & {
  kind: '条件' | '数值' | '方向' | '要点';
  title: string;
  detail: string;
  quote: string;
  student?: string;
};
export type RecallReport = { items: RecallItem[]; covered: string[]; limited?: string };

const empty = (limited: string): RecallReport => ({ items: [], covered: [], limited });

// Cues are sorted by start in the workspace. A cue straddling two pages is
// deliberately left out, as are uncorrected automatic transcripts.
function excerpts(l: Lesson, page: number, row: Anchor) {
  const slide = l.slides[page];
  const sources: Excerpt[] = [];
  let uncertain = false,
    truncated = false;
  if (disputed(slide.title) || (slide.text.length <= 18000 && disputed(slide.text)))
    return { sources, uncertain, truncated };
  if (slide.text.length > 18000) truncated = true;
  else {
    for (const part of statements(slide.text)) {
      if (sources.length >= 96) {
        truncated = true;
        break;
      }
      sources.push({ ...part, source: '课件', time: row.start });
    }
  }
  const { cues } = l;
  const weak =
    l.slides.length > 1 && (row.method === 'estimate' || (row.method === 'text' && row.confidence < 0.55));
  let chars = 0,
    count = 0;
  const intervals = l.projection ? segmentsOf(l, page) : [row];
  for (const segment of intervals) {
    let lo = 0,
      hi = cues.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cues[mid].start < segment.start) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < cues.length && cues[i].start < segment.end; i++) {
      const c = cues[i];
      if (count++ >= 48 || (chars += c.text.length) > 8000) {
        truncated = true;
        break;
      }
      if (c.origin === 'asr' || weak || c.end > segment.end) {
        uncertain = true;
        continue;
      }
      if ([cues[i - 1], cues[i + 1]].some((n) => n && disputed(n.text.slice(0, 320)))) continue;
      for (const part of statements(c.text)) {
        if (sources.length >= 128) {
          truncated = true;
          break;
        }
        sources.push({ ...part, source: '转写', time: c.start });
      }
    }
    if (count > 48 || chars > 8000 || sources.length >= 128) break;
  }
  return { sources: unique(sources), uncertain, truncated };
}

function unique<T extends Statement>(lines: T[]) {
  const seen = new Set<string>();
  return lines.filter(({ line }) => !seen.has(line) && seen.add(line));
}

type Entry<T extends Statement> = { fact: Fact; stmt: T };
function index<T extends Statement>(list: T[]) {
  const slots = new Map<string, Entry<T> | null>();
  for (const stmt of list) {
    for (const fact of facts(stmt.line)) {
      const old = slots.get(fact.key);
      // When the original or the explanation gives two values for one label,
      // choosing just one would manufacture a contradiction.
      if (old === undefined) slots.set(fact.key, { fact, stmt });
      else if (
        old &&
        (old.fact.value !== fact.value ||
          old.fact.op !== fact.op ||
          old.fact.amount?.join() !== fact.amount?.join() ||
          differentContext(old.stmt, stmt))
      )
        slots.set(fact.key, null);
    }
  }
  return slots;
}

// Verbatim concepts, not evidence that the student answered correctly.
function common(l: Lesson, quotes: Excerpt[], answer: string) {
  const terms = new Set<string>();
  const original = quotes.map((q) => q.line).join('\n');
  const a = answer.toLowerCase(),
    b = original.toLowerCase();
  function add(s: string) {
    const key = fold(s).toLowerCase();
    if (key.length < 2 || key.length > 32 || !a.includes(key) || !b.includes(key)) return;
    if ([...terms].some((other) => fold(other).toLowerCase().includes(key))) return;
    terms.add(s);
  }
  for (const m of original.matchAll(/[a-z_]\w{0,24}\([\w* ]{1,38}\)/gi)) {
    add(m[0]);
    if (terms.size >= 5) break;
  }
  for (const t of l.terms.slice(0, 160)) if (terms.size < 5) add(t.term);
  for (const line of quotes) {
    if (terms.size >= 5) break;
    for (const part of line.line.split(
      /(?:应该|不得|比较|保持|当|如果|由于|所以|只有|依赖|得到|大于|小于|进行|就是|包括|化为|可以|可能|采用|需要|经过|遵循|执行|入队|向左|向右|升高|降低|增大|减小|则|为|的|在|要|了|还|时(?!间|长)|是|会|和|与|后|才|都|[^\p{Script=Han}])+/gu,
    )) {
      if (terms.size >= 5) break;
      if (
        part.length >= 2 &&
        part.length <= 10 &&
        !/^(?:这个|那个|条件|可以|需要|结论|答案|我们|应当|还有|仍然|结果|不能|一定|用来|必须)$/.test(part)
      )
        add(part);
    }
  }
  return [...terms].slice(0, 5);
}

/** Compare one recalled explanation with evidence from this page only.
 * Never awards a mark, changes a note, or calls a model. */
export function compareRecall(l: Lesson, page: number, text: string, rows: readonly Anchor[]): RecallReport {
  const row = rows[page];
  if (
    !Number.isInteger(page) ||
    !l.slides[page] ||
    !row ||
    !Number.isFinite(row.start + row.end) ||
    row.start < 0 ||
    (row.end <= row.start && !(l.projection && !segmentsOf(l, page).length))
  )
    return empty('还没有这页的时间范围。');
  if (!text.trim()) return empty('先用自己的话写一个结论，再试着补充它成立的条件。');
  if (text.length > 6000) return empty('请先选一段不超过 6000 字的回忆。');
  const { sources, uncertain, truncated } = excerpts(l, page, row);
  if (!sources.length)
    return empty(
      truncated
        ? '本页文字过长，暂不截取片段比较。'
        : uncertain
          ? '转写尚未校订或页码不确定，请先回听核对。'
          : '本页没有适合对照的完整陈述。',
    );
  const recalled = unique([...statements(text)]);
  if (!recalled.length || recalled.length > 96)
    return empty('请试着用一两句完整的陈述说明对象、条件和结论。');
  const answer = recalled.map((s) => s.line).join(';');
  const covered = common(l, sources, answer);
  const items: RecallItem[] = [];
  const seen = new Set<string>();
  const add = (s: Excerpt, b: Statement, hint: Pick<RecallItem, 'kind' | 'title' | 'detail'>, id: string) => {
    if (seen.has(id) || items.length >= 4) return;
    seen.add(id);
    items.push({ ...hint, quote: s.quote, source: s.source, time: s.time, student: b.quote });
  };
  const student = index(recalled);
  const pageText = premise(sources.map((s) => s.line).join(';'));
  for (const [key, source] of index(sources)) {
    const found = student.get(key);
    if (!source || !found) continue;
    const { stmt: s, fact } = source,
      b = found.stmt;
    if (b.rule && !s.rule && !pageText.includes(premise(b.rule.when))) continue;
    if (!comparable(s, b, key)) continue;
    const delta = contrast(fact, found.fact);
    if (delta) add(s, b, delta, key);
  }
  const keys = new Set(student.keys()),
    detail = premise(answer);
  const reliable = unambiguous(sources);
  for (const s of sources) {
    if (items.length >= 4) break;
    if ((!s.rule && !s.list) || !reliable(s) || items.some((it) => it.quote === s.quote)) continue;
    for (const b of recalled) {
      const hint = missingCondition(s, b, detail, keys) ?? missingPart(s, b, answer);
      if (hint) {
        add(s, b, hint, hint.kind + ':' + (s.rule?.then ?? s.list?.subject));
        break;
      }
    }
  }
  const report: RecallReport = { items, covered };
  if (truncated) report.limited = '本页内容较多，只核对了部分完整原句。';
  else if (uncertain && !sources.some((s) => s.source === '课件'))
    report.limited = '未校订或跨页的转写不参与差异提示。';
  else if (!items.length && !covered.length)
    report.limited = '暂未找到可直接对照的说法。可以补上具体对象或适用条件。';
  return report;
}
