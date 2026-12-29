import test from 'node:test';
import assert from 'node:assert/strict';
import { newLesson, type Note, type Lesson, workspaceSchema, blank } from '../studio/src/core/model.ts';
import {
  activeLine,
  boundsOf,
  moveEdge,
  selectCut,
  keyOf,
  linkedRecall,
  nextSession,
  passage,
  promptFor,
  saveReflection,
  sessionViews,
  stops,
} from '../studio/src/rewind/session.ts';

test('手动选段向内取整，起止至少相隔 0.4 秒，拖动和键盘走到两端也不会跨页', () => {
  const b = boundsOf({ start: 45.546, end: 60.84 });
  assert.deepEqual(b, { from: 456, to: 608 });
  assert.deepEqual(selectCut(b, 45.546), { from: 456, to: 496 });
  assert.deepEqual(selectCut(b, 60.84), { from: 598, to: 608 });
  assert.equal(selectCut({ from: 10, to: 13 }, 1), undefined);
  const cut = selectCut(b, 48)!;
  assert.deepEqual(moveEdge(b, cut, 'from', 1000), { from: 516, to: 520 });
  assert.deepEqual(moveEdge(b, cut, 'to', 0), { from: 480, to: 484 });
  assert.deepEqual(moveEdge(b, cut, 'from', 10), { from: 456, to: 520 });
  assert.deepEqual(moveEdge(b, cut, 'to', 1000), { from: 480, to: 608 });
});

function marker(id: string, time: number, updated = 0): Note {
  return { id, time, type: 'question', text: '没跟上：图层', created: '2026-12-01', updated, star: false };
}
function lesson(...notes: Note[]): Lesson {
  const slides = ['图层', '视图'].map((title) => ({ title, text: '' }));
  return {
    ...newLesson('制图', '课堂', slides, 'iris', '2026-12-01'),
    notes,
    duration: 68,
    audio: 'file',
    projection: [
      { page: 0, start: 0 },
      { page: 1, start: 20 },
      { page: 0, start: 42.25 },
    ],
  };
}

test('复盘只在纯示例库使用示例，自己的标记即使落在示例课里也优先', () => {
  const first = lesson({ ...marker('demo', 10, 1222), sample: true });
  first.sample = 'sql';
  assert.deepEqual(nextSession([first]), { count: 1, sample: true });
  assert.deepEqual(nextSession([first, lesson()]), { count: 0, sample: false });
  first.notes.push(
    marker('mine', 7, 15),
    { ...marker('solved', 4), solved: true },
    { ...marker('book', 9), type: 'note' },
  );
  assert.deepEqual(nextSession([first]), { count: 1, sample: false });
  assert.deepEqual(stops([first], false), [{ lesson: first.id, note: 'mine' }]);
  assert.deepEqual(stops([first], true), [{ lesson: first.id, note: 'demo' }]);
  assert.deepEqual(nextSession([]), { count: 0, sample: false });
});

test('卡组内复盘从当前疑问开始，其他卡组和同名笔记不混入', () => {
  const a = lesson(marker('same', 7), marker('a', 3));
  const b = lesson(marker('same', 4));
  const scope = [
    { lesson: a.id, note: 'same' },
    { lesson: a.id, note: 'a' },
  ];
  assert.deepEqual(stops([a, b], false, scope[0], scope), scope);
  assert.deepEqual(stops([a, b], false, scope[0], []), []);
});

test('最近更新的课堂优先，同课按时间排序。指定问题开始后不会因解决、删除或新建而错位', () => {
  const a = lesson(marker('a', 18, 12), marker('same', 1, 10));
  const b = lesson(marker('same', 41, 4), marker('b', 0, 13));
  const snapshot = structuredClone([a, b]);
  const expected = [
    { lesson: b.id, note: 'b' },
    { lesson: b.id, note: 'same' },
    { lesson: a.id, note: 'same' },
    { lesson: a.id, note: 'a' },
  ];
  assert.deepEqual(stops([a, b], false), expected);
  const order = stops([a, b], false, expected[2]);
  assert.deepEqual(order, [...expected.slice(2), ...expected.slice(0, 2)]);
  assert.deepEqual([a, b], snapshot);
  a.notes[1].solved = true;
  b.notes[1].type = 'note';
  b.notes.push(marker('new', 12, 100));
  assert.deepEqual(
    sessionViews([a, b], order, false).map(({ l, n }) => keyOf({ lesson: l.id, note: n.id })),
    [expected[2], expected[3], expected[1]].map(keyOf),
  );
  a.notes = [];
  b.notes[0].sample = true;
  assert.deepEqual(sessionViews([a, b], order, false), []);
});

