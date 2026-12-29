import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produce } from 'immer';
import {
  blank,
  newAttachment,
  newLesson,
  openStored,
  storedWorkspace,
  workspaceSchema,
  parsePackage,
  type Note,
  type Source,
  type Turn,
} from '../studio/src/core/model.ts';
import { draftCard } from '../studio/src/core/cardBack.ts';
import { addDeck, deckPreview } from '../studio/src/core/late-deck.ts';
import { remapCopy, pack, unpack, snapshot } from '../studio/src/core/handoff.ts';
import { BlobReader, ZipReader, TextWriter } from '@zip.js/zip.js';
import { removeCourses } from '../studio/src/core/removal.ts';
import { originalNote } from '../studio/src/grounding/collect.ts';
import { resolveCitation } from '../studio/src/ui/citation.ts';
import { prepareResponse, sourceLines, suggestedSources, usableSource } from '../studio/src/ui/response.ts';

const text = '同一条路反向走回来，路程增加，位移却可以归零。';
function setup() {
  const lesson = newLesson(
    '普通物理',
    '运动学',
    [
      { title: '路程', text: '# 路程\n统计路程时要累加。按去程和返程合计。' },
      { title: '位移', text: '沿原路回到起点，位移为零。再走 3.14 米。保留两位。保留两位。' },
    ],
    'iris',
    '2026-12-26',
  );
  lesson.anchors = { 0: 0, 1: 60 };
  lesson.cues = [{ start: 67.4, end: 79, text: '路程和位移不一定相等。', origin: 'asr' }];
  lesson.notes.push({
    id: 'photo',
    star: false,
    created: lesson.date,
    type: 'photo',
    text: '板书里的示意图',
    ocr: '折返以后向量抵消。',
    time: 67.5,
    updated: 1,
  });
  const turn: Turn = {
    id: 'q1',
    page: 0,
    time: 23.1,
    day: lesson.date,
    createdAt: '2026-12-26T12:00:00Z',
    question: '返回原地时怎么计算路程和位移？',
    mode: '原句答疑',
    parentId: null,
    answer: '统计路程时要累加。',
    refs: [{ lesson: lesson.id, page: 0, time: 0, kind: '课件', label: '路程', quote: '统计路程时要累加。' }],
  };
  lesson.history.push(turn);
  const w = { ...blank(), active: lesson.id, lessons: [lesson] };
  return { w, lesson, turn };
}

test('可从本次未引用的一页补选原话。正文、转写和照片识字分开，重复句不猜位置', () => {
  const target = setup(),
    l = target.lesson;
  assert.deepEqual(suggestedSources(target), target.turn.refs);
  assert.deepEqual(
    sourceLines(l, 0, '').refs.map((s) => s.quote),
    ['统计路程时要累加。', '按去程和返程合计。'],
  );
  const rows = sourceLines(l, 1, '');
  assert.equal(rows.omitted, true);
  assert.deepEqual(
    rows.refs.map((s) => s.quote),
    [
      '沿原路回到起点，位移为零。',
      '再走 3.14 米。',
      '板书里的示意图',
      '折返以后向量抵消。',
      '路程和位移不一定相等。',
    ],
  );
  assert.deepEqual(
    rows.refs.map((s) => s.kind),
    ['课件', '课件', '照片', '照片', '转写'],
  );
  assert.equal(sourceLines(l, undefined, '3.14').refs[0].page, 1);
  assert.equal(sourceLines(l, undefined, '折返').refs[0].note, 'photo');
  const t = sourceLines(l, undefined, '不一定').refs[0];
  assert.equal(t.time, 67.4);
  assert.equal(resolveCitation(l, t).state, 'found');
  assert.ok(sourceLines(l, 1, '', 2).more);
  assert.equal(sourceLines(l, undefined, '').refs.length, 0);
  const hint = { ...target.turn, refs: target.turn.refs.map((s) => ({ ...s, quote: '' })) };
  assert.deepEqual(suggestedSources({ ...target, turn: hint }), []);
});

