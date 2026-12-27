import assert from 'node:assert/strict';
import test from 'node:test';
import {
  blank,
  courseLabel,
  newLesson,
  parsePackage,
  titleOf,
  type Note,
  type Turn,
} from '../studio/src/core/model.ts';
import { gapFor, questionContext, resumeQuestion } from '../studio/src/core/gaps.ts';
import { pageOf } from '../studio/src/core/timeline.ts';
import { prepareGap, questionFor } from '../studio/src/ui/gap.ts';

const evidence = { type: 'note', text: '本学期读书会有 38 名学生参加。' } as const;
const pending = { type: 'question' } as const;

function setup() {
  const lesson = newLesson(
    '读书会',
    '新学期',
    [
      { title: '序言', text: '新学期活动简介。' },
      { title: '通知', text: '本学期读书会在主楼演讲厅举行。' },
    ],
    'iris',
    '2026-12-26',
  );
  const turn: Turn = {
    id: 'q',
    page: 1,
    time: 17.423045,
    question: '本学期读书会有多少名学生参加？',
    mode: '资料不足 · 类比 · 标准',
    answer: '没有找到具体人数。',
    day: lesson.date,
    parentId: null,
    createdAt: '2026-12-26T09:00:00Z',
    refs: [],
  };
  lesson.history.push(turn);
  const w = { ...blank(), active: lesson.id, lessons: [lesson] };
  return { w, lesson, turn };
}

test('同名课堂只显示一次，学习档案保留两个原字段', () => {
  const { lesson } = setup();
  assert.equal(courseLabel(lesson), '读书会');
  assert.equal(titleOf(lesson), '读书会 · 新学期');
  lesson.course = ' 新学期 ';
  assert.equal(courseLabel(lesson), '');
  assert.equal(titleOf(lesson), '新学期');
  assert.equal(lesson.course, ' 新学期 ');
});

test('继续解惑只从这节课选最近更新的未解决问题，示例课中的本人记录也能继续', () => {
  const { lesson } = setup();
  lesson.sample = 'sql';
  const question: Note = {
    type: 'question',
    id: 'demo',
    text: '怎么分组？',
    created: lesson.date,
    star: false,
    time: 0,
    updated: 20,
    sample: true,
  };
  lesson.notes.push(question, { ...question, id: 'memo', type: 'note', sample: false });
  assert.equal(resumeQuestion(lesson), undefined);
  const n = { ...question, id: 'mine', sample: false, updated: 10, pinnedPage: 1 };
  const first = { ...question, id: 'early', sample: false, updated: 7 };
  lesson.notes.push(n, first);
  assert.deepEqual(resumeQuestion(lesson), { note: n, page: 1 });
  n.solved = true;
  assert.deepEqual(resumeQuestion(lesson), { note: first, page: 0 });
  first.solved = true;
  assert.equal(resumeQuestion(lesson), undefined);
});

test('优先预览补充的原话；只有唯一、同时且仍在本页的转写才预览，听不到的时间不提供播放', () => {
  const { lesson } = setup();
  lesson.duration = 60;
  lesson.audio = 'audio';
  lesson.anchors = { 0: 0, 1: 30 };
  lesson.cues = [{ start: 12, end: 18, text: '应该在哪一边集合？' }];
  const note: Note = {
    type: 'question',
    pinnedPage: 0,
    text: '没跟上：序言',
    id: 'm',
    time: 14,
    created: lesson.date,
    updated: 100,
    star: false,
  };
  const view = () => questionContext(lesson, { note, page: 0 });
  assert.deepEqual(view(), { listen: true, preview: '转写：应该在哪一边集合？' });
  lesson.cues = [...lesson.cues, { start: 13, end: 15, text: '另一个同学的发言。' }];
  assert.deepEqual(view(), { listen: true, preview: note.text });
  note.text += '\n我没听清是哪一扇门。';
  assert.deepEqual(view(), { listen: true, preview: '我没听清是哪一扇门。' });
  lesson.anchors = { 0: 0, 1: 13 };
  assert.equal(view().listen, false);
  note.time = 60;
  assert.equal(view().listen, false);
  lesson.audio = undefined;
  note.time = 10;
  assert.equal(view().listen, false);
});

