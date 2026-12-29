import {
  blank,
  defaults,
  parsePackage,
  type Workspace,
  type Lesson,
  type Note,
  type Prefs,
} from '../core/model.ts';
import { pageOf } from '../core/timeline.ts';
import { precise } from '../core/time.ts';
import { snapshot } from '../core/handoff.ts';
export type Choice = 'device' | 'cloud';
export type Decisions = Map<string, Choice>;
export type Difference = { id: string; title: string; device: string; cloud: string; decision?: Choice };
export const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
export const attachments = (w: Workspace) => w.lessons.flatMap((l) => l.files);
export function portable(w: Workspace) {
  const base = snapshot(w);
  // Notifications, model installation and reading conditions belong to this device.
  const { name, level, depth, style, adaptive, goal } = base.prefs;
  return parsePackage({ ...base, prefs: { ...defaults, name, level, depth, style, adaptive, goal } });
}
export function onDevice(w: Workspace, local: Workspace) {
  const { model, theme, font, lead, alert, speed, reduceMotion } = local.prefs;
  return { ...w, prefs: { ...w.prefs, model, theme, font, lead, alert, speed, reduceMotion } };
}
export function overview(w: Workspace) {
  const ls = w.lessons;
  return {
    lessons: ls.length,
    notes: ls.reduce((s, l) => s + l.notes.length, 0),
    turns: ls.reduce((s, l) => s + l.history.length, 0),
    cards: ls.reduce((s, l) => s + l.cards.length, 0),
    events: w.events.length,
    journals: w.journals.length,
    bytes: attachments(w).reduce((s, a) => s + a.size, 0),
  };
}
export const short = (s: string) => (s.length > 88 ? s.slice(0, 87) + '…' : s);
function describe(row: unknown) {
  if (row == null) return '已移除';
  if (typeof row !== 'object') return short(String(row));
  const x = row as Record<string, unknown>;
  if (Array.isArray(x.slides) && Array.isArray(x.cues))
    return (
      x.slides.length +
      ' 页 · ' +
      x.cues.length +
      ' 段转写 · ' +
      Math.round(Number(x.duration)) +
      ' 秒' +
      (x.audio ? ' · 有录音' : '')
    );
  const val = [
    x.title,
    x.date,
    x.time,
    x.text,
    x.question,
    x.answer,
    x.definition,
    x.reflection,
    x.name,
    x.goal,
    x.level,
    x.style,
    x.depth,
    x.location,
  ]
    .filter((v) => typeof v === 'string' && v.trim())
    .join(' · ');
  return short(val || '内容有变更 · ' + Object.keys(row).length + ' 项');
}
export function describeNote(lesson: Lesson, n: Note) {
  if (n.type !== 'photo') return short(n.text);
  const position = (n.pinnedPage == null ? '随时间轴 ' : '固定 ') + 'P' + (pageOf(lesson, n) + 1);
  return short(
    [
      n.board ? '校正板面' : '整张照片',
      position,
      precise(n.time),
      n.star ? '已收藏' : '',
      n.text,
      n.ocr?.replace(/\s+/g, ' ').trim(),
    ]
      .filter(Boolean)
      .join(' · '),
  );
}
export const source = (l: Lesson) => ({
  deck: l.deck,
  audio: l.audio,
  slides: l.slides,
  peaks: l.peaks,
  cues: l.cues,
  duration: l.duration,
  projection: l.projection,
  anchors: l.anchors,
});
export const identity = (l: Lesson) => ({
  title: l.title,
  date: l.date,
  course: l.course,
  tone: l.tone,
  sample: l.sample,
  pinned: l.pinned,
});
type RowId = { id: string };
const byId = (v: RowId) => v.id;
export function reconcile(
  base: Workspace | undefined,
  local: Workspace,
  cloud: Workspace,
  decisions: Decisions = new Map(),
) {
  const conflicts: Difference[] = [];
  // Preserve ordering exactly when only one side changed. Otherwise two clients
  // that added rows concurrently can keep rewriting equal data in different orders.
  if (same(local, cloud) || (base && same(base, cloud)))
    return { result: local, problem: '', conflicts, pending: 0 };
  if (base && same(base, local)) return { result: cloud, problem: '', conflicts, pending: 0 };
  const root = base ?? blank();
  function pick<T>(
    id: string,
    label: string,
    b: T | undefined,
    x: T | undefined,
    y: T | undefined,
    summary: (value: T, side: Choice) => string = describe,
  ): T | undefined {
    if (same(x, y) || same(y, b)) return x;
    if (same(x, b)) return y;
    const decision = decisions.get(id);
    conflicts.push({
      id,
      title: label,
      device: x === undefined ? '已移除' : summary(x, 'device'),
      cloud: y === undefined ? '已移除' : summary(y, 'cloud'),
      decision,
    });
    return decision === 'cloud' ? y : x;
  }
  function rows<T>(
    prefix: string,
    title: (v: T) => string,
    base: T[] | undefined,
    device: T[],
    other: T[],
    key: (v: T) => string,
    options: {
      both?: (b: T | undefined, d: T, c: T) => T;
      summary?: (value: T, side: Choice) => string;
    } = {},
  ) {
    const { both, summary } = options;
    const dict = (items: T[]) => new Map(items.map((i) => [key(i), i]));
    const before = dict(base || []),
      left = dict(device),
      right = dict(other),
      out: T[] = [];
    for (const id of new Set([...left.keys(), ...right.keys()])) {
      const b = before.get(id),
        x = left.get(id),
        y = right.get(id);
      if (x !== undefined && y !== undefined && both && !same(x, y) && !same(b, x) && !same(b, y)) {
        out.push(both(b, x, y));
        continue;
      }
      const result = pick(prefix + '/' + id, title((x ?? y)!), b, x, y, summary);
      if (result !== undefined) out.push(result);
    }
    return out;
  }
  function lesson(b: Lesson | undefined, x: Lesson, y: Lesson): Lesson {
    const id = x.id,
      label = short(x.title) + ' · ';
    // Independently installed samples have different dates. Their stable IDs denote the same lessons.
    const demos = !b && x.sample && x.sample === y.sample && x.id.startsWith('demo-');
    const meta = pick(
      id + '/name',
      label + '课堂信息',
      b ? identity(b) : demos ? identity(x) : undefined,
      identity(x),
      identity(y),
    )!;
    const material = pick(
      id + '/material',
      label + '课件、录音与对齐',
      b ? source(b) : undefined,
      source(x),
      source(y),
    )!;
    const position = (l: Lesson) => ({ page: l.page, pos: l.pos });
    const moved = (l: Lesson) => !b || !same(position(b), position(l));
    const recent = moved(y) && (!moved(x) || y.updated > x.updated) ? y : x;
    const focus =
      recent.page < material.slides.length && recent.pos <= material.duration
        ? position(recent)
        : { page: 0, pos: 0 };
    const notes = rows(
      id + '/notes',
      (n) => label + '笔记 · ' + short(n.text),
      b?.notes,
      x.notes,
      y.notes,
      byId,
      { summary: (n, side) => describeNote(side === 'device' ? x : y, n) },
    );
    const cards = rows(
      id + '/cards',
      (c) => label + '复习 · ' + short(c.question),
      b?.cards,
      x.cards,
      y.cards,
      byId,
    );
    const attempts = rows(
      id + '/attempts',
      (a) => label + '作答 · ' + short(a.question),
      b?.attempts,
      x.attempts,
      y.attempts,
      byId,
    ).sort((a, b) => a.answerAt - b.answerAt);
    const history = rows(
      id + '/history',
      (t) => label + '提问 · ' + short(t.question),
      b?.history,
      x.history,
      y.history,
      byId,
    );
    // A retained photo must bring its file, even if the other device
    // deleted both. Compare file metadata against the common ancestor only
    // when both copies still exist, or the merged lesson no longer needs it.
    const needed = new Set([material.audio, material.deck, ...notes.map((n) => n.file)]);
    for (const card of cards) if (card.voice?.audio) needed.add(card.voice.audio);
    const deviceFiles = new Set(x.files.map(byId));
    const cloudFiles = new Set(y.files.map(byId));
    const fileBase = b?.files.filter(
      (f) => !needed.has(f.id) || (deviceFiles.has(f.id) && cloudFiles.has(f.id)),
    );
    // Two disjoint deletions can also remove the last references to one
    // shared picture. Never remove an unrelated, standalone attachment.
    const pictures = new Set([...x.notes, ...y.notes, ...(b?.notes ?? [])].map((n) => n.file));
    const files = rows(
      id + '/files',
      (f) => label + '附件 · ' + short(f.name),
      fileBase,
      x.files,
      y.files,
      byId,
    ).filter((f) => needed.has(f.id) || !pictures.has(f.id) || (f.kind !== 'photo' && f.kind !== 'ink'));
    const terms = rows(
      id + '/terms',
      (t) => label + '释义 · ' + t.term,
      b?.terms,
      x.terms,
      y.terms,
      (t) => t.term,
    );
    const masks = pick(id + '/masks', label + '挖空练习', b?.masks, x.masks, y.masks);
    return {
      ...x,
      ...meta,
      ...material,
      ...focus,
      updated: Math.max(x.updated, y.updated),
      masks,
      notes,
      cards,
      attempts,
      history,
      files,
      terms,
    };
  }
  const lessons = rows(
    'lesson',
    (l) => '课堂 · ' + l.title,
    root.lessons,
    local.lessons,
    cloud.lessons,
    byId,
    { both: lesson },
  );
  const events = rows('event', (e) => '日程 · ' + e.title, root.events, local.events, cloud.events, byId);
  const journals = rows(
    'day',
    (j) => '学习日报 · ' + j.day,
    root.journals,
    local.journals,
    cloud.journals,
    (j) => j.day,
  );
  const profile = (p: Prefs) => ({
    name: p.name,
    level: p.level,
    depth: p.depth,
    style: p.style,
    adaptive: p.adaptive,
    goal: p.goal,
  });
  const prefs = {
    ...defaults,
    ...pick('profile', '学习画像', profile(root.prefs), profile(local.prefs), profile(cloud.prefs)),
  };
  const changed = cloud.active !== root.active && local.active === root.active;
  const first = !base || changed ? cloud.active : local.active;
  const active = lessons.some((l) => l.id === first) ? first : lessons[0]?.id || '';
  let result: Workspace | undefined,
    problem = '';
  try {
    result = parsePackage({ ...blank(), active, lessons, events, journals, prefs });
  } catch (e) {
    problem = e instanceof Error ? e.message : '资料间存在关联冲突。';
  }
  return { result, problem, conflicts, pending: conflicts.filter((c) => !c.decision).length };
}