test('作答带多处原文，保存不改原问题、不抬高练习成绩，不把自己或 AI 的话作为新证据', () => {
  const target = setup(),
    { w, lesson, turn } = target;
  const refs = turn.refs.concat(sourceLines(lesson, undefined, '位移').refs);
  const { next, note } = prepareResponse(w, target, '  ' + text + '\n', [...refs, ...refs]);
  assert.equal(next.lessons[0].history[0], turn);
  assert.equal(lesson.notes.length, 1);
  assert.equal(next.lessons[0].notes.length, 2);
  assert.deepEqual(next.lessons[0].attempts, []);
  assert.equal(note.pinnedPage, 0);
  assert.equal(note.time, turn.time);
  assert.equal(note.text, text);
  assert.deepEqual(note.response, { turn: turn.id, question: turn.question });
  assert.deepEqual(note.refs, refs);
  assert.notEqual(note.refs?.[0], turn.refs[0]);
  assert.equal(originalNote(note), false);
  assert.equal(prepareResponse(next, target, text, refs).next, next);
  const other = prepareResponse(next, target, '我的第二次解释', []).next;
  assert.equal(other.lessons[0].notes.length, 3);
  const clean = parsePackage(other);
  const l = clean.lessons[0];
  for (const type of ['ai', 'quote', 'question'] as const)
    l.notes.push({ ...note, id: type, response: undefined, type });
  assert.equal(sourceLines(l, undefined, '增加').refs.length, 0);
  const ref: Source = { ...refs[0], note: note.id, time: turn.time, kind: '笔记', quote: note.text };
  assert.equal(usableSource(l, ref), false);
  l.history = [];
  assert.equal(parsePackage(clean).lessons[0].notes[1].response?.question, turn.question);
});

test('过时的转写、校订的原句、已删除的分支及其他课的引用不能悄悄写入', () => {
  const target = setup(),
    { w, lesson, turn } = target;
  const refs = sourceLines(lesson, undefined, '位移').refs;
  for (const next of [
    produce(w, (d) => {
      d.lessons[0].cues[0].start++;
    }),
    produce(w, (d) => {
      d.lessons[0].slides[1].text = '这段话已经移到下一章。';
    }),
    produce(w, (d) => {
      d.lessons[0].history = [];
    }),
    produce(w, (d) => {
      d.lessons[0].anchors[1] = 52;
    }),
  ])
    assert.throws(() => prepareResponse(next, target, text, refs), /变化/);
  assert.throws(() => prepareResponse(w, target, text, [{ ...refs[0], lesson: 'other' }]), /变化/);
  assert.throws(() => prepareResponse(w, target, '   ', []), /自己的话/);
  assert.throws(() => prepareResponse(w, target, turn.question, []), /自己的话/);
  assert.throws(
    () =>
      prepareResponse(
        w,
        target,
        text,
        Array.from({ length: 7 }, (_, i) => ({ ...refs[0], page: i })),
      ),
    /最多/,
  );
  assert.equal(w.lessons[0].notes.length, 1);
});

test('整课副本中作答、分支、卡和图文引用都只指向副本，设备上共享同一引用对象也只重写一次', () => {
  const target = setup(),
    { w, lesson, turn } = target;
  const refs = turn.refs.concat(sourceLines(lesson, undefined, '折返').refs);
  const { next } = prepareResponse(w, target, text, refs);
  const saved = parsePackage(next);
  const l = saved.lessons[0],
    n = l.notes[1];
  n.refs![0] = l.history[0].refs[0];
  const card = draftCard(l, turn.page, {
    question: turn.question,
    answer: text,
    note: n,
    basis: { kind: 'response', refs: n.refs! },
  });
  card.basis!.refs[0] = n.refs![0];
  l.cards.push(card);
  const copy = parsePackage(remapCopy({ incoming: saved, files: new Map() }).incoming).lessons[0];
  assert.notEqual(copy.id, l.id);
  assert.notEqual(copy.history[0].id, turn.id);
  assert.equal(copy.notes[1].response?.turn, copy.history[0].id);
  assert.equal(copy.cards[0].note, copy.notes[1].id);
  assert.equal(copy.cards[0].basis?.kind, 'response');
  for (const ref of [...copy.notes[1].refs!, ...copy.history[0].refs, ...copy.cards[0].basis!.refs]) {
    assert.equal(ref.lesson, copy.id);
    if (ref.note) assert.equal(ref.note, copy.notes[0].id);
    assert.equal(resolveCitation(copy, ref).state, 'found');
  }
  assert.equal(l.history[0].refs[0].lesson, l.id);
  l.cards[0].basis!.refs.push(copy.cards[0].basis!.refs[0]);
  saved.lessons.push(copy);
  removeCourses(saved, new Set([copy.id]), false);
  assert.deepEqual(saved.lessons[0].cards[0].basis?.refs, refs);
});

