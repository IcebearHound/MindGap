import {
  blank,
  colors,
  parsePackage,
  uid,
  type Activity,
  type Attachment,
  type Lesson,
  type Workspace,
} from '../core/model.ts';
import { openLegacy, type LegacyEvent, type LegacyLesson, type Progress } from './format.ts';

type Options = { onProgress?: Progress; signal?: AbortSignal };
type Transfer = { incoming: Workspace; files: Map<string, Blob>; scope: 'lesson'; warnings: string[] };
type Originals = Awaited<ReturnType<typeof openLegacy>>['originals'];
type Warn = (message: string) => void;

const lessonId = (id: string) => 'v1-lesson-' + id;
const turnId = (id: string) => 'v1-turn-' + id;
const fileId = (id: string) => 'v1-file-' + id;
const dayStamp = (day: string) => Date.parse(day + 'T00:00:00Z');

// The v1 demo's board was HTML, not a stored photo. Reproduce its labels as a
// dedicated static attachment instead of claiming a student's image was lost.
function board() {
  return new Blob(
    [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 350" width="640" height="350">',
      '<rect width="640" height="350" fill="#193e39"/><g fill="#fff" font-family="sans-serif" text-anchor="middle">',
      '<text x="320" y="52" font-size="24">板书示意</text><text x="320" y="135" font-size="52">DB01　 DB01</text>',
      '<text x="320" y="208" font-size="48">↘　　 ↙</text><text x="320" y="295" font-size="52">1 门课</text></g></svg>',
    ],
    { type: 'image/svg+xml' },
  );
}

