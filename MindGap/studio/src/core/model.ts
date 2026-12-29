import { z } from 'zod';
import { valid as validMasks, blocked, maxMasks, maxPrompt } from '../occlusion/geometry.ts';

const key = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9_-]+$/);
const seconds = z
  .number()
  .finite()
  .nonnegative()
  .max(7 * 86400);
const short = z.string().max(2000);
const body = z.string().max(500000);
const day = z.iso.date();
const pageNo = z.number().int().nonnegative().max(20000);
const pageKey = z.string().regex(/^(0|[1-9][0-9]{0,4})$/);
const mask = z.object({
  id: key,
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  prompt: z.string().max(maxPrompt),
});
const maskPosition = mask
  .pick({ x: true, y: true, w: true, h: true })
  .refine((m) => validMasks([{ ...m, id: 'one', prompt: '' }]));
const pageMasks = z
  .array(mask)
  .max(maxMasks)
  .refine((items) => validMasks(items) && items.every((m) => !blocked(items, m, m.id)));
export const colors = ['iris', 'jade', 'peach', 'indigo', 'rose', 'sky'] as const;
export type Tone = (typeof colors)[number];
export const styles = ['类比', '推导', '启发', '案例'] as const;
export const levels = ['入门', '进阶', '熟练'] as const;
export const depths = ['简短', '标准', '详细'] as const;
export const kinds = ['课程', '考试', '实验', '复习', '作业', '其他'] as const;
const preference = z.object({
  name: z.string().max(35),
  level: z.enum(levels),
  depth: z.enum(depths),
  style: z.enum(styles),
  adaptive: z.boolean(),
  model: short,
  theme: z.enum(['system', 'light', 'dark']),
  alert: z.boolean(),
  lead: z.number().int().min(0).max(1440),
  speed: z.number().min(0.5).max(3),
  font: z.enum(['标准', '大字']),
  goal: z.string().max(500),
  reduceMotion: z.boolean(),
});
export type Prefs = z.infer<typeof preference>;
export const defaults: Prefs = {
  name: '',
  level: '入门',
  depth: '标准',
  style: '类比',
  adaptive: true,
  model: '',
  theme: 'system',
  alert: false,
  lead: 10,
  speed: 1,
  font: '标准',
  goal: '',
  reduceMotion: false,
};

const slide = z.object({ title: short, text: body, source: short.optional() });
export type Slide = z.infer<typeof slide>;
const cue = z.object({
  start: seconds,
  end: seconds,
  text: body,
  origin: z.enum(['asr', 'manual', 'import']).optional(),
  original: body.optional(),
});
export type Cue = z.infer<typeof cue>;
const term = z.object({ term: z.string().max(300), definition: body });
export type Term = z.infer<typeof term>;
export type Deck = { title: string; slides: Slide[]; terms: Term[] };
export type Anchor = {
  start: number;
  end: number;
  confidence: number;
  method: 'manual' | 'text' | 'estimate';
};
const visit = z.object({ page: pageNo, start: seconds });
export type Visit = z.infer<typeof visit>;
export const maxVisits = 50000;
export function checkVisits(visits: Visit[], pages: number, duration: number) {
  if (!visits.length || visits.length > maxVisits || visits[0].start !== 0)
    throw Error('翻页轨迹须从录音开头开始，最多可有 ' + maxVisits + ' 段。');
  for (const [k, v] of visits.entries()) {
    if (
      !Number.isFinite(v.start) ||
      v.start < 0 ||
      v.start >= duration ||
      !Number.isInteger(v.page) ||
      v.page < 0 ||
      v.page >= pages
    )
      throw Error('翻页记录不在本课的录音或页码范围内。');
    if (k && v.start <= visits[k - 1].start) throw Error('每次翻页都需要独立的起点，请按时间先后设置。');
  }
}
const attachment = z.object({
  id: key,
  name: short,
  size: z.number().int().nonnegative(),
  type: short,
  kind: z.enum(['deck', 'audio', 'photo', 'ink', 'caption', 'file']),
});
export type Attachment = z.infer<typeof attachment>;
const source = z.object({
  lesson: key,
  page: pageNo,
  time: seconds,
  label: short,
  quote: short,
  note: key.optional(),
  kind: z.enum(['课件', '转写', '笔记', '词条', '照片', '批注']),
});
export type Source = z.infer<typeof source>;

