import { z } from 'zod';
import { depths, kinds, levels, styles } from '../core/model.ts';

const id = z.string().regex(/^[\w-]{1,96}$/);
const short = z.string().max(2000);
const text = z.string().max(500000);
const day = z.iso.date();
const page = z.number().int().min(0).max(19999);
const seconds = z
  .number()
  .nonnegative()
  .max(7 * 86400);

const note = z.object({
  id,
  time: seconds,
  text,
  type: z.enum(['note', 'photo', 'answer', 'ai']),
  created: day.optional(),
  file: id.optional(),
  sketch: z.boolean().optional(),
  legacyPage: page,
});
const turn = z.object({
  id,
  parentId: id.nullable(),
  page,
  time: seconds,
  question: text,
  answer: text,
  createdAt: short.optional(),
  day: day.optional(),
  mode: short,
});

const lesson = z.object({
  id,
  title: short,
  course: short,
  date: day,
  slides: z
    .array(z.object({ title: short, text, source: short.optional() }))
    .min(1)
    .max(20000),
  cues: z.array(z.object({ start: seconds, end: seconds, text })).max(100000),
  terms: z.array(z.object({ term: z.string().max(300), definition: text })).max(30000),
  duration: seconds.positive(),
  page,
  pos: seconds,
  pageStarts: z.array(seconds).min(1).max(20000),
  anchors: z.record(z.string().regex(/^(0|[1-9]\d{0,4})$/), seconds),
  notes: z.array(note),
  history: z.array(turn),
  attempts: z.array(
    z.object({ correct: z.boolean(), self: z.boolean().optional(), error: short, day, page }),
  ),
  files: z.array(z.object({ id, name: short })),
  audio: z.union([id, z.literal('')]),
});

const event = z.object({
  id: short.min(1),
  title: short,
  kind: z.enum(kinds),
  taskKind: short.optional(),
  sample: z.boolean().optional(),
  course: short,
  lesson: z.union([id, z.literal('')]).optional(),
  page: page.optional(),
  date: day,
  endDate: z.union([day, z.literal('')]).optional(),
  time: short,
  end: short,
  location: z.string().max(20000).optional(),
  detail: text.optional(),
  completed: z.boolean().optional(),
});

const report = z.object({ date: day, course: short, lesson: id, text, mode: short });
const manifest = z.object({
  state: z.object({
    version: z.literal(1),
    current: id,
    lessons: z.array(lesson).min(1).max(2000),
    events: z.array(event).max(100000),
    reports: z.record(z.string(), report),
    profile: z.object({
      level: z.enum(levels),
      depth: z.enum(depths),
      style: z.enum(styles),
      adaptive: z.boolean(),
    }),
  }),
  attachments: z
    .array(z.object({ id, name: short, type: short, size: z.number().int().nonnegative() }))
    .max(50000),
});

const MAGIC = 'MINDGAP/LEGACY/1\n';
const HEADER = MAGIC.length + 4;
const INDEX_LIMIT = 48 * 1024 * 1024;
const BINARY_LIMIT = 1536 * 1024 * 1024;
export type LegacyLesson = z.infer<typeof lesson>;
export type LegacyEvent = z.infer<typeof event>;
export type Progress = (fraction: number, message?: string) => void;

export async function openLegacy(file: File, progress: Progress, signal?: AbortSignal) {
  if (file.size > HEADER + INDEX_LIMIT + BINARY_LIMIT)
    throw Error('迁移文件超过大小上限。请保留原文件和旧版数据。');
  const header = await file.slice(0, HEADER).arrayBuffer();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  if (
    header.byteLength !== HEADER ||
    !Array.from(new Uint8Array(header, 0, MAGIC.length)).every((b, i) => b === MAGIC.charCodeAt(i))
  )
    throw Error('这不是知隙旧版导出的 .mglegacy 文件。');
  const length = new DataView(header).getUint32(MAGIC.length, true);
  if (
    !length ||
    length > INDEX_LIMIT ||
    HEADER + length > file.size ||
    file.size - HEADER - length > BINARY_LIMIT
  )
    throw Error('旧版迁移目录的大小无效，请从原设备重新导出。');
  signal?.throwIfAborted();
  const index = await file.slice(HEADER, HEADER + length).arrayBuffer();
  signal?.throwIfAborted();
  let value: unknown;
  try {
    value = JSON.parse(decoder.decode(index));
  } catch {
    throw Error('无法读取迁移目录，请从旧版重新导出。');
  }
  const result = manifest.safeParse(value);
  if (!result.success) {
    const field = result.error.issues[0].path.join('.').slice(0, 160);
    throw Error('旧版记录格式不兼容或超出限制（' + field + '），未导入。请保留原文件。');
  }

  // Use slices rather than materializing long recordings as typed arrays or
  // base64. Offsets are inferred from sizes; paths are never interpreted.
  const { state, attachments } = result.data;
  const originals = new Map<string, { name: string; blob: Blob }>();
  let offset = HEADER + length;
  for (const { id, name, type, size } of attachments) {
    if (originals.has(id) || offset + size > file.size) throw Error('迁移附件重复或内容被截断，未导入。');
    originals.set(id, { name, blob: file.slice(offset, offset + size, type) });
    offset += size;
  }
  if (offset !== file.size) throw Error('迁移文件中有未登记的内容，未导入。');
  progress(0.25, '已核对 ' + attachments.length + ' 份原件的目录和长度');
  signal?.throwIfAborted();
  return { state, originals };
}
