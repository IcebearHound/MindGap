import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, newLesson, type Source } from '../studio/src/core/model.ts';
import { guide } from '../studio/src/grounding/index.ts';
import { pageSource } from '../studio/src/intelligence/search/passages.ts';
import { citationList, citationTime, resolveCitation } from '../studio/src/ui/citation.ts';

const a = '平均速度是位移与时间的比值。';
const b = '平均速率是路程与时间的比值。';

function setup() {
  const l = newLesson(
    '物理',
    '运动学',
    [
      { title: '速度', text: a + b },
      { title: '回顾', text: a },
    ],
    'iris',
    '2026-12-25',
  );
  const s: Source = { lesson: l.id, kind: '课件', page: 0, time: 0, quote: a, label: '速度' };
  return { l, s };
}

test('两句在同一页，按讲解顺序保留；同一句不因展示标签更改而重复，跨来源不合并', () => {
  const { l, s } = setup();
  const result = guide({
    lesson: l,
    page: 0,
    question: '平均速率和平均速度怎么区分？',
    refs: [],
    hint: false,
    profile: defaults,
  });
  assert.ok(result);
  const list = citationList([...result.refs, { ...s, label: '其他标签' }, { ...s, page: 1 }]);
  assert.deepEqual(
    list.map((v) => v.preview),
    [b, a, a],
  );
  const found = resolveCitation(l, list[0].source);
  assert.equal(found.state, 'found');
  assert.deepEqual(found.match, { before: a, quote: b, after: '' });
  assert.equal(citationTime(l, s), undefined);
});

test('相同长开头的引文仍看得见差异；仅位置的提示不从标签里透露答案', () => {
  const { s, l } = setup();
  const prefix = '共同的原文片段🍃'.repeat(14);
  const refs = ['甲', '乙'].map((end) => ({ ...s, quote: prefix + end }));
  const empty = { ...s, quote: '', label: '不能显示解答' };
  const rows = citationList([...refs, empty, empty]);
  assert.equal(rows.length, 3);
  assert.match(rows[0].preview, /甲/);
  assert.match(rows[1].preview, /乙/);
  assert.equal(rows[2].preview, '');
  assert.equal(resolveCitation(l, empty).state, 'position');
});

test('拒绝空缺来源、跨课跨页重定位、重复片段猜测和原文删改', () => {
  const { l, s } = setup();
  assert.equal(resolveCitation(undefined, s).state, 'unavailable');
  assert.equal(resolveCitation(l, { ...s, lesson: 'elsewhere' }).state, 'unavailable');
  assert.equal(resolveCitation(l, { ...s, page: 3 }).state, 'unavailable');
  assert.equal(resolveCitation(l, { ...s, time: 121 }).state, 'unavailable');
  l.slides[0].text = b;
  assert.equal(resolveCitation(l, s).state, 'unavailable');
  l.slides[0].text = a + a;
  assert.equal(resolveCitation(l, s).state, 'unavailable');
  l.slides[0].text = '甲'.repeat(9000) + '🍃' + '乙'.repeat(75) + a + '丙'.repeat(75) + '🍃';
  const hit = resolveCitation(l, s);
  assert.equal(hit.state, 'found');
  assert.deepEqual(hit.match, { before: '…' + '乙'.repeat(75), quote: a, after: '丙'.repeat(75) + '…' });
});

test('折叠空白或截短的页首概览单独标记，不能只截取省略号前的几个字进行模糊匹配', () => {
  const { l } = setup();
  l.slides[0].text = '开场\n' + a.repeat(32);
  const preview = pageSource(l, 0);
  assert.equal(resolveCitation(l, preview).state, 'preview');
  l.slides[0].text = '这里已经不同了。' + preview.quote.slice(0, -1);
  assert.equal(resolveCitation(l, preview).state, 'unavailable');
});

test('转写按原始小数秒和实际回讲页码核对，不串到相邻课件或改过的字幕', () => {
  const { l, s } = setup();
  l.audio = 'audio';
  l.projection = [
    { page: 0, start: 0 },
    { page: 1, start: 11 },
    { page: 0, start: 25.125 },
  ];
  l.cues = [
    { start: 23, end: 25, text: '前一页' },
    { start: 25.125, end: 29, text: a, origin: 'asr' },
    { start: 29.1, end: 34, text: b },
    { start: 62, end: 64, text: '另一个例子' },
  ];
  const cue: Source = { ...s, kind: '转写', time: 25.125 };
  const result = resolveCitation(l, cue);
  assert.equal(result.state, 'found');
  assert.match(result.message!, /自动转写/);
  assert.equal(result.match.previous, undefined);
  assert.equal(result.match.next?.text, b);
  assert.equal(citationTime(l, cue), '句首');
  const next = resolveCitation(l, { ...cue, time: 29.1, quote: b });
  assert.equal(next.state, 'found');
  assert.equal(next.match.previous?.text, a);
  assert.equal(next.match.next, undefined);
  assert.equal(resolveCitation(l, { ...cue, page: 1 }).state, 'unavailable');
  assert.equal(resolveCitation(l, { ...cue, time: 25.124 }).state, 'unavailable');
  l.cues[1].text = b;
  assert.equal(resolveCitation(l, cue).state, 'unavailable');
  l.cues.splice(1, 1);
  assert.equal(resolveCitation(l, cue).state, 'unavailable');
  assert.equal(citationTime(l, { ...s, page: 1 }), undefined);
});

test('笔记 ID、时间、类型、页码必须相符，OCR 不与说明拼接，删掉后不能借用别条笔记', () => {
  const { l, s } = setup();
  const n = {
    id: 'n',
    created: l.date,
    time: 14,
    type: 'photo' as const,
    text: '手写板书',
    ocr: a,
    pinnedPage: 1,
    updated: 0,
    star: false,
  };
  l.notes = [n, { ...n, id: 'another' }];
  const photo: Source = { ...s, kind: '照片', time: 14, note: 'n', page: 1 };
  const result = resolveCitation(l, photo);
  assert.equal(result.state, 'found');
  assert.equal(result.label, '图片识别文字');
  assert.deepEqual(result.match, { before: '', quote: a, after: '' });
  assert.equal(resolveCitation(l, { ...photo, quote: n.text + a }).state, 'unavailable');
  assert.equal(resolveCitation(l, { ...photo, time: 15 }).state, 'unavailable');
  assert.equal(resolveCitation(l, { ...photo, kind: '批注' }).state, 'unavailable');
  assert.equal(resolveCitation(l, { ...photo, page: 0 }).state, 'unavailable');
  l.notes.shift();
  assert.equal(resolveCitation(l, photo).state, 'unavailable');
});

test('词条必须既有原课释义，又能在引用页找到名称', () => {
  const { l, s } = setup();
  const term = { term: '平均速率', definition: '路程除以时间。' };
  l.terms = [term];
  const ref: Source = { ...s, kind: '词条', label: term.term, quote: term.definition };
  assert.equal(resolveCitation(l, ref).state, 'found');
  assert.equal(resolveCitation(l, { ...ref, page: 1 }).state, 'unavailable');
  l.terms.push({ ...term, definition: '第二个解读。' });
  assert.equal(resolveCitation(l, ref).state, 'unavailable');
  l.terms.shift();
  assert.equal(resolveCitation(l, ref).state, 'unavailable');
  l.terms = [];
  assert.equal(resolveCitation(l, ref).state, 'unavailable');
});
