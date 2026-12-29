import { titleOf, type Activity, type Card, type Lesson, type Source, type Term } from '../core/model.ts';
import { materials, matchingField, matchText, citation } from '../intelligence/search/passages.ts';

export const categories = [
  '课堂与文件',
  '课件',
  '转写',
  '笔记',
  '照片与批注',
  '复习卡',
  '问答',
  '术语',
  '日程',
] as const;
export type Category = (typeof categories)[number];
export type Filter = '全部' | Category;
export const pageSize = 20;
type Row =
  | { kind: 'lesson'; l: Lesson; name: string }
  | { kind: 'passage'; source: Source }
  | { kind: 'card'; l: Lesson; card: Card; back?: string }
  | { kind: 'chat'; l: Lesson; turn: Lesson['history'][number]; answer?: string }
  | { kind: 'term'; l: Lesson; term: Term; definition?: string }
  | { kind: 'event'; event: Activity; extra?: string };
type Bucket = { count: number; list: Row[] };
export type Result = { counts: Map<Category, Bucket>; total: number };

// Count every matching owner. Only materialize the visible page. In particular,
// a long lecture cannot crowd a photo, a later transcript, or another class out
// of the results; requesting more never creates citations for unrelated hits.
export function findAll(
  lessons: Lesson[],
  events: Activity[],
  raw: string,
  filter: Filter = '全部',
  page = 0,
  originals = false,
): Result {
  const query = raw.trim().toLowerCase();
  const counts = new Map<Category, Bucket>();
  let total = 0;
  if (!query) return { counts, total };
  const from = filter === '全部' ? 0 : page * pageSize;
  const limit = filter === '全部' ? 4 : pageSize;
  function show(kind: Category) {
    let bucket = counts.get(kind);
    if (!bucket) {
      bucket = { count: 0, list: [] };
      counts.set(kind, bucket);
    }
    total++;
    const index = bucket.count++;
    if ((filter === '全部' || filter === kind) && index >= from && index < from + limit) return bucket.list;
  }
  const contains = /^[\p{Script=Han}\d\s\p{Punctuation}]+$/u.test(query)
    ? (value: string) => value.includes(query)
    : (value: string) => value.toLowerCase().includes(query);
  const match = (value: string) => (contains(value) ? value : undefined);
  for (const l of lessons) {
    const name = !originals && (match(titleOf(l)) || l.files.find((file) => match(file.name))?.name);
    if (name) show('课堂与文件')?.push({ kind: 'lesson', l, name });
    for (const m of materials(l)) {
      if (originals && 'note' in m) continue;
      const field = matchingField(m, contains);
      if (!field) continue;
      const kind =
        'page' in m
          ? '课件'
          : 'cue' in m
            ? '转写'
            : m.note.type === 'photo' || m.note.type === 'ink'
              ? '照片与批注'
              : '笔记';
      show(kind)?.push({ kind: 'passage', source: citation(m, matchText(field, query)!) });
    }
    if (originals) continue;
    for (const card of l.cards) {
      const front = match(card.question);
      const back = front ? undefined : match(card.answer);
      if (front || back) show('复习卡')?.push({ kind: 'card', l, card, back });
    }
    for (const turn of l.history) {
      const front = match(turn.question);
      const answer = front ? undefined : match(turn.answer);
      if (front || answer) show('问答')?.push({ kind: 'chat', l, turn, answer });
    }
    for (const term of l.terms) {
      const name = match(term.term);
      const definition = name ? undefined : match(term.definition);
      if (name || definition) show('术语')?.push({ kind: 'term', l, term, definition });
    }
  }
  if (originals) return { counts, total };
  for (const event of events) {
    const name = match(event.title);
    const extra = name ? undefined : match(event.location) || match(event.course) || match(event.detail);
    if (name || extra) show('日程')?.push({ kind: 'event', event, extra });
  }
  return { counts, total };
}

export type Hit = Row;