// A reversible display crop, never a second attachment. Older records have
// no decision yet; false means the student specifically chose the full view.
const fraction = z.number().min(0).max(1);
const corner = z.object({ x: fraction, y: fraction });
const boardShape = z.tuple([corner, corner, corner, corner]).refine((quad) =>
  quad.every((a, i) => {
    const b = quad[(i + 1) % 4];
    const c = quad[(i + 2) % 4];
    return (b.x - a.x) * (c.y - b.y) > (b.y - a.y) * (c.x - b.x);
  }),
);
const note = z.object({
  id: key,
  type: z.enum(['note', 'photo', 'ink', 'question', 'ai', 'quote', 'recall']),
  text: body,
  time: seconds,
  created: day,
  updated: z.number(),
  star: z.boolean(),
  file: key.optional(),
  pinnedPage: pageNo.optional(),
  board: z.union([z.literal(false), boardShape]).optional(),
  ocr: body.optional(),
  solved: z.boolean().optional(),
  refs: z.array(source).max(24).optional(),
  // Keep the wording the learner answered even after a branch is removed.
  response: z.object({ turn: key, question: body.min(1) }).optional(),
  sample: z.boolean().optional(),
});
export type Note = z.infer<typeof note>;
const turn = z.object({
  id: key,
  parentId: key.nullable(),
  page: pageNo,
  time: seconds,
  question: body,
  answer: body,
  day,
  createdAt: short,
  mode: short,
  refs: z.array(source).max(24),
  note: key.optional(),
  sample: z.boolean().optional(),
  help: z.enum(['有帮助', '没看懂']).optional(),
  feedbackAt: z.number().int().nonnegative().optional(),
});
export type Turn = z.infer<typeof turn>;
const derived = z
  .object({
    kind: z.enum(['原文回忆', '条件辨析', '迁移练习']),
    source: z.enum(['课件', '转写', '词条']),
    term: short.optional(),
    quote: body,
    hint: short,
    options: z.array(short).min(2).max(6).optional(),
    key: z.number().int().min(0).optional(),
  })
  .refine((d) => (d.options ? d.key != null && d.key < d.options.length : d.key == null));
// Store the selected interval in tenths, just like the two trim controls.
// The recording stays in the lesson. Removing a retired track leaves a
// readable card and its original time range, without a live file reference.
const edge = z
  .number()
  .int()
  .min(0)
  .max(7 * 864000);
