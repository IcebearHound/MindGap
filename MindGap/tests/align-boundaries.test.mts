import assert from 'node:assert/strict';
import test from 'node:test';
import { align, suggestPhoto } from '../studio/src/alignment/index.ts';
import { reviewImport } from '../studio/src/combined/plan.ts';
import { newLesson, type Cue, type Slide } from '../studio/src/core/model.ts';
import { cuesAt, notesAt, pageAt, timeline } from '../studio/src/core/timeline.ts';

function timed(rows: [number, string][], duration: number): Cue[] {
  return rows.map(([start, text], i) => ({ start, end: rows[i + 1]?.[0] ?? duration, text }));
}

const slides: Slide[] = [
  { title: '星图说明', text: '用点的大小表示亮度。' },
  { title: '野外观测', text: '罗盘，方位，纬度。记下天体相对于地平线的仰角。' },
  { title: '镜头调整', text: '拧动对焦环，直到画面清晰。' },
  { title: '提交要求', text: '标注观测日期。' },
];
const duration = 71;
const cues = timed(
  [
    [0, '星图说明，用点的大小表示亮度。'],
    [5.4, '我们沿着这条线往左找。'],
    [11, '先看罗盘，找到方位。'],
    [16.1, '往那边转半圈。'],
    [20.7, '记一下纬度。'],
    [26, '手别晃，一会儿就好了。'],
    [31, '这个角度应当怎样读呢？'],
    [36.6, '记下天体相对于地平线的仰角。'],
    [41, '有同学问，模糊的时候怎么办？'],
    [45.3, '要拧动对焦环，直到画面清晰。'],
    [54, '看清了吗？'],
    [59, '最后看提交要求。'],
    [63, '别忘记标注观测日期。'],
  ],
  duration,
);

test('非等长课堂：从页末强证据找到导入句；预览、回听、笔记与字幕使用同一页轴', () => {
  const caption = { file: new File([''], '课堂.srt'), cues };
  const plan = reviewImport(slides, { caption });
  const lesson = newLesson('天文', '夜间实习', slides, 'jade', '2026-12-20');
  Object.assign(lesson, plan.timing);
  lesson.notes = [
    {
      id: 'photo',
      type: 'photo',
      time: 22,
      text: '补拍',
      ocr: '镜头调整 拧动对焦环',
      star: false,
      created: lesson.date,
      updated: 1,
    },
  ];
  const rows = timeline(lesson);
  assert.deepEqual(
    plan.pages.map((p) => p.row),
    rows,
  );
  assert.deepEqual(
    rows.map((r) => r.start),
    [0, 11, 41, 59],
  );
  assert.equal(plan.pages[1].first, cues[2].text);
  assert.equal(rows[1].evidenceAt, 36.6);
  assert.match(rows[1].reason, /罗盘|方位/);
  assert.equal(rows[2].evidenceAt, 45.3);
  assert.match(rows[2].reason, /对焦环/);
  assert.ok(rows[2].confidence < 0.55);
  assert.equal(plan.pages[2].matched, false);
  assert.deepEqual(
    [10.999, 11, 40.999, 41, 59].map((t) => pageAt(lesson, t)),
    [0, 1, 1, 2, 3],
  );
  assert.deepEqual(
    cuesAt(lesson, 1).map((c) => c.start),
    [11, 16.1, 20.7, 26, 31, 36.6],
  );
  assert.equal(suggestPhoto(slides, lesson.notes[0].ocr!)?.page, 2);
  assert.deepEqual(notesAt(lesson, 1), lesson.notes);
  assert.equal(notesAt(lesson, 2).length, 0);
});

test('预告不是翻页；只在前页举例提及、后面没有讲解的页仍需估算', () => {
  for (const line of ['一会儿再讲野外观测。', '举个例子，野外观测时也要用到星图。']) {
    const rows = align(
      slides,
      timed(
        [
          [0, '星图说明'],
          [8, line],
          [11, '继续画，用点的大小表示亮度。'],
          [27, '镜头调整'],
          [63, '提交要求'],
        ],
        duration,
      ),
    );
    assert.equal(rows[1].method, 'estimate', line);
    assert.equal(rows[1].confidence, 0);
    assert.equal(rows[1].evidenceAt, undefined);
    assert.equal(rows[2].start, 27);
  }
});

