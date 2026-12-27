import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newLesson } from '../studio/src/core/model.ts';
import { literalRefs } from '../studio/src/intelligence/search/passages.ts';
import { best, candidates, queryOf } from '../studio/src/intelligence/search/rank.ts';
import { differences } from '../studio/src/compare/differences.ts';
import { copyText, include, selectExcerpt, verify } from '../studio/src/compare/excerpts.ts';

function classes() {
  const a = newLesson(
    '实验设计',
    '第一次实验',
    [
      { title: '准备', text: '不在本次摘录中' },
      { title: '时长', text: '计时至少 5 min，允许使用秒表。' },
    ],
    'iris',
    '2026-12-12',
  );
  a.duration = 100;
  a.audio = 'first-track';
  a.anchors = { 0: 0, 1: 12.5 };
  const b = newLesson('实验操作', '第二次实验', [{ title: '补充', text: '' }], 'iris', '2026-12-14');
  b.cues = [
    { start: 16, end: 20, text: '不要误复制邻近转写。' },
    { start: 21.25, end: 28, text: '计时至多 5 s，不允许使用秒表。', origin: 'asr' },
  ];
  const ls = [a, b];
  const [x, y] = literalRefs(ls, '计时');
  return { a, b, ls, x, y };
}

test('在完整数字和单位上标出变化，保留标点、字形、空白和句中顺序', () => {
  const { x, y } = classes();
  const parts = differences(x.quote, y.quote);
  assert.deepEqual(
    parts.map((row) => row.filter((p) => p.style === 'key').map((p) => p.text)),
    [
      ['至少', '5 min', '允许'],
      ['至多', '5 s', '不允许'],
    ],
  );
  for (const [left, right] of [
    [x.quote, y.quote],
    ['改为 -0.03 mL。', '改为 +0.30 mL。'],
    ['𠀀甲\t乙\n乙', '𠀀乙 甲\n乙'],
    ['再写一次。', '再写一次。'],
    ['', '不行'],
    ['A **新** ？', 'B **旧** ？'],
    ['温度25°C', '温度25℃'],
    ['ﬁle', 'file'],
    ['a<2.5', 'a≤2.50'],
  ]) {
    const result = differences(left, right);
    assert.deepEqual(
      result.map((row) => row.map((p) => p.text).join('')),
      [left, right],
    );
    const same = result.map((row) =>
      row
        .filter((p) => p.style === 'same')
        .map((p) => p.text)
        .join(''),
    );
    assert.equal(same[0], same[1]);
  }
  assert.deepEqual(differences('30 mL', '300 mL')[0], [{ text: '30 mL', style: 'key' }]);
  assert.deepEqual(differences('可用', '可用')[0], [{ text: '可用', style: 'same' }]);
});

test('语义和字面结果的同一摘录只选一次，更换任一侧均保留另一侧', async () => {
  const { ls, x, y } = classes();
  const rows = await candidates(ls, queryOf('计时'));
  const source = best(
    rows,
    rows.map(() => 0.9),
    8,
  ).find((s) => s.lesson === x.lesson)!;
  const first = selectExcerpt(ls, x),
    second = selectExcerpt(ls, y);
  const held = include([], first);
  assert.equal(include(held, selectExcerpt(ls, source)), held);
  assert.deepEqual(include(held, second), [first, second]);
  assert.deepEqual(include([undefined, second], first), [first, second]);
  assert.deepEqual(include([first], second), [first, second]);
  const third = selectExcerpt(ls, literalRefs(ls, '本次摘录')[0]);
  assert.deepEqual(include([first, second], third), [first, second]);
});

test('复制只含选中的原文和出处，课件页首与转写句首分开，自动转写有提示', () => {
  const { ls, x, y } = classes();
  const first = selectExcerpt(ls, x),
    second = selectExcerpt(ls, y);
  const text = copyText(ls, [first, second]);
  assert.equal(
    text,
    'A｜实验设计 · 第一次实验 · 2026-12-12 · 课件 · P2 · 页首 00:12.5（固定起点）\n' +
      x.quote +
      '\n\nB｜实验操作 · 第二次实验 · 2026-12-14 · 转写 · P1 · 00:21.25\n' +
      y.quote,
  );
  assert.match(second.warning!, /自动转写/);
  assert.equal(ls.flatMap((l) => l.notes).length, 0);
});

test('改动、删课、重复命中、位置变化或替换成同文页面，不能伪定位或复制旧出处', () => {
  const { ls, a, b, x, y } = classes();
  const left = selectExcerpt(ls, x),
    right = selectExcerpt(ls, y);
  for (const changed of [
    [b],
    [{ ...a, title: '另一节课' }, b],
    [{ ...a, audio: 'take-2' }, b],
    [{ ...a, anchors: { 0: 0, 1: 16 } }, b],
    [{ ...a, slides: a.slides.map((s) => ({ ...s })) }, b],
    [{ ...a, slides: [a.slides[0], { title: '时长', text: '已修改' }] }, b],
    [{ ...a, slides: [a.slides[0], { title: '时长', text: x.quote + x.quote }] }, b],
  ]) {
    assert.equal(typeof verify(changed, left), 'string');
    assert.throws(() => copyText(changed, [left, right]));
  }
  const repeated = { ...b, cues: [...b.cues, b.cues[1]] };
  assert.throws(() => selectExcerpt([repeated], y), /多处相同/);
  assert.equal(typeof verify([repeated], right), 'string');
  assert.equal(typeof verify([{ ...a, page: 0, pos: 0, pinned: true }], left), 'object');
  assert.equal(typeof verify([{ ...b, cues: [b.cues[0]] }], right), 'string');
});

test('同一页的前后两次说明按句首区分，校订一处不影响另一处', () => {
  const { b } = classes();
  b.cues[0].text = '计时至少 5 min。';
  const picks = literalRefs([b], '计时').map((s) => selectExcerpt([b], s));
  const both = include([picks[0]], picks[1]);
  assert.equal(both[0]?.where, '转写 · P1 · 00:16');
  assert.equal(both[1]?.where, '转写 · P1 · 00:21.25');
  const corrected = { ...b, cues: [{ ...b.cues[0], text: '计时至少 5 s。' }, b.cues[1]] };
  assert.equal(typeof verify([corrected], picks[0]), 'string');
  assert.equal(typeof verify([corrected], picks[1]), 'object');
});

test('相同文字可以来自不同位置，照片识字必须仍在原笔记中', () => {
  const { a, b, x } = classes();
  const n = {
    id: 'handout',
    type: 'photo' as const,
    text: '照片说明',
    ocr: x.quote,
    pinnedPage: 0,
    time: 1.25,
    updated: 0,
    created: '2026-12-01',
    star: false,
  };
  b.notes.push(n);
  const p = literalRefs([b], '秒表')[0];
  const fromPhoto = selectExcerpt([b], p);
  assert.match(fromPhoto.warning!, /图片识别/);
  assert.equal(include([selectExcerpt([a], x)], fromPhoto)[1], fromPhoto);
  assert.equal(typeof verify([{ ...b, notes: [{ ...n, id: 'another' }] }], fromPhoto), 'string');
  assert.throws(() => selectExcerpt([{ ...b, notes: [{ ...n, text: x.quote }] }], p), /多处相同/);
});
