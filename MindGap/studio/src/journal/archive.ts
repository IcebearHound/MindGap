import type { Journal } from '../core/model.ts';
import { summarizeDay } from '../core/digest.ts';
import { clock, dayOf, hour } from '../core/time.ts';
import { successes, type DayRecord } from './evidence.ts';

// Never parse the old report text to guess which paragraphs came from AI
// or the author. Preserve the whole thing the first time it is refreshed.
export function snapshotOf(day: DayRecord, previous?: Journal, at = Date.now()): Journal {
  if (previous && previous.day !== day.day) throw Error('请重新选择要归档的日期。');
  const summary = summarizeDay(day);
  const original =
    previous?.original ??
    (previous && !previous.snapshot
      ? { title: previous.title, text: previous.text, model: previous.model }
      : undefined);
  return {
    ...summary,
    snapshot: { ...day.counts, at },
    ...(original && { original }),
    ...(previous?.reflection && { reflection: previous.reflection }),
    ...(previous?.insight && { insight: previous.insight }),
  };
}

export function withReflection(j: Journal, body: string) {
  const reflection = body.trim();
  if (!reflection) throw Error('写下一句想留给自己的话。');
  if (reflection.length > 2000) throw Error('反思请控制在 2000 字内。');
  return { ...j, reflection };
}

export function withInsight(j: Journal, model: string, body: string) {
  const text = body.trim();
  if (!text || text.length > 500000) throw Error('请先核对生成的文字。');
  return { ...j, insight: { model, text } };
}

export function putJournal(list: Journal[], expected: Journal | undefined, next: Journal) {
  const old = list.find((j) => j.day === next.day);
  if (old !== expected) throw Error('这一天的归档已变化，请重新打开后再保存。');
  return [next, ...list.filter((j) => j !== old)];
}

export function capturedAt(j: Journal) {
  if (!j.snapshot?.at) return '';
  const date = new Date(j.snapshot.at);
  return Number.isFinite(+date) ? dayOf(date) + ' ' + hour(date) : '';
}

export function reportMarkdown(j: Journal) {
  const s = j.snapshot;
  const label = s ? (s.at ? '归档快照 · ' + capturedAt(j) : '当前记录预览') : '旧版归档 · 未保存统计';
  return [
    '# ' + j.day + ' · ' + j.title,
    label + ' · ' + j.model,
    j.text,
    s &&
      s.attempts + s.questions + s.notes > 0 &&
      '课堂笔记 ' +
        s.notes +
        ' 条 · 提问 ' +
        s.questions +
        ' 次 · 练习 ' +
        s.attempts +
        ' 次 · 独立答对 ' +
        successes(s) +
        ' 次',
    j.reflection && '## 我的反思\n\n' + j.reflection,
    j.insight && '## AI 补充 · ' + j.insight.model + '\n\n' + j.insight.text,
    j.original &&
      '## 原归档正文 · ' + j.original.model + '\n\n' + j.original.title + '\n\n' + j.original.text,
    j.items.length > 0 && '## 课堂摘录',
    ...j.items.map((s) => '- ' + s.label + ' · P' + (s.page + 1) + ' · ' + clock(s.time) + '　' + s.quote),
  ]
    .filter(Boolean)
    .join('\n\n');
}
