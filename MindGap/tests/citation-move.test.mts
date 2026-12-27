import assert from 'node:assert/strict';
import test from 'node:test';
import { blank, newLesson, type Note, type Source, type Turn } from '../studio/src/core/model.ts';
import { movedCitation, resolveCitation, reviewedReference } from '../studio/src/ui/citation.ts';
import { prepareResponse, suggestedSources, usableSource } from '../studio/src/ui/response.ts';

const quote = '观察叶片背面。';
const time = 21.342871;

function setup() {
  const l = newLesson(
    '记录',
    '现场练习',
    [
      { title: '准备', text: '' },
      { title: '操作', text: '' },
      { title: '分析', text: '' },
    ],
    'iris',
    '2026-12-23',
  );
  l.anchors = { 1: 21, 2: 60 };
  l.cues = [{ start: time, end: time + 2, text: '先' + quote, origin: 'asr' }];
  const cue: Source = { lesson: l.id, kind: '转写', page: 0, time, label: '原标签', quote };
  const n: Note = { id: 'm', type: 'note', time, text: quote, created: l.date, updated: 0, star: false };
  l.notes = [n];
  const note: Source = { ...cue, note: n.id, kind: '笔记' };
  return { l, cue, note, n };
}

test('另开当前页不修改旧答，不使旧依据重新可采纳；返题必须仍是原对象', () => {
  const { l, cue, note } = setup();
  const turn: Turn = {
    id: 'q',
    parentId: null,
    page: 0,
    time: 0,
    day: l.date,
    createdAt: l.date,
    question: '如何观察？',
    answer: '先看背面。',
    mode: '原文导学',
    refs: [cue, note],
  };
  l.history.push(turn);
  const w = blank();
  w.lessons.push(l);
  const original = structuredClone(l);
  const target = { lesson: l, turn };
  for (const ref of turn.refs) {
    assert.equal(resolveCitation(l, ref).state, 'unavailable');
    const option = movedCitation(l, ref)!;
    assert.deepEqual(option.source, { ...ref, page: 1 });
    assert.equal(option.result.match.quote, quote);
    assert.equal(reviewedReference(l, turn.refs, option.source), false);
    const current = option.open();
    assert.ok(reviewedReference(l, turn.refs, current));
    assert.equal(reviewedReference(l, [{ ...ref }], current), false);
    assert.equal(reviewedReference(l, turn.refs, { ...current }), false);
    assert.equal(reviewedReference(l, undefined, current), false);
    const changed = { ...l, anchors: { 1: 10, 2: 20 } };
    assert.equal(reviewedReference(changed, turn.refs, current), false);
    assert.equal(movedCitation(changed, current), undefined);
    assert.equal(resolveCitation(l, ref).state, 'unavailable');
    assert.equal(usableSource(l, ref), false);
    assert.throws(() => prepareResponse(w, target, '检查叶片。', [ref]), /依据已经变化/);
  }
  assert.deepEqual(suggestedSources(target), []);
  assert.deepEqual(l, original);
});

test('只允许原课、原页仍在、同一时间的逐字引文，不推断课件或空提示', () => {
  const { l, cue } = setup();
  for (const change of [
    { lesson: 'another' },
    { page: 1 },
    { page: 5 },
    { time: 21.342 },
    { time: NaN },
    { time: 181 },
    { quote: '' },
    { quote: '  ' },
    { quote: '观察叶片背面！' },
    { quote: '观察叶片 背面。' },
    { note: 'm' },
    { kind: '课件' },
    { kind: '词条' },
  ] satisfies Partial<Source>[]) {
    assert.equal(movedCitation(l, { ...cue, ...change }), undefined);
  }
  l.cues = [{ ...l.cues[0], start: time + 0.00001 }];
  assert.equal(movedCitation(l, cue), undefined);
  l.cues = [];
  assert.equal(movedCitation(l, cue), undefined);
});

test('重叠说话、相同起点或重叠字串不提供新页入口；不借用邻句', () => {
  const { l, cue } = setup();
  const row = l.cues[0];
  for (const cues of [
    [row, { ...row, text: '另一人' }],
    [{ ...row, start: 20, end: 22 }, row],
    [{ ...row, text: quote + quote }],
    [
      { ...row, text: '已校订' },
      { ...row, start: time + 1 },
    ],
  ])
    assert.equal(movedCitation({ ...l, cues }, cue), undefined);
  l.cues = [{ ...row, text: '甲甲甲' }];
  assert.equal(movedCitation(l, { ...cue, quote: '甲甲' }), undefined);
  l.cues = [{ ...row, start: 20, end: time }, row, { ...row, start: time + 3, end: time + 5 }];
  assert.equal(movedCitation(l, cue)?.source.page, 1);
});

test('笔记、批注、照片仍按时间归页；拒绝改时、换类型、重复 ID、锁页和跨字段拼接', () => {
  const { l, note, n } = setup();
  for (const change of [
    { time: time + 0.00001 },
    { id: 'other' },
    { type: 'ink' },
    { pinnedPage: 0 },
    { pinnedPage: 1 },
    { pinnedPage: 2 },
    { text: '已校订' },
    { text: '观察', ocr: '叶片背面。' },
  ] satisfies Partial<Note>[]) {
    assert.equal(movedCitation({ ...l, notes: [{ ...n, ...change }] }, note), undefined);
  }
  assert.equal(movedCitation({ ...l, notes: [n, { ...n }] }, note), undefined);
  assert.equal(movedCitation({ ...l, notes: [] }, note), undefined);
  const current = movedCitation(l, note)!.open();
  n.pinnedPage = 1;
  assert.equal(reviewedReference(l, [note], current), false);
  delete n.pinnedPage;
  n.type = 'ink';
  assert.equal(movedCitation(l, { ...note, kind: '批注' })?.result.label, '批注');
  n.type = 'photo';
  const photo: Source = { ...note, kind: '照片' };
  n.ocr = quote;
  assert.equal(movedCitation(l, photo), undefined);
  n.text = '手写记录';
  assert.equal(movedCitation(l, photo)?.result.label, '图片识别文字');
});

test('实际回讲仍按句首找当前页，包括第一页，不要求有录音', () => {
  const { l, cue } = setup();
  l.projection = [
    { page: 0, start: 0 },
    { page: 2, start: 10 },
    { page: 0, start: time },
  ];
  const current = movedCitation(l, { ...cue, page: 2 });
  assert.equal(current?.source.page, 0);
  assert.equal(current?.source.time, time);
  assert.match(current!.result.message!, /自动转写/);
});