test('长段末尾、断行处生僻字、标题也能找到；两人同时说话时，只保存唯一的引文', () => {
  const { lesson: l } = setup();
  const original = '甲'.repeat(419) + '𠮷窝' + '乙'.repeat(389) + '注意正负方向';
  l.slides[0].text = '# 路程\n' + original;
  const slices = sourceLines(l, 0, '').refs;
  assert.deepEqual(slices.map((s) => s.quote).join(''), original);
  assert.deepEqual(
    slices.map((s) => s.quote.isWellFormed()),
    [true, true],
  );
  assert.ok(sourceLines(l, undefined, '甲𠮷窝').refs[0].quote.includes('甲𠮷窝'));
  assert.ok(sourceLines(l, undefined, '正负方向').refs[0].quote.endsWith('正负方向'));
  assert.equal(sourceLines(l, 0, '路程').refs[0].quote, '路程');
  const cue = l.cues[0];
  l.cues = [{ ...cue, start: 2, end: 3, text: '序言。' }, cue, { ...cue, text: '折返一次。' }];
  let picked = sourceLines(l, undefined, '不一定').refs;
  assert.equal(picked.length, 1);
  assert.equal(resolveCitation(l, picked[0]).state, 'found');
  l.cues.push({ ...cue });
  assert.equal(resolveCitation(l, picked[0]).state, 'unavailable');
  assert.equal(sourceLines(l, undefined, '不一定').refs.length, 0);
});

test('含作答或卡背来源的课堂至少需要读取版本 3，学习包可往返，旧读者不会静默剥除来源', async () => {
  const target = setup(),
    { w, turn } = target;
  assert.equal(storedWorkspace(w).version, 2);
  const { next } = prepareResponse(w, target, text, turn.refs);
  const stored = storedWorkspace(next);
  assert.equal(stored.version, 3);
  assert.ok(!workspaceSchema.safeParse(stored).success);
  assert.deepEqual(openStored(stored), next);
  assert.throws(() => parsePackage({ ...stored, version: 6 }), /不兼容/);
  const older = newLesson('旧课', '原有课件', [], 'jade', turn.day);
  const both = { ...next, lessons: [...next.lessons, older] };
  assert.equal(storedWorkspace(snapshot(both, older.id)).version, 2);
  const file = await pack(
    both,
    async () => {
      throw Error('无附件');
    },
    '',
    () => {},
  );
  const zip = new ZipReader(new BlobReader(file));
  const entry = (await zip.getEntries()).find((e) => e.filename === 'notebook.json');
  assert.ok(entry && !entry.directory);
  const body = JSON.parse(await entry.getData(new TextWriter()));
  await zip.close();
  assert.equal(body.workspace.version, 3);
  const restored = await unpack(new File([file], '作答.mgpack'), '', () => {});
  assert.deepEqual(restored.incoming.lessons[0].notes.at(-1), next.lessons[0].notes.at(-1));
  const lesson = w.lessons[0];
  const card = draftCard(lesson, 0, { answer: turn.answer, basis: { kind: 'turn', refs: turn.refs } });
  const onlyCard = produce(w, (d) => {
    d.lessons[0].cards.push(card);
  });
  assert.equal(storedWorkspace(onlyCard).version, 3);
  assert.deepEqual(parsePackage(storedWorkspace(onlyCard)).lessons[0].cards[0].basis, card.basis);
});

test('先记笔记后补 PPT，已选的笔记引用和卡上来源一起移动', () => {
  const l = newLesson('课堂', '板书', [], 'iris', '2026-12-26');
  const note: Note = {
    id: 'point',
    text: '第一次测量记在表格右侧。',
    star: false,
    time: 35,
    created: l.date,
    updated: 11,
    type: 'note',
    pinnedPage: 0,
  };
  l.notes.push(note);
  const refs = sourceLines(l, 0, '第一次').refs;
  l.cards.push(draftCard(l, 0, { note, basis: { kind: 'note', refs } }));
  const w = { ...blank(), active: l.id, lessons: [l] };
  const preview = deckPreview(l, {
    title: '实验',
    terms: [],
    slides: [
      { title: '概述', text: '简介' },
      { title: '数据表', text: '完整记录。' },
    ],
  });
  const next = addDeck(
    w,
    preview,
    newAttachment(new Blob(['deck']), '实验.md', 'deck'),
    new Map([[note.id, 1]]),
  );
  const c = next.lessons[0].cards[0];
  assert.equal(c.page, 1);
  assert.equal(c.basis?.refs[0].page, 1);
  assert.equal(resolveCitation(next.lessons[0], c.basis!.refs[0]).state, 'found');
  assert.equal(refs[0].page, 0);
});
