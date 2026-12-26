import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { readLegacy } from '../studio/src/legacy/index.ts';
import { blank, isDemoAudio, parsePackage } from '../studio/src/core/model.ts';
import { mergeWorkspace, pack, unpack } from '../studio/src/core/handoff.ts';

// Load the very same scripts used by file://.../index.html, including its
// actual default workspace, timeline and exporter. No browser profile/IDB.
const old = createContext({ Blob, File, TextEncoder, TextDecoder, structuredClone, crypto });
old.window = old;
for (const name of ['sample.js', 'lecture.js', 'core.js', 'legacy-export.js']) {
  runInContext(readFileSync(new URL('../' + name, import.meta.url), 'utf8'), old, { filename: name });
}
const initial = () => structuredClone(runInContext('initial()', old));
const day = '2026-12-07';
async function fixture() {
  const state = initial();
  const blobs = new Map<string, Blob>([
    ['deck', new File(['# 进程\n调度\n---\n# 进程同步\n信号量'], '进程.md', { type: 'text/markdown' })],
    [
      'recording',
      new Blob([new Uint8Array([0, 253, 255, 0, 7, 142, 104])], { type: 'audio/webm;codecs=opus' }),
    ],
    ['subtitles', new File(['00:01:03.000 --> 00:01:04.000\n信号量\n'], '字幕.vtt', { type: 'text/vtt' })],
    ['photo', new File([new Uint8Array([0, 255, 15, 21, 0, 162])], '白板.jpg', { type: 'image/jpeg' })],
    ['reference', new File(['备忘：下周讨论'], '课堂资料.txt', { type: 'text/plain' })],
  ]);
  const deck = await old.MGLecture.readDeck(blobs.get('deck'));
  const turn = {
    day,
    createdAt: day + 'T01:23:00.000Z',
    page: 1,
    time: 67.625,
    mode: '离线导学 · 推导 · 详细',
  };
  const lesson = {
    id: 'systems',
    title: '进程同步',
    course: '操作系统',
    date: day,
    page: 1,
    pos: 67.625,
    duration: 119.375,
    anchors: { 0: 0, 1: 61.75 },
    audio: 'recording',
    slides: structuredClone(deck.slides),
    terms: [{ term: 'P', definition: '等待' }],
    cues: [{ start: 63, end: 64, text: '信号量' }],
    files: [
      { id: 'deck', name: '进程.md' },
      { id: 'recording', name: '课堂录音.webm' },
      { id: 'subtitles', name: '字幕.vtt' },
      { id: 'reference', name: '课堂资料.txt' },
    ],
    notes: [
      { id: 'annotation', type: 'note', text: '生产者和消费者\n需要两个信号量', created: day, time: 59.7 },
      { id: 'board', type: 'photo', text: '记住这张板书', created: day, time: 61.75, file: 'photo' },
      { id: 'supplement', type: 'ai', text: '补记：先申请资源', created: day, time: 64 },
      { id: 'excerpt', type: 'answer', text: 'Q\nA', created: day, time: 119.375 },
    ],
    history: [
      { ...turn, id: 'root', parentId: null, question: '什么是 P？', answer: '等待' },
      { ...turn, id: 'left', parentId: 'root', question: '为什么会阻塞？', answer: '资源不足' },
      { ...turn, id: 'right', parentId: 'root', question: 'V 呢？', answer: '释放' },
    ],
    attempts: [
      { page: 1, day, correct: false, error: '回忆不完整：进程同步', self: true },
      { page: 1, day, correct: true, error: '' },
    ],
  };
  state.current = lesson.id;
  state.lessons.unshift(lesson);
  state.profile = { level: '进阶', style: '推导', depth: '详细', adaptive: false, model: '旧设备的模型' };
  state.events.push(
    {
      id: 'review',
      date: day,
      title: '复习同步',
      kind: '复习',
      time: '22:00',
      endDate: '',
      end: '22:40',
      course: lesson.course,
      lesson: lesson.id,
      page: 1,
    },
    {
      id: '教学平台/实验:二',
      date: day,
      title: '交报告',
      kind: '其他',
      taskKind: '作业',
      time: '23:00',
      endDate: '2026-12-08',
      end: '00:30',
      course: '',
      lesson: '',
      location: '明德楼',
      detail: '附源代码',
      completed: true,
    },
  );
  state.reports[day + '-' + lesson.id] = {
    date: day,
    lesson: lesson.id,
    course: lesson.course,
    mode: '离线导学',
    text: '今日学习进程同步。\n明天上机。',
  };
  return { state, lesson, blobs };
}