test('回放尊重回翻边界，时间轴与固定页分开。片段从完整上句开始，优先听完尾句', () => {
  const n = { ...marker('m', 52), pinnedPage: 1 };
  const l = lesson(n);
  l.cues = [
    { start: 41, end: 43, text: '承接上页' },
    { start: 44.5, end: 49, text: '完整前文' },
    { start: 50, end: 56, text: '原声' },
    { start: 63, end: 67, text: '整句尾巴' },
    { start: 68, end: 69, text: '不在本次' },
  ];
  const before = structuredClone(l);
  const clip = passage(l, n)!;
  assert.deepEqual([clip.page, clip.start, clip.mark, clip.end], [0, 44.5, 52, 67]);
  assert.deepEqual(
    clip.lines.map((x) => x.cue.text),
    ['完整前文', '原声', '整句尾巴'],
  );
  assert.equal(activeLine(clip.lines, 51.5), 1);
  assert.equal(activeLine(clip.lines, 56), -1);
  assert.deepEqual(l, before);
  const cut = passage(l, { ...n, time: 42.25 })!;
  assert.equal(cut.start, 42.25);
  assert.equal(cut.lines[0].start, 42.25);
  assert.equal(cut.lines[0].cue.start, 41);
  const prior = passage(l, { ...n, time: 42.2 })!;
  assert.equal(prior.end, 42.25);
  assert.equal(prior.lines[0].end, 42.25);
});

test('静音、重叠字幕、词尾、没有音轨或字幕都不会捏造当前句', () => {
  const n = marker('m', 5);
  const l = lesson(n);
  assert.deepEqual(passage(l, n), { start: 0, end: 17, lines: [], page: 0, mark: 5 });
  delete l.audio;
  assert.equal(passage(l, n), undefined);
  l.cues = [
    { start: 3, end: 8, text: '甲' },
    { start: 5, end: 7, text: '乙' },
    { start: 8, end: 20, text: ' ' },
    { start: 10, end: 10, text: '空' },
  ];
  const clip = passage(l, n)!;
  assert.equal(clip.lines.length, 2);
  assert.deepEqual(
    [2, 3, 5, 6, 7, 8].map((t) => activeLine(clip.lines, t)),
    [-1, 0, -1, -1, 0, -1],
  );
  assert.equal(passage(l, { ...n, time: l.duration })!.end, l.duration);
  assert.equal(passage(l, { ...n, time: 100 }), undefined);
  l.duration = 0;
  assert.equal(passage(l, { ...n, time: 0 }), undefined);
});

test('仅去掉自动生成的题头，补充疑问逐字保留', () => {
  const n = marker('m', 4);
  const l = lesson(n);
  assert.equal(promptFor(l, n), '图层');
  assert.equal(promptFor(l, { ...n, text: n.text + '\n为什么是两层？' }), '为什么是两层？');
  assert.equal(promptFor(l, { ...n, text: n.text + '的层级' }), '没跟上：图层的层级');
  assert.equal(promptFor(l, { ...n, pinnedPage: 1 }), n.text);
});

test('自述作为回忆另存，保留原问题和时间、页码、引用及播放进度，不擅自解决', () => {
  const n = { ...marker('m', 43), pinnedPage: 1 };
  const original = structuredClone(n);
  const l = lesson(n);
  const id = saveReflection(l, n, '  第一种说法  ');
  const first = linkedRecall(l, n)!;
  assert.equal(first.id, id);
  assert.equal(first.type, 'recall');
  assert.equal(first.pinnedPage, 1);
  assert.equal(first.time, 43);
  assert.equal(first.text, '第一种说法');
  assert.deepEqual(first.refs, [
    { kind: '笔记', lesson: l.id, note: n.id, page: 1, time: 43, label: '复盘时的疑问', quote: n.text },
  ]);
  assert.equal(saveReflection(l, n, '新的说法', first), id);
  assert.equal(first.text, '新的说法');
  assert.equal(l.notes.length, 2);
  assert.notEqual(saveReflection(l, n, '次日再试'), id);
  assert.equal(l.notes.length, 3);
  assert.deepEqual(n, original);
  assert.deepEqual([l.pos, l.page, l.attempts.length], [0, 0, 0]);
  const w = workspaceSchema.parse({ ...blank(), lessons: [l], active: l.id });
  assert.equal(w.lessons[0].notes[1].refs?.[0].note, n.id);
});

test('外部改动、引用已移除、空白和超长输入均不能覆盖已有记录', () => {
  const n = marker('m', 40);
  const l = lesson(n);
  saveReflection(l, n, '原稿');
  const first = linkedRecall(l, n)!;
  const old = structuredClone(first);
  first.text = '另一个窗口的编辑';
  assert.throws(() => saveReflection(l, n, '覆盖', old), /已变化/);
  first.refs = [];
  assert.throws(() => saveReflection(l, n, '覆盖', first), /已变化/);
  assert.throws(() => saveReflection(l, n, '  '));
  assert.throws(() => saveReflection(l, n, '长'.repeat(6001)));
  assert.equal(first.text, '另一个窗口的编辑');
  assert.equal(l.notes.length, 2);
});