function convertLesson(
  old: LegacyLesson,
  index: number,
  originals: Originals,
  files: Map<string, Blob>,
  warn: Warn,
): Lesson {
  if (
    old.pageStarts.length !== old.slides.length ||
    old.pageStarts.some((t, i) => t > old.duration || (i > 0 && t < old.pageStarts[i - 1]))
  )
    throw Error('旧版课件页码与时间轴不一致。');
  if (old.pos > old.duration) warn('旧版播放位置超出课堂时长，已定位到结尾。');
  const demo = old.id === 'demo';
  const lesson: Lesson = {
    id: lessonId(old.id),
    course: old.course,
    title: old.title,
    date: old.date,
    tone: colors[index % colors.length],
    updated: dayStamp(old.date),
    slides: old.slides,
    cues: old.cues.map((c) => ({ ...c, origin: 'import' })),
    terms: old.terms,
    duration: old.duration,
    page: old.page,
    pos: Math.min(old.pos, old.duration),
    peaks: [],
    anchors: {},
    pinned: false,
    files: [],
    notes: [],
    history: [],
    cards: [],
    attempts: [],
    ...(demo ? { sample: 'sql' } : {}),
  };
  function attach(id: string, name: string, kind: Attachment['kind'], blob: Blob) {
    if (files.has(id)) throw Error('不同记录重复引用同一份旧版原件，请检查迁移文件。');
    files.set(id, blob);
    lesson.files.push({ id, name, kind, type: blob.type, size: blob.size });
    return id;
  }
  function take(key: string, kind: Attachment['kind']) {
    const original = originals.get(key);
    if (!original) throw Error('“' + old.title + '”的录音、照片或附件缺失，未导入。');
    originals.delete(key);
    return attach(fileId(key), original.name, kind, original.blob);
  }
  // v1's recorder marked page turns on a 200 ms timer. If several turns
  // shared a timestamp, v1 pageAt chose the last one. Keep that convention
  // and preserve every mark as a readable file when the v2 timeline cannot.
  const anchors = Object.entries(old.anchors);
  for (const [i, [page, t]] of anchors.entries()) {
    if (old.pageStarts[+page] !== t) throw Error('旧版页码锚点与时间轴不符。');
    if (t !== anchors[i + 1]?.[1] && t < old.duration) lesson.anchors[page] = t;
  }
  if (Object.keys(lesson.anchors).length !== anchors.length) {
    const marks = anchors.map(([page, t]) => 'P' + (+page + 1) + '：' + t + ' 秒').join('\n');
    attach('v1-marks-' + old.id, '旧版翻页时间.txt', 'file', new Blob([marks], { type: 'text/plain' }));
    warn('同秒翻页按最后一页定位，结尾处不再设起点。原始锚点已存入“旧版翻页时间.txt”。');
  }
  // Only imported v1 slide decks have per-page source labels. A reference
  // file added later to a manually typed lesson must not replace its text.
  for (const [i, source] of old.files.entries()) {
    const deck = i === 0 && old.slides.every((s) => s.source) && /\.(pptx|lens|txt|md)$/i.test(source.name);
    const kind =
      source.id === old.audio
        ? 'audio'
        : deck
          ? 'deck'
          : /\.(srt|vtt)$/i.test(source.name)
            ? 'caption'
            : 'file';
    const id = take(source.id, kind);
    if (kind === 'deck') lesson.deck = id;
    if (kind === 'audio') lesson.audio = id;
  }
  if (old.audio && !lesson.audio) {
    if (demo && old.audio === 'demo') {
      lesson.audio = 'demo';
      warn('旧版示例课堂单独保留，以免覆盖其中的个人记录。');
    } else lesson.audio = take(old.audio, 'audio');
  }
  for (const note of old.notes) {
    const p = note.legacyPage;
    if (
      p >= old.pageStarts.length ||
      (p > 0 && old.pageStarts[p] > note.time) ||
      old.pageStarts[p + 1] <= note.time
    )
      throw Error('旧版笔记的时间与页码不符，未导入。');
    const created = note.created || old.date;
    let file: string | undefined;
    if (note.file) file = take(note.file, 'photo');
    else if (demo && note.sketch) file = attach('v1-board-' + note.id, '旧版板书示意.svg', 'photo', board());
    else if (note.type === 'photo') throw Error('照片笔记缺少原件，未导入。');
    lesson.notes.push({
      id: 'v1-note-' + note.id,
      type: note.type === 'answer' ? 'quote' : note.type,
      text: note.text,
      created,
      updated: dayStamp(created),
      time: note.time,
      pinnedPage: note.legacyPage,
      star: false,
      ...(file ? { file } : {}),
      ...(demo && !note.created ? { sample: true } : {}),
    });
  }
  for (const turn of old.history) {
    lesson.history.push({
      ...turn,
      id: turnId(turn.id),
      parentId: turn.parentId ? turnId(turn.parentId) : null,
      day: turn.day || old.date,
      createdAt: turn.createdAt || '',
      refs: [],
      ...(demo && !turn.day ? { sample: true } : {}),
    });
  }

  // v1 only retained an outcome per attempt. Archive by source page, leaving
  // unavailable answers empty and never scheduling these as new review cards.
  const archived = new Set<string>();
  for (const [i, item] of old.attempts.entries()) {
    const slide = old.slides[item.page];
    if (!slide) throw Error('旧版自测记录的页码无效。');
    const card = 'v1-card-' + old.id + '-' + item.page;
    const question =
      '旧版' +
      (item.self ? '闭卷自评' : '自测') +
      ' · P' +
      (item.page + 1) +
      ' ' +
      slide.title.slice(0, 1900);
    if (!archived.has(card)) {
      archived.add(card);
      lesson.cards.push({
        id: card,
        question,
        answer: slide.text,
        page: item.page,
        time: old.pageStarts[item.page],
        due: item.day,
        created: item.day,
        archived: true,
        step: 0,
      });
    }
    lesson.attempts.push({
      id: 'v1-try-' + old.id + '-' + i,
      day: item.day,
      page: item.page,
      card,
      correct: item.correct,
      self: !!item.self,
      error: item.error,
      hint: false,
      question,
      prompt: '',
      answer: item.error,
      answerAt: dayStamp(item.day),
    });
  }
  if (archived.size) warn('旧版自测按页归档，卡片附原课件内容。保留日期、结果和原有错因，不补写缺失的作答。');
  return lesson;
}

