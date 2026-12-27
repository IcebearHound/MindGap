import type { Workspace, Lesson } from '../core/model.ts';
import { describeNote, identity, same, short, source } from './reconcile.ts';

export type Change = { action: '新增' | '更新' | '移除'; title: string };
type Row = { id: string };
const idOf = (v: Row) => v.id;
export function changes(before: Workspace | undefined, after: Workspace) {
  const out: Change[] = [];
  function rows<T>(
    x: T[],
    y: T[],
    key: (v: T) => string,
    label: (v: T) => string,
    compare?: (a: T, b: T) => void,
  ) {
    const remaining = new Map(y.map((v) => [key(v), v]));
    for (const a of x) {
      const id = key(a),
        b = remaining.get(id);
      if (!b) {
        out.push({ action: '移除', title: label(a) });
        continue;
      }
      remaining.delete(id);
      if (!same(a, b)) {
        if (compare) compare(a, b);
        else out.push({ action: '更新', title: label(b) });
      }
    }
    for (const row of remaining.values()) out.push({ action: '新增', title: label(row) });
  }
  function compare(a: Lesson, b: Lesson) {
    const start = short(b.title) + ' · ';
    const mark = (title: string) => out.push({ action: '更新', title: start + title });
    if (!same(identity(a), identity(b))) mark('课堂信息');
    if (!same(source(a), source(b))) mark('课件、录音或对齐');
    if (!same(a.masks, b.masks)) mark('挖空练习');
    const current = new Set(b.notes.map(idOf));
    rows(a.notes, b.notes, idOf, (n) => start + '笔记：' + describeNote(current.has(n.id) ? b : a, n));
    rows(a.cards, b.cards, idOf, (c) => start + '复习：' + short(c.question));
    rows(a.history, b.history, idOf, (h) => start + '对话：' + short(h.question));
    rows(a.attempts, b.attempts, idOf, (t) => start + '作答：' + short(t.question));
    rows(a.files, b.files, idOf, (f) => start + '附件：' + short(f.name));
    rows(
      a.terms,
      b.terms,
      (t) => t.term,
      (t) => start + '释义：' + short(t.term),
    );
    if (a.page !== b.page || a.pos !== b.pos) mark('阅读位置 → P' + (b.page + 1));
  }
  rows(
    before?.lessons ?? [],
    after.lessons,
    idOf,
    (l) => '课堂：' + short(l.title) + '（' + l.notes.length + ' 条笔记，' + l.files.length + ' 个附件）',
    compare,
  );
  rows(
    before?.events ?? [],
    after.events,
    idOf,
    (e) => '日程：' + short(e.title) + ' · ' + e.date + ' ' + e.time,
  );
  rows(
    before?.journals ?? [],
    after.journals,
    (j) => j.day,
    (j) => '日报：' + j.day + ' · ' + short(j.title),
  );
  if (!before || !same(before.prefs, after.prefs))
    out.push({ action: before ? '更新' : '新增', title: '学习画像' });
  return out;
}
export function comparison(local: Workspace, other: Workspace | undefined, desired: Workspace | undefined) {
  if (!desired) return;
  const left = changes(local, desired);
  const right = changes(other, desired);
  const removed =
    left.filter((i) => i.action === '移除').length + right.filter((i) => i.action === '移除').length;
  return { left, right, removed };
}
