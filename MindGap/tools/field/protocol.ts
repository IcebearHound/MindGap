import { z } from 'zod';

export const protocol = 'mindgap-observe/1';
export const searchLimit = 120000;
export const transferLimit = 60000;
export const tools = { mindgap: '知隙', reader: '同材阅读器' } as const;
export const devices = ['Android', 'Windows', '网页'] as const;
export const levels = ['未学过', '学过'] as const;
export const columns = ['COUNT(*)', 'COUNT(card_id)', 'COUNT(DISTINCT card_id)'];
export const swipes = ['A7', null, 'A7', 'B2', 'C5', 'B2'];
export const answer = [swipes.length, swipes.filter(Boolean).length, new Set(swipes.filter(Boolean)).size];
export const limit = 200;
const choice = z.enum(['mindgap', 'reader']);
const short = z
  .string()
  .max(240)
  .refine((s) => !/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/u.test(s));
const stamp = z.int().min(0).lt(searchLimit).nullable();
const search = z
  .strictObject({
    page: stamp,
    audio: stamp,
    ms: z.int().min(0).max(searchLimit),
  })
  .refine(({ page, audio, ms }) => {
    if (page !== null && audio !== null) return ms === Math.max(page, audio);
    return (page ?? 0) <= ms && (audio ?? 0) <= ms;
  });
const value = z.int().min(0).max(999).nullable();
const quiz = z.strictObject({
  ms: z.int().min(0).max(transferLimit),
  values: z.tuple([value, value, value]),
});
export const recordSchema = z.strictObject({
  number: z.int().min(1).max(99999),
  tool: choice,
  device: z.enum(devices),
  level: z.enum(levels),
  before: short,
  observed: short,
  feedback: short,
  search,
  quiz,
  searchHelp: z.boolean(),
  quizHelp: z.boolean(),
  issue: z.enum(['无', '查找', '换题', '两段']),
});
export const bookSchema = z
  .strictObject({
    protocol: z.literal(protocol),
    version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
    next: z.int().min(1).max(100000),
    records: z.array(recordSchema).max(limit),
  })
  .refine((book) =>
    book.records.every((r, i, ls) => r.number < book.next && (!i || r.number > ls[i - 1].number)),
  );
export type Book = z.infer<typeof bookSchema>;
export type RecordItem = z.infer<typeof recordSchema>;
export type Tool = keyof typeof tools;
export type Search = RecordItem['search'];
export type Quiz = RecordItem['quiz'];
export type Intro = Pick<RecordItem, 'level' | 'device' | 'before'>;
export type Close = Pick<RecordItem, 'searchHelp' | 'quizHelp' | 'issue' | 'observed' | 'feedback'>;

export function blank(version: string): Book {
  return { protocol, version, next: 1, records: [] };
}

// In each device / prior-experience stratum, alternate the first tool of a pair.
// A withdrawal cannot reassign a completed observation. Use the less common
// arm before starting another pair. This balances counts; it is not random.
export function allocate(records: RecordItem[], intro: Intro): Tool {
  const group = records.filter((r) => r.device === intro.device && r.level === intro.level);
  const a = group.filter((r) => r.tool === 'mindgap').length;
  const b = group.length - a;
  if (a !== b) return a < b ? 'mindgap' : 'reader';
  return a % 2 ? 'reader' : 'mindgap';
}

export function result(row: RecordItem) {
  const { page, audio, ms } = row.search;
  const found = page !== null && audio !== null && !row.searchHelp && !['查找', '两段'].includes(row.issue);
  const answered = row.quiz.values.every((v, i) => v === answer[i]);
  const transferred = answered && !row.quizHelp && !['换题', '两段'].includes(row.issue);
  return { found, answered, transferred, both: found && transferred, time: found ? ms : null };
}

export function summarize(rows: RecordItem[]) {
  const reports = rows.map(result);
  const times = reports.flatMap((r) => (r.time === null ? [] : [r.time])).sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  return {
    n: rows.length,
    found: times.length,
    transferred: reports.filter((r) => r.transferred).length,
    both: reports.filter((r) => r.both).length,
    median: times.length ? (times[mid] + times[Math.floor((times.length - 1) / 2)]) / 2 : null,
    searchHelp: rows.filter((r) => r.searchHelp).length,
    quizHelp: rows.filter((r) => r.quizHelp).length,
    incomplete: rows.filter((r) => r.quiz.values.includes(null)).length,
    issues: rows.filter((r) => r.issue !== '无').length,
  };
}

export function elapsed(start: { wall: number; clock: number }, limit: number) {
  // If the browser throttles a background tab, do not grant extra time.
  return Math.min(limit, Math.max(0, Math.round(performance.now() - start.clock), Date.now() - start.wall));
}
export const seconds = (ms: number | null) => (ms === null ? '—' : (ms / 1000).toFixed(1) + ' 秒');
export const serial = (n: number) => 'S' + String(n).padStart(3, '0');
