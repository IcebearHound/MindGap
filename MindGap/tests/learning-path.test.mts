import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blank,
  defaults,
  newAttachment,
  newLesson,
  parsePackage,
  uid,
  type Attempt,
  type Lesson,
  type Note,
} from '../studio/src/core/model.ts';
import {
  timeline,
  cuesAt,
  pageAt,
  segmentAt,
  chronology,
  intervalFor,
  notesAt,
  pageOf,
  anchorAt,
  segmentsOf,
} from '../studio/src/core/timeline.ts';
import { deckPreview, addDeck, canAddDeck } from '../studio/src/core/late-deck.ts';
import { removeCourses } from '../studio/src/core/removal.ts';
import { gapFor, gaps, latestStumbles, recovered } from '../studio/src/core/gaps.ts';
import { fromSource, proofLabel, personalized, assess, challenge } from '../studio/src/core/practice.ts';
import { mergeWorkspace, pack, unpack, combine } from '../studio/src/core/handoff.ts';
import { compareRecall } from '../studio/src/recall/index.ts';
import { suggestPhoto } from '../studio/src/alignment/index.ts';
import { prepare } from '../studio/src/proofing/matcher.ts';
import { suggestQuestions } from '../studio/src/questions/index.ts';
const day = '2026-12-21';
const second = '2026-12-22';
const deck = {
  title: '结构',
  terms: [{ term: '栈顶', definition: '栈的出入口。' }],
  slides: [
    { title: '线性表', text: '线性表存储有先后次序的元素。' },
    { title: '栈和撤销', text: '栈支持后进先出。' },
    { title: '队列与调度', text: '队列中的数据先进先出，任务按加入时间执行。' },
  ],
};
function base() {
  const w = blank(),
    l = newLesson('数据结构', '第三讲', [], 'peach', day);
  const audio = new Blob(['synthetic-fixture']),
    record = newAttachment(audio, 'recording.wav', 'audio');
  l.duration = 72;
  l.pos = 45;
  const n: Note = {
    id: uid(),
    type: 'question',
    text: '任务怎样排队？',
    star: false,
    time: 42,
    created: day,
    updated: 800,
    pinnedPage: 0,
  };
  const card = fromSource(0, 42, n.text, '先进先出', n);
  const ref = {
    lesson: l.id,
    page: 0,
    time: 42,
    kind: '笔记' as const,
    note: n.id,
    quote: n.text,
    label: '调度',
  };
  l.notes = [n];
  l.cards = [card];
  l.history = [
    {
      id: uid(),
      note: n.id,
      answer: '先进先出',
      question: n.text,
      day,
      createdAt: day,
      page: 0,
      time: 42,
      parentId: null,
      mode: 'test',
      refs: [ref],
    },
  ];
  l.files = [record];
  l.audio = record.id;
  l.cues = [
    { start: 1, end: 4, text: '线性表存储有先后次序的元素。' },
    { start: 20, end: 24, text: '栈支持后进先出。' },
    { start: 36, end: 39, text: '队列中的数据先进先出，任务按加入时间执行。' },
  ];
  w.lessons = [l];
  w.active = l.id;
  w.events = [
    {
      id: uid(),
      kind: '复习',
      lesson: l.id,
      card: card.id,
      page: 0,
      title: '调度',
      time: '15:00',
      end: '16:00',
      date: day,
      location: 'A',
      detail: '',
      course: l.course,
    },
  ];
  w.journals = [
    { day, model: '本机整理', title: '复盘', items: [ref], text: '回顾', reflection: '明天再做一题。' },
  ];
  const data = new Blob(['test deck']);
  const desc = newAttachment(data, 'test.pdf', 'deck');
  return {
    w,
    l,
    card,
    n,
    desc,
    files: new Map([
      [record.id, audio],
      [desc.id, data],
    ]),
  };
}
test('课后补 PPT：按字幕定位，保留已有文字并同步原卡、问答、日程及归档出处', () => {
  const { w, l, n, desc } = base();
  l.slides[0].text = '这段课前预习不能被覆盖。';
  const candidate = deckPreview(l, deck);
  const next = addDeck(w, candidate, desc, new Map());
  const result = next.lessons[0];
  assert.equal(result.page, 2);
  assert.equal(result.notes[0].id, n.id);
  assert.equal(result.notes[1].text, l.slides[0].text);
  assert.equal(result.notes[0].pinnedPage, undefined);
  assert.equal(pageOf(result, result.notes[0]), 2);
  assert.equal(result.pos, 45);
  assert.equal(result.audio, l.audio);
  assert.equal(result.cards[0].page, 2);
  assert.equal(result.history[0].page, 2);
  assert.equal(result.history[0].refs[0].page, 2);
  assert.equal(next.events[0].page, 2);
  assert.equal(next.journals[0].items[0].page, 2);
  assert.equal(canAddDeck(result), false);
  assert.equal(l.notes[0].pinnedPage, 0);
  assert.equal(l.slides.length, 1);
  assert.throws(() => deckPreview(result, deck));
  const pinned = addDeck(w, candidate, desc, new Map([[n.id, 1]])).lessons[0];
  assert.equal(pinned.notes[0].pinnedPage, 1);
  assert.equal(pinned.cards[0].page, 1);
  assert.equal(pinned.notes[0].time, 42);
  l.notes = [...l.notes];
  assert.throws(() => addDeck(w, candidate, desc, new Map()), /变化/);
});
function visited() {
  const { w, l, n, card, desc, files } = base();
  l.slides = deck.slides;
  l.files.push(desc);
  l.deck = desc.id;
  l.projection = [
    { page: 2, start: 0 },
    { page: 0, start: 14.04 },
    { page: 2, start: 21 },
    { page: 0, start: 44 },
  ];
  l.cues = [
    { start: 2, end: 5, text: '队列中的数据先进先出。' },
    { start: 13, end: 16, text: '跨页说明。' },
    { start: 15, end: 19, text: '解释线性表。' },
    { start: 32, end: 34, text: '加速度的单位是米每二次方秒。' },
    { start: 44, end: 58, text: 'COUNT(*) 得到 1，COUNT(course_id) 得到 0。', origin: 'manual' },
  ];
  n.pinnedPage = undefined;
  return { w, l, n, card, files };
}
test('2 次回讲、跳页、首尾边界及跨页话语都按真实时刻分配，不占用未翻到的一页', () => {
  const { l, n } = visited();
  assert.deepEqual(
    chronology(l).map((i) => i.page),
    [2, 0, 2, 0],
  );
  assert.deepEqual(
    segmentsOf(l, 0).map((r) => r.start),
    [14.04, 44],
  );
  assert.equal(pageAt(l, 14.039), 2);
  assert.equal(pageAt(l, 14.04), 0);
  assert.equal(pageAt(l, 21), 2);
  assert.equal(pageAt(l, 72), 0);
  assert.equal(segmentAt(l, 53).index, 3);
  assert.equal(intervalFor(l, 0, 60)?.start, 44);
  assert.equal(intervalFor(l, 1, 21), undefined);
  assert.equal(timeline(l)[1].unseen, true);
  assert.equal(timeline(l)[2].count, 2);
  assert.equal(pageOf(l, n), 2);
  assert.equal(notesAt(l, 2)[0].id, n.id);
  assert.deepEqual(
    cuesAt(l, 2).map((c) => c.start),
    [2, 13, 32],
  );
  assert.deepEqual(
    cuesAt(l, 0).map((c) => c.start),
    [13, 15, 44],
  );
  assert.deepEqual(cuesAt(l, 1), []);
  assert.throws(() => anchorAt(l, 0, 10), /轨迹/);
  assert.deepEqual(
    chronology({ ...l, projection: undefined }).map((x) => x.page),
    [0, 1, 2],
  );
});
test('听校与复习沿用真实翻页，回忆核查能引用第二次回讲，跳过页仍可核对课件', () => {
  const { l } = visited();
  assert.deepEqual(
    prepare(l, timeline(l)).times.map((t) => t.page),
    [2, 0, 2, 0],
  );
  const report = compareRecall(l, 0, 'COUNT(*) 为 0，COUNT(course_id) 为 1。', timeline(l));
  assert.ok(report.items.some((r) => r.time === 44 && r.source === '转写'));
  assert.ok(!compareRecall(l, 1, '栈支持先进先出。', timeline(l)).limited?.includes('时间范围'));
  for (const p of suggestQuestions(l, undefined, 24))
    if (p.source === '转写') assert.equal(p.page, pageAt(l, p.time));
});
test('拒绝错乱、越界或与顺排锚点混用的翻页数据；两设备轨迹冲突保留两份', () => {
  const { l, w } = visited();
  const reject = (x: Partial<Lesson>) =>
    assert.throws(() => parsePackage({ ...w, lessons: [{ ...l, ...x }] }));
  reject({ anchors: { 0: 0 } });
  reject({ audio: undefined });
  reject({ projection: [{ page: 0, start: 1 }] });
  reject({
    projection: [
      { page: 0, start: 0 },
      { page: 1, start: 0 },
    ],
  });
  reject({
    projection: [
      { page: 0, start: 0 },
      { page: 3, start: 5 },
    ],
  });
  reject({
    projection: [
      { page: 0, start: 0 },
      { page: 1, start: 72 },
    ],
  });
  assert.throws(() => combine(l, { ...l, projection: undefined }), /副本/);
  assert.throws(() => combine(l, { ...l, projection: [{ page: 0, start: 0 }] }), /副本/);
  assert.equal(combine(l, structuredClone(l)).projection?.length, 4);
});
test('学习包与复制保留实际轨迹和遮挡卡快照，重编号标记，拒绝相交与越界', async () => {
  const { l, w, card, files } = visited();
  const rect = { x: 0.3, y: 0.31, w: 0.22, h: 0.44 };
  l.masks = { 0: [{ ...rect, id: uid(), prompt: '图中是什么？' }] };
  card.figure = rect;
  const bytes = await pack(
    w,
    async (k) => files.get(k)!,
    '仅合成测试-00',
    () => {},
  );
  const packet = await unpack(new File([bytes], 'mask.mgpack'), '仅合成测试-00', () => {});
  const result = mergeWorkspace(w, packet, 'copy');
  const copy = result.workspace.lessons[1];
  assert.notEqual(copy.masks![0][0].id, l.masks[0][0].id);
  assert.deepEqual(copy.projection, l.projection);
  assert.deepEqual(copy.cards[0].figure, rect);
  assert.equal(copy.cards[0].note, copy.notes[0].id);
  assert.equal(copy.files[1].id, copy.deck);
  assert.ok(result.files.has(copy.deck!));
  const other = structuredClone(l);
  other.masks![0][0].id = uid();
  assert.throws(() => combine(l, other), /挖空/);
  assert.throws(() => parsePackage({ ...w, lessons: [{ ...l, masks: { 3: l.masks[0] } }] }), /原始页面/);
  assert.throws(() =>
    parsePackage({ ...w, lessons: [{ ...l, cards: [{ ...card, figure: { ...rect, w: 0.9 } }] }] }),
  );
});
test('已查看答案标记经两端合并不会丢失，更晚独立答题后不再被旧包污染', () => {
  const { l, card } = base();
  const old = structuredClone(l);
  card.support = 'solution';
  old.cards[0].support = 'hint';
  assert.equal(combine(old, l).cards[0].support, 'solution');
  const task = { ...challenge(l, card), options: ['错', '对'], key: 1 };
  const a = assess(card, task, '对', true, false, day);
  assert.equal(a.attempt.hint, true);
  assert.equal(a.attempt.support, 'solution');
  assert.equal(a.attempt.correctChoice, '对');
  assert.equal(a.passed, false);
  l.attempts.push(a.attempt);
  delete card.support;
  assert.equal(combine(old, l).cards[0].support, undefined);
  assert.equal(combine(l, old).cards[0].support, undefined);
});
test('关联验证按疑问和卡号计算，非同页猜测；新情境独立通过才算跨日纠错', () => {
  const { l, w, n, card } = base();
  const task = { ...challenge(l, card), options: ['甲', '乙'], key: 1 };
  const trial = (correct: boolean, hint: boolean, date: string, question: string): Attempt => ({
    ...assess(card, { ...task, question }, '乙', correct, hint, date).attempt,
    answerAt: l.attempts.length + 1,
  });
  const other = { ...n, id: uid(), updated: n.updated - 10 };
  l.notes.push(other);
  l.attempts.push(trial(true, true, day, '第一题'));
  assert.equal(gapFor(l, n).status, '借助提示完成');
  assert.equal(gapFor(l, other).tested, false);
  l.attempts.push(trial(true, false, second, '第一题'));
  assert.equal(gapFor(l, n).status, '原题独立答对');
  assert.equal(recovered(w, second).length, 0);
  l.attempts.push(trial(true, false, second, '第二题'));
  assert.equal(gaps(w)[0].status, '跨日变式答对');
  assert.equal(recovered(w, second).length, 1);
  l.attempts.push(trial(false, false, second, '第三题'));
  assert.equal(recovered(w, second).length, 0);
  assert.equal(
    latestStumbles(
      l.attempts
        .slice()
        .reverse()
        .map((a) => ({ a })),
    ).length,
    1,
  );
  assert.equal(personalized(defaults, l, 0).profile.depth, '详细');
  assert.equal(proofLabel(l.attempts, l.attempts[0]), '借助提示完成');
});
test('删除课程默认保留独立的日报正文、反思和日程；明确同意才移除整篇', () => {
  const { w, l } = base(),
    all = structuredClone(w);
  const ids = new Set([l.id]);
  removeCourses(w, ids, false);
  assert.equal(w.lessons.length, 0);
  assert.equal(w.active, '');
  assert.equal(w.journals[0].items.length, 0);
  assert.equal(w.journals[0].reflection, '明天再做一题。');
  assert.ok(w.events.length && !w.events[0].lesson && !w.events[0].card);
  removeCourses(all, ids, true);
  assert.equal(all.journals.length, 0);
  parsePackage(w);
});
test('ocr 只命中“如果”和“有一”不能作为照片匹配证据', () => {
  const slides = [
    { title: '一', text: '如果有一行主键为空。' },
    { title: '二', text: '重修需要去重。' },
  ];
  assert.equal(suggestPhoto(slides, '如果目标值更大，移动左端点。左右端点重合时，仍有一个元素。'), null);
});