test('笔记独立保存；位置取原问题的精确时刻和页码，不取当前播放位置或时间轴推算页', () => {
  const target = setup();
  const { w, lesson, turn } = target;
  const before = structuredClone(w);
  const { next, note } = prepareGap(w, target, { ...evidence, text: '  ' + evidence.text + '\n' });
  assert.deepEqual(w, before);
  const actual = next.lessons[0];
  assert.equal(actual.slides, lesson.slides);
  assert.equal(actual.history, lesson.history);
  assert.deepEqual(actual.notes, [note]);
  assert.equal(pageOf(actual, note), turn.page);
  assert.equal(note.time, turn.time);
  assert.equal(note.type, 'note');
  assert.equal(note.text, evidence.text);
  assert.equal(note.refs, undefined);
  assert.equal(actual.page, 0);
  assert.equal(actual.pos, 0);
  assert.deepEqual(parsePackage(next), next);
  assert.equal(prepareGap(next, target, evidence).next, next);
});

test('同文不同时间、不同页、示例或非本人笔记不能当作本条记录', () => {
  for (const change of [
    { time: 12 },
    { pinnedPage: 0 },
    { sample: true },
    { type: 'ai' },
  ] as Partial<Note>[]) {
    const target = setup();
    const { w, lesson, turn } = target;
    lesson.notes.push({
      ...evidence,
      id: 'existing',
      created: lesson.date,
      updated: 0,
      time: turn.time,
      pinnedPage: turn.page,
      star: true,
      ...change,
    });
    const { next, note } = prepareGap(w, target, evidence);
    assert.notEqual(note.id, 'existing');
    assert.equal(next.lessons[0].notes.length, 2);
    assert.equal(prepareGap(next, target, evidence).note.id, note.id);
  }
});

test('只有显式记为疑问才绑定原问题；再补依据不改关联、不标为解决', () => {
  const target = setup();
  const { next, note } = prepareGap(target.w, target, pending);
  const lesson = next.lessons[0];
  const turn = lesson.history[0];
  assert.equal(note.text, turn.question);
  assert.equal(note.type, 'question');
  assert.ok(!note.solved);
  assert.equal(turn.note, note.id);
  assert.deepEqual(turn.refs, []);
  assert.deepEqual(gapFor(lesson, note).asked, [turn]);
  assert.equal(questionFor(lesson, turn), note);
  assert.equal(questionFor(lesson, { ...turn, note: undefined }), note);
  assert.equal(prepareGap(next, { lesson, turn }, pending).next, next);
  const saved = prepareGap(next, { lesson, turn }, evidence);
  assert.equal(saved.next.lessons[0].history[0], turn);
  assert.equal(saved.next.lessons[0].notes[0], note);
  assert.notEqual(saved.note.id, note.id);
});

test('不覆写已有笔记关联；已删除的疑问可重新记录', () => {
  const target = setup();
  const { lesson, turn, w } = target;
  turn.note = 'previous';
  lesson.notes.push({
    ...evidence,
    id: turn.note,
    created: lesson.date,
    updated: 0,
    time: turn.time,
    star: false,
  });
  assert.equal(prepareGap(w, target, pending).next.lessons[0].history[0].note, 'previous');
  const other = setup();
  other.turn.note = 'deleted';
  const created = prepareGap(other.w, other, pending);
  assert.equal(created.next.lessons[0].history[0].note, created.note.id);
});

test('空笔记、照抄题干、原页替换、原问题删除或时间越界都不写入', () => {
  const target = setup();
  const { w, lesson, turn } = target;
  for (const text of [' \n ', turn.question]) {
    assert.throws(() => prepareGap(w, target, { type: 'note', text }), /请补充/);
  }
  for (const patch of [{ slides: structuredClone(lesson.slides) }, { history: [] }, { duration: 4 }]) {
    const newer = { ...w, lessons: [{ ...lesson, ...patch }] };
    assert.throws(() => prepareGap(newer, target, evidence), /已变化/);
    assert.deepEqual(newer.lessons[0].notes, []);
  }
});