async function encode(state: unknown, blobs = new Map<string, Blob>()) {
  const data = await old.MGLegacy.build(state, async (key: string) => blobs.get(key));
  return new File([data], '旧版资料.mglegacy');
}
async function editIndex(file: File, mutate: (index: any) => void) {
  const prefix = 'MINDGAP/LEGACY/1\n';
  const offset = prefix.length + 4;
  const n = new DataView(await file.slice(prefix.length, offset).arrayBuffer()).getUint32(0, true);
  const obj = JSON.parse(await file.slice(offset, offset + n).text());
  mutate(obj);
  const body = JSON.stringify(obj);
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, new Blob([body]).size, true);
  return new File([prefix, size, body, file.slice(offset + n)], file.name);
}

test('默认示例单独保留；示例课堂中后来添加的个人记录仍是个人记录', async () => {
  const source = initial();
  source.lessons[0].notes.push({ id: 'mine', time: 3, created: day, type: 'note', text: '对我有用' });
  const { incoming, files, scope } = await readLegacy(await encode(source));
  const [l] = incoming.lessons;
  assert.equal(scope, 'lesson');
  assert.equal(incoming.active, l.id);
  assert.equal(isDemoAudio(l), true);
  assert.equal(l.history[1].parentId, l.history[0].id);
  assert.equal(l.history[2].parentId, l.history[0].id);
  assert.equal(l.notes[0].sample, true);
  assert.equal(l.notes.at(-1)?.sample, undefined);
  assert.match(await files.get(l.notes[2].file!)!.text(), /板书示意/);
  assert.deepEqual(
    incoming.events.map((e) => [e.lesson, e.sample]),
    source.events.map(() => [l.id, true]),
  );
});

test('整包往返：原件字节、跨页笔记、问答分支、自测、复习页码、跨午夜作业和日报', async () => {
  const { state, lesson, blobs } = await fixture();
  const before = structuredClone(state);
  const progress: number[] = [];
  const encoded = await encode(state, blobs);
  assert.deepEqual(state, before);
  const packet = await readLegacy(encoded, { onProgress: (p) => progress.push(p) });
  const { incoming, files, warnings } = packet;
  assert.equal(progress.at(0), 0);
  assert.equal(progress.at(-1), 1);
  assert.deepEqual(
    progress,
    [...progress].sort((a, b) => a - b),
  );
  const l = incoming.lessons[0];
  assert.equal(incoming.active, l.id);
  assert.equal(l.pos, lesson.pos);
  assert.equal(l.duration, lesson.duration);
  assert.deepEqual(l.anchors, lesson.anchors);
  assert.deepEqual(l.slides, lesson.slides);
  assert.deepEqual(l.terms, lesson.terms);
  assert.deepEqual(l.cues, [{ ...lesson.cues[0], origin: 'import' }]);
  assert.equal(l.files.find((f) => f.kind === 'deck')?.id, l.deck);
  assert.equal(l.files.find((f) => f.kind === 'audio')?.id, l.audio);
  assert.equal(l.files.find((f) => f.kind === 'photo')?.id, l.notes[1].file);
  assert.equal(l.files.find((f) => f.kind === 'caption')?.name, '字幕.vtt');
  assert.deepEqual(
    l.notes.map((n) => n.type),
    ['note', 'photo', 'ai', 'quote'],
  );
  assert.deepEqual(
    l.notes.map((n) => n.pinnedPage),
    [0, 1, 1, 1],
  );
  assert.deepEqual(
    l.notes.map((n) => [n.time, n.text, n.created]),
    lesson.notes.map((n) => [n.time, n.text, n.created]),
  );
  assert.deepEqual(
    l.history.map((h) => h.parentId),
    [null, l.history[0].id, l.history[0].id],
  );
  for (const [i, t] of l.history.entries()) {
    const { id, parentId, refs, ...rest } = t;
    assert.deepEqual(
      { ...rest, id: lesson.history[i].id, parentId: lesson.history[i].parentId },
      lesson.history[i],
    );
    assert.deepEqual(refs, []);
  }
  assert.equal(l.cards.length, 1);
  assert.equal(l.cards[0].archived, true);
  assert.deepEqual(
    l.attempts.map((a) => [a.card, a.self, a.correct, a.error, a.prompt]),
    [
      [l.cards[0].id, true, false, lesson.attempts[0].error, ''],
      [l.cards[0].id, false, true, '', ''],
    ],
  );
  for (const [key, blob] of blobs) {
    const name = lesson.files.find((f) => f.id === key)?.name || '白板.jpg';
    const entry = l.files.find((f) => f.name === name)!;
    assert.equal(entry.type, blob.type);
    assert.deepEqual(await files.get(entry.id)!.bytes(), await blob.bytes());
  }
  assert.equal(files.size, incoming.lessons.flatMap((l) => l.files).length);
  const report = l.files.find((f) => f.name === '旧版日报-' + day + '.md')!;
  assert.match(await files.get(report.id)!.text(), /操作系统\n\n离线导学\n\n今日学习进程同步。\n明天上机。/);
  assert.ok(warnings.some((w) => w.includes('日报')));
  const [review, homework] = incoming.events.slice(-2);
  assert.deepEqual([review.page, review.lesson, review.endDate], [1, l.id, undefined]);
  assert.deepEqual(
    [
      homework.externalId,
      homework.date,
      homework.endDate,
      homework.kind,
      homework.completed,
      homework.detail,
      homework.lesson,
    ],
    ['教学平台/实验:二', day, '2026-12-08', '作业', true, '附源代码', undefined],
  );
  assert.equal(incoming.prefs.model, '');
  const zip = await pack(
    incoming,
    async (k) => files.get(k)!,
    '',
    () => {},
    undefined,
    'lesson',
  );
  const restored = await unpack(new File([zip], '课程.mgpack'), '', () => {});
  assert.deepEqual(restored.incoming, JSON.parse(JSON.stringify(incoming)));
  assert.deepEqual(await restored.files.get(l.audio!)!.bytes(), await blobs.get('recording')!.bytes());
});