const voice = z
  .object({
    audio: key.optional(),
    from: edge,
    to: edge,
    duration: seconds,
    stamp: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .refine((v) => v.to - v.from >= 4 && v.to - v.from <= 260 && v.to / 10 <= v.duration);
export type Voice = z.infer<typeof voice>;
const card = z.object({
  id: key,
  page: pageNo,
  time: seconds,
  question: short,
  answer: body,
  note: key.optional(),
  due: day,
  step: z.number().int().min(0).max(10),
  archived: z.boolean(),
  created: day,
  topic: short.optional(),
  sample: z.boolean().optional(),
  derived: derived.optional(),
  figure: maskPosition.optional(),
  voice: voice.optional(),
  // A saved answer is not necessarily a verbatim source. Older cards and
  // manually edited card backs have no provenance claim.
  basis: z
    .object({
      kind: z.enum(['turn', 'response', 'page', 'note']),
      refs: z.array(source).max(24),
    })
    .optional(),
  support: z.enum(['hint', 'solution']).optional(),
});
export type Card = z.infer<typeof card>;
const attempt = z.object({
  id: key,
  day,
  page: pageNo,
  card: key,
  correct: z.boolean(),
  hint: z.boolean(),
  self: z.boolean(),
  error: short,
  question: short,
  prompt: short,
  answer: body,
  answerAt: z.number(),
  correctChoice: short.optional(),
  support: z.enum(['hint', 'solution']).optional(),
});
export type Attempt = z.infer<typeof attempt>;
const lesson = z.object({
  id: key,
  course: short,
  title: short,
  tone: z.enum(colors),
  date: day,
  updated: z.number(),
  sample: z.enum(['sql', 'calc', 'search']).optional(),
  pinned: z.boolean(),
  slides: z.array(slide).min(1).max(20000),
  terms: z.array(term).max(30000),
  cues: z.array(cue).max(100000),
  duration: seconds,
  anchors: z.record(pageKey, seconds),
  masks: z.record(pageKey, pageMasks).optional(),
  projection: z.array(visit).min(1).max(maxVisits).optional(),
  peaks: z.array(z.number().min(0).max(100)).max(6000),
  audio: key.optional(),
  deck: key.optional(),
  page: pageNo,
  pos: seconds,
  notes: z.array(note),
  history: z.array(turn),
  cards: z.array(card),
  attempts: z.array(attempt),
  files: z.array(attachment),
});
export type Lesson = z.infer<typeof lesson>;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const activity = z.object({
  id: key,
  title: short,
  kind: z.enum(kinds),
  date: day,
  time,
  end: time,
  endDate: day.optional(),
  lesson: key.optional(),
  course: short,
  location: short,
  detail: body,
  completed: z.boolean().optional(),
  page: pageNo.optional(),
  card: key.optional(),
  sample: z.boolean().optional(),
  externalId: short.optional(),
  taskKind: short.optional(),
  series: key.optional(),
});
export type Activity = z.infer<typeof activity>;
const journalCount = z.number().int().nonnegative();
const journal = z.object({
  day,
  title: short,
  text: body,
  items: z.array(source),
  model: short,
  snapshot: z
    .object({
      at: journalCount,
      notes: journalCount,
      questions: journalCount,
      attempts: journalCount,
      objective: journalCount,
      hints: journalCount,
      solutions: journalCount,
      self: journalCount,
      first: journalCount,
      repeat: journalCount,
      variant: journalCount,
      cross: journalCount,
    })
    .optional(),
  reflection: z.string().max(2000).optional(),
  insight: z.object({ model: short, text: body }).optional(),
  original: z.object({ title: short, model: short, text: body }).optional(),
});
export type Journal = z.infer<typeof journal>;
const session = z.object({
  id: key,
  lesson: key,
  platform: z.enum(['android', 'web']),
  // Older web recorders did not hold a lock. Silence alone does not prove
  // those windows have closed, even if our own lock request succeeds.
  guarded: z.literal(true).optional(),
  started: z.number(),
  title: short,
  mime: short,
  format: short,
  initial: seconds,
  times: z.record(z.string(), seconds),
  elapsed: seconds,
});
export type Take = z.infer<typeof session>;

export const workspaceSchema = z.object({
  version: z.literal(2),
  active: z.string().max(160),
  lessons: z.array(lesson).max(2000),
  events: z.array(activity).max(100000),
  prefs: preference,
  journals: z.array(journal),
  pending: session.optional(),
});
export type Workspace = z.infer<typeof workspaceSchema>;
// Old readers discard unknown fields. Only require a newer reader when this
// particular workspace (or one-lesson export) actually needs the new metadata.
// Keep the version marker out of in-memory diffs and three-way comparisons.
const persistedSchema = workspaceSchema.extend({
  version: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
});
export type StoredWorkspace = z.infer<typeof persistedSchema>;
export function hasAnswerSources(lessons: Lesson[]) {
  return lessons.some((l) => l.notes.some((n) => n.response) || l.cards.some((c) => c.basis));
}
function storageVersion(lessons: Lesson[]): StoredWorkspace['version'] {
  if (lessons.some((l) => l.cards.some((c) => c.voice))) return 5;
  // A legacy reader would silently discard the corners and display (or
  // export) the whole classroom. A flat copy or full view needs no upgrade.
  if (lessons.some((l) => l.notes.some((n) => n.board))) return 4;
  return hasAnswerSources(lessons) ? 3 : 2;
}
export function readerNotice(lessons: Lesson[]) {
  switch (storageVersion(lessons)) {
    case 5:
      return (
        '含原声卡，其他设备需使用知隙 0.13.0 或更高版本。' +
        (lessons.some((l) => l.files.some((f) => f.kind === 'audio'))
          ? '学习包会带上课堂的完整录音文件。'
          : '') +
        (lessons.some((l) => l.notes.some((n) => n.board)) ? '可还原的板面也会传输完整原图。' : '')
      );
    case 4:
      return '含可还原的板面，也会传输完整原图。其他设备需使用知隙 0.10.0 或更高版本。';
    case 3:
      return '含个人作答或卡背来源，其他设备需使用知隙 0.9.6 或更高版本。';
    default:
      return '';
  }
}
export function storedWorkspace(w: Workspace): StoredWorkspace {
  const version = storageVersion(w.lessons);
  return version === 2 ? w : { ...w, version };
}
export function openStored(w: StoredWorkspace): Workspace {
  if (w.version !== 2 && w.version !== 3 && w.version !== 4 && w.version !== 5)
    throw Error('资料版本更新，请先升级客户端。');
  return { ...w, version: 2 };
}
export type FileSet = Map<string, Blob>;
export const blank = (): Workspace => ({
  version: 2,
  active: '',
  prefs: { ...defaults },
  lessons: [],
  events: [],
  journals: [],
});
export const uid = () => crypto.randomUUID();

export function newLesson(course: string, title: string, slides: Slide[], tone: Tone, date: string): Lesson {
  return {
    id: uid(),
    course,
    title,
    slides: slides.length ? slides : [{ title, text: '' }],
    tone,
    date,
    updated: Date.now(),
    pinned: false,
    terms: [],
    cues: [],
    duration: Math.max(60, slides.length * 60),
    anchors: {},
    peaks: [],
    page: 0,
    pos: 0,
    notes: [],
    history: [],
    cards: [],
    attempts: [],
    files: [],
  };
}
export function newAttachment(file: Blob, name: string, kind: Attachment['kind']): Attachment {
  return { id: uid(), kind, name, size: file.size, type: file.type };
}
// Importing a single lecture often gives the course and session the
// same name. Keep both fields intact; only omit repetition in the UI.
export const courseLabel = (l: Lesson) => (l.course.trim() === l.title.trim() ? '' : l.course);
export const titleOf = (l: Lesson) => (courseLabel(l) ? l.course + ' · ' + l.title : l.title);
export const current = (w: Workspace) => w.lessons.find((l) => l.id === w.active) ?? w.lessons[0];
export const findLesson = (w: Workspace, id: string) => {
  const l = w.lessons.find((l) => l.id === id);
  if (!l) throw new Error('没有找到这节课，可能已被删除。');
  return l;
};
export const isDemoAudio = (l: Lesson) => l.sample === 'sql' && l.audio === 'demo';
export const isImage = (n: Note) => n.type === 'photo' || n.type === 'ink';
export const noteLabels: Record<Note['type'], string> = {
  note: '笔记',
  photo: '课堂照片',
  ink: '手写',
  ai: '补记',
  question: '疑问',
  quote: '摘录',
  recall: '回忆',
};
export const typeTone: Record<Activity['kind'], Tone> = {
  课程: 'iris',
  考试: 'rose',
  实验: 'jade',
  作业: 'peach',
  复习: 'sky',
  其他: 'indigo',
};

// Validate *before* adding a transferred file to the local vault. References
// never reach the file system and are regenerated when making another copy.
export function parsePackage(value: unknown): Workspace {
  return checkWorkspace(value, false);
}
// A private recovery snapshot may refer to an interrupted recording still
// owned by this Android installation. A transferable package never can.
export function parsePhoneSnapshot(value: unknown): Workspace {
  return checkWorkspace(value, true);
}
function checkWorkspace(value: unknown, local: boolean): Workspace {
  const parsed = persistedSchema.safeParse(value);
  if (!parsed.success) throw new Error('内容或版本不兼容，请在原设备重新导出学习包。');
  const w = openStored(parsed.data);
  const seen = new Set<string>();
  const unique = (id: string) => {
    if (seen.has(id)) throw new Error('包内标识重复，无法安全合并。');
    seen.add(id);
  };
  for (const l of w.lessons) {
    unique(l.id);
    const n = l.slides.length;
    const keys = [...l.files, ...l.notes, ...l.history, ...l.cards, ...l.attempts];
    keys.forEach((x) => unique(x.id));
    const known = new Set(l.files.map((f) => f.id));
    const audio = new Set(l.files.filter((f) => f.kind === 'audio').map((f) => f.id));
    if (l.sample === 'sql') audio.add('demo');
    for (const c of l.cards) {
      const v = c.voice;
      if (
        v &&
        (c.figure ||
          c.topic ||
          c.derived ||
          c.time !== v.from / 10 ||
          (v.audio && (!audio.has(v.audio) || (v.audio === l.audio && v.to / 10 > l.duration))))
      )
        throw Error('原声卡的音轨或选段范围不正确。');
    }
    if (l.cards.some((c) => c.figure && (!l.deck || !!c.topic || !!c.derived)))
      throw Error('图像复习卡缺少对应的原始页面。');
    if (l.notes.some((item) => item.response && item.type !== 'recall'))
      throw Error('个人作答的笔记类型不正确。');
    if (l.notes.some((item) => item.board !== undefined && (item.type !== 'photo' || !item.file)))
      throw Error('板面选区缺少对应的照片。');
    for (const [page, items] of Object.entries(l.masks ?? {})) {
      if (!l.deck || +page >= n) throw Error('挖空标记没有对应的原始页面。');
      items.forEach((m) => unique(m.id));
    }
    if (
      (l.audio && !isDemoAudio(l) && !known.has(l.audio)) ||
      (l.deck && !known.has(l.deck)) ||
      l.notes.some((x) => x.file && !known.has(x.file))
    )
      throw new Error('课件或附件引用缺失。');
    if (
      l.duration <= 0 ||
      l.pos > l.duration ||
      [l, ...l.cards, ...l.attempts, ...l.history].some((x) => x.page >= n) ||
      l.notes.some((x) => x.time > l.duration || (x.pinnedPage != null && x.pinnedPage >= n))
    )
      throw new Error('资料位置不在课件或录音范围内。');
    let last = -1;
    for (const [p, t] of Object.entries(l.anchors)) {
      if (+p >= n || t <= last || t >= l.duration) throw new Error('学习包中的页码与时间冲突。');
      last = t;
    }
    if (l.projection) {
      if (!l.audio || last !== -1) throw Error('翻页轨迹应对应一段独立的录音。');
      checkVisits(l.projection, n, l.duration);
    }
    if (
      l.cues.some(
        (c, i) => c.end < c.start || c.start >= l.duration || (i > 0 && l.cues[i - 1].start > c.start),
      )
    )
      throw new Error('转写时间顺序有误。');
    const nodes = new Set<string>();
    for (const h of l.history) {
      if (h.parentId && !nodes.has(h.parentId)) throw new Error('对话分支缺少上文。');
      nodes.add(h.id);
    }
  }
  w.events.forEach((e) => {
    unique(e.id);
    if (e.date + 'T' + e.time >= (e.endDate || e.date) + 'T' + e.end) throw new Error('日程的结束时间有误。');
  });
  if (w.pending) {
    if (!local) throw new Error('请结束录音后重新导出。');
    const take = w.pending;
    if (take.platform !== 'android' || !w.lessons.some((l) => l.id === take.lesson))
      throw Error('待保存的录音没有对应课堂。');
  }
  return w;
}