test('同一条字幕同时讲本页、预告下一页：只排除预告句，保留本页原文', () => {
  const input = timed(
    [
      [0, '星图说明。'],
      [14, '野外观测。镜头调整一会儿再讲。'],
      [35, '提交要求。'],
    ],
    48,
  );
  const rows = align(slides, input);
  assert.equal(rows[1].start, 14);
  assert.match(rows[1].reason, /野外观测/);
  assert.equal(rows[2].method, 'estimate');
  assert.equal(input[1].text, '野外观测。镜头调整一会儿再讲。');
});

test('真正的例题有后续讲解；不越过预告、准备动作或前页的明确结尾', () => {
  for (const [aside, closing] of [
    ['稍后再看野外观测。', '注意听。'],
    ['大家先拿出野外观测用的罗盘。', '坐在前面的同学往里挪。'],
    ['野外观测也有罗盘。', '星图说明到这里结束。'],
  ]) {
    const rows = align(
      slides.slice(0, 2),
      timed(
        [
          [0, '星图说明，用点的大小表示亮度。'],
          [4, aside],
          [7, closing],
          [9, '举个例子，先用罗盘辨别方位。'],
          [13, '野外观测，记下天体相对于地平线的仰角。'],
        ],
        26,
      ),
    );
    assert.equal(rows[1].start, 9, aside);
    assert.equal(rows[1].evidenceAt, 13);
  }
});

test('相邻短字幕中的不同独有词可互证，同词重复、共用词与空页不产生证据', () => {
  const deck = [
    { title: '导言', text: '材料' },
    { title: '调色', text: '颜料、胶液、材料' },
    { title: '', text: '' },
    { title: '装裱', text: '材料' },
  ];
  const input = timed(
    [
      [0, '导言'],
      [7, '颜料'],
      [11, '胶液'],
      [36, '装裱'],
    ],
    41,
  );
  const rows = align(deck, input);
  assert.equal(rows[1].method, 'text');
  assert.equal(rows[1].start, 7);
  assert.ok(rows[1].confidence < 0.55);
  assert.match(rows[1].reason, /颜料.*胶液/);
  assert.equal(rows[2].method, 'estimate');
  for (const text of ['颜料', '材料', '']) {
    const repeat = input.map((cue, i) => (i === 2 ? { ...cue, text } : cue));
    assert.equal(align(deck, repeat)[1].method, 'estimate');
  }
  assert.equal(align(deck, input, { anchors: { 0: 9 } })[1].method, 'estimate');
  assert.equal(
    align(
      deck,
      input.map((cue, i) => (i === 1 ? { ...cue, end: 7.5 } : cue)),
    )[1].method,
    'estimate',
  );
});

test('口头转场须有紧邻的证据，不能跨停顿、前页强命中或人工边界', () => {
  const deck = slides.slice(0, 2);
  const input = timed(
    [
      [0, '星图说明'],
      [12, '现在来做一个练习。'],
      [19, '野外观测的方位和纬度。'],
    ],
    35,
  );
  assert.equal(align(deck, input)[1].start, 12);
  assert.equal(align(deck, input, { anchors: { 0: 12 } })[1].start, 19);
  assert.equal(align(deck, input, { anchors: { 1: 20 } })[1].start, 20);
  for (const edit of [{ end: 14 }, { text: '现在看星图说明。' }, { text: '有什么问题吗？' }]) {
    assert.equal(
      align(
        deck,
        input.map((c, i) => (i === 1 ? { ...c, ...edit } : c)),
      )[1].start,
      19,
    );
  }
});

test('讲解中途的提问不是页首；更早的连贯文字依据优先', () => {
  const rows = align(
    slides.slice(0, 2),
    timed(
      [
        [0, '星图说明。'],
        [5, '用罗盘辨别方位。'],
        [10, '这里有人问，怎么找呢？'],
        [17, '野外观测，记下天体相对于地平线的仰角。'],
      ],
      26,
    ),
  );
  assert.equal(rows[1].start, 5);
  assert.equal(rows[1].evidenceAt, 17);
  assert.doesNotMatch(rows[1].reason, /提问/);
});