test('只允许追加或另存副本；重复追加不复制照片、分支、日程或原件，不覆盖当前学习画像', async () => {
  const { state, blobs } = await fixture();
  const local = blank();
  local.prefs.name = '保留新名字';
  const packet = await readLegacy(await encode(state, blobs));
  assert.throws(() => mergeWorkspace(local, packet, 'restore'), /完整备份/);
  const { workspace } = mergeWorkspace(local, packet, 'append');
  assert.deepEqual(workspace.prefs, local.prefs);
  assert.equal(local.lessons.length, 0);
  const repeat = mergeWorkspace(workspace, await readLegacy(await encode(state, blobs)), 'append');
  assert.deepEqual(repeat.workspace, workspace);
  assert.equal(repeat.files.size, 0);
  const copy = mergeWorkspace(workspace, packet, 'copy');
  parsePackage(copy.workspace);
  const l = copy.workspace.lessons[2];
  assert.notEqual(l.id, workspace.lessons[0].id);
  assert.deepEqual(await copy.files.get(l.notes[1].file!)!.bytes(), await blobs.get('photo')!.bytes());
  assert.equal(l.history[2].parentId, l.history[0].id);
  assert.equal(copy.workspace.events.at(-2)?.lesson, l.id);
});

test('录制中一次计时器刷新内快速翻多页，归档所有原时间，并以最后一页为准', async () => {
  const { state, lesson, blobs } = await fixture();
  lesson.anchors[0] = lesson.anchors[1];
  const { incoming, files, warnings } = await readLegacy(await encode(state, blobs));
  const [l] = incoming.lessons;
  assert.deepEqual(l.anchors, { 1: 61.75 });
  assert.equal(l.notes[1].pinnedPage, 1);
  const marks = l.files.find((f) => f.name === '旧版翻页时间.txt')!;
  assert.equal(await files.get(marks.id)!.text(), 'P1：61.75 秒\nP2：61.75 秒');
  assert.ok(warnings.some((w) => w.includes('同秒翻页')));
});

test('缺失二进制、截断、尾随内容、版本冲突和断裂分支均不返回半份可导入结果', async () => {
  const { state, blobs } = await fixture();
  const valid = await encode(state, blobs);
  blobs.delete('photo');
  await assert.rejects(encode(state, blobs), /未找到.*照片/);
  await assert.rejects(readLegacy(new File(['NOT MINDGAP'], 'a.mglegacy')), /不是/);
  await assert.rejects(readLegacy(new File([valid.slice(0, -1)], valid.name)), /截断/);
  await assert.rejects(readLegacy(new File([valid, 'x'], valid.name)), /未登记/);
  await assert.rejects(readLegacy(await editIndex(valid, (d) => (d.state.version = 2))), /不兼容/);
  await assert.rejects(
    readLegacy(await editIndex(valid, (d) => (d.attachments[1].id = d.attachments[0].id))),
    /重复/,
  );
  await assert.rejects(
    readLegacy(await editIndex(valid, (d) => (d.state.lessons[0].notes[1].file = 'gone'))),
    /缺失/,
  );
  await assert.rejects(
    readLegacy(await editIndex(valid, (d) => (d.state.lessons[0].notes[1].legacyPage = 0))),
    /页码不符/,
  );
  await assert.rejects(
    readLegacy(await editIndex(valid, (d) => (d.state.lessons[0].history[2].parentId = 'gone'))),
    /上文/,
  );
  await assert.rejects(
    readLegacy(await editIndex(valid, (d) => (d.state.events[3].lesson = 'gone'))),
    /不存在/,
  );
  await assert.rejects(
    readLegacy(await editIndex(valid, (d) => (d.state.lessons[0].notes[3].id = 'board'))),
    /标识重复/,
  );
});

test('取消在目录读取前和转换中生效', async () => {
  const file = await encode(initial());
  await assert.rejects(readLegacy(file, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  const controller = new AbortController();
  await assert.rejects(
    readLegacy(file, {
      signal: controller.signal,
      onProgress: (p) => {
        if (p > 0.25) controller.abort();
      },
    }),
    { name: 'AbortError' },
  );
});