function convertEvent(item: LegacyEvent, lessons: Map<string, Lesson>, warn: Warn): Activity {
  const lesson = item.lesson ? lessons.get(lessonId(item.lesson)) : undefined;
  if ((item.lesson && !lesson) || (item.page != null && (!lesson || item.page >= lesson.slides.length)))
    throw Error('日程“' + item.title + '”引用的课堂或页码不存在。');
  let location = item.location || '',
    detail = item.detail || '';
  if (location.length > 2000) {
    detail = '原地点：' + location + '\n' + detail;
    location = location.slice(0, 1999) + '…';
    warn('过长的地点已完整保留在日程备注中。');
  }
  let id = 'v1-event-' + item.id;
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(id)) {
    const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(item.id)))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '');
    id = 'v1-source-' + encoded;
    if (id.length > 160) {
      id = uid();
      warn('部分外部日程的原标识过长，已保留在 externalId，再次导入时请核对重复项。');
    }
  }
  return {
    ...item,
    id,
    externalId: item.id,
    kind: item.taskKind === '作业' ? '作业' : item.kind,
    lesson: lesson?.id,
    endDate: item.endDate || undefined,
    location,
    detail,
  };
}

/** Read a user-selected transfer only. Never open either application's database. */
export async function readLegacy(file: File, options: Options = {}): Promise<Transfer> {
  const { signal, onProgress = () => {} } = options;
  signal?.throwIfAborted();
  onProgress(0, '读取旧版资料目录');
  const { state, originals } = await openLegacy(file, onProgress, signal);
  const incoming = blank();
  incoming.active = lessonId(state.current);
  incoming.prefs = { ...incoming.prefs, ...state.profile };
  const files = new Map<string, Blob>();
  const warnings = new Set<string>();
  const warn: Warn = (message) => {
    warnings.add(message);
  };
  const lessons = new Map<string, Lesson>();
  for (const [i, row] of state.lessons.entries()) {
    signal?.throwIfAborted();
    const lesson = convertLesson(row, i, originals, files, warn);
    lessons.set(lesson.id, lesson);
    incoming.lessons.push(lesson);
    onProgress(
      0.25 + (0.6 * (i + 1)) / state.lessons.length,
      '转换课堂 ' + (i + 1) + ' / ' + state.lessons.length,
    );
  }
  signal?.throwIfAborted();
  if (originals.size) throw Error('存在未关联的旧版附件，未导入。');
  if (!lessons.has(incoming.active)) throw Error('未找到旧版正在学习的课堂。');
  incoming.events = state.events.map((item) => convertEvent(item, lessons, warn));

  for (const report of Object.values(state.reports)) {
    const lesson = lessons.get(lessonId(report.lesson));
    if (!lesson) throw Error('旧版日报对应的课堂不存在。');
    const id = 'v1-report-' + report.lesson + '-' + report.date;
    if (files.has(id)) throw Error('旧版同日同课存在重复日报。');
    const blob = new Blob(
      ['# ' + report.date + ' · ' + report.course + '\n\n' + report.mode + '\n\n' + report.text],
      { type: 'text/markdown' },
    );
    files.set(id, blob);
    lesson.files.push({
      id,
      name: '旧版日报-' + report.date + '.md',
      kind: 'file',
      type: blob.type,
      size: blob.size,
    });
    warn('已保存的旧版日报按日期放在对应课堂的文件中。');
  }
  warn('只合并学习资料，保留新版学习画像和提醒设置。');
  onProgress(0.92, '核对课件、分支、笔记和日程引用');
  signal?.throwIfAborted();
  const validated = parsePackage(incoming);
  onProgress(1, '资料已就绪，请确认导入范围');
  signal?.throwIfAborted();
  return { incoming: validated, files, scope: 'lesson', warnings: [...warnings] };
}
