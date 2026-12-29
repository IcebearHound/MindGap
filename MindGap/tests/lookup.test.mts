import test from 'node:test';
import assert from 'node:assert/strict';
import { newLesson, type Activity, type Lesson } from '../studio/src/core/model.ts';
import { findAll, pageSize, categories } from '../studio/src/lookup/find.ts';
import { originalOnly, searchWords } from '../studio/src/lookup/originals.ts';
import { literalSpans, materials, matchText } from '../studio/src/intelligence/search/passages.ts';

const date = '2026-12-26';
test('从问题回查时只检索课件和转写，按钮关键词不从旧回答或学生笔记取值', () => {
  const l = lesson();
  const only = findAll([l], [], '计时', '全部', 0, true);
  assert.deepEqual([...only.counts.keys()], ['课件', '转写']);
  assert.equal(only.total, l.slides.length + l.cues.length);
  const text = [...materials(l)].flatMap((m) => originalOnly(m, m.text) || []);
  assert.equal(text.length, l.slides.length + l.cues.length);
  l.notes[0].text = '读者最多借 5 本。';
  l.history[0].answer = '上限是 5 本。';
  l.cues.push({ text: '读者证请随身携带。', start: 22, end: 23 });
  const words = searchWords(l, '每位读者最多可以同时借几本书？');
  assert.equal(words[0], '读者');
  assert.ok(words.includes('最多'));
  assert.ok(words.includes('同时'));
  assert.ok(!words.some((w) => w.includes('5')));
  for (const word of ['最多', '上限']) assert.equal(findAll([l], [], word, '全部', 0, true).total, 0);
  const long = searchWords(l, '“COUNT(*)”' + '为什么'.repeat(5000));
  assert.ok(long.includes('COUNT(*)'));
  assert.ok(long.length <= 4);
});
test('安卓没有中文词典或按单字切分时仍能查到课件名词、转写短语和英文标识', () => {
  const l = lesson();
  l.slides[0].text = '登记时要填写读者号。';
  l.cues = [{ text: '清点器材后核对登记卡。COUNT(course_id) 只计非空值。', start: 12, end: 21 }];
  l.notes[0].text = '这条私人笔记提到预约和材料费。';
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter')!;
  class SingleChars {
    segment(q: string) {
      return Array.from(q, (segment) => ({ segment }));
    }
  }
  try {
    for (const value of [undefined, SingleChars]) {
      Object.defineProperty(Intl, 'Segmenter', { value, configurable: true });
      const terms = searchWords(l, '每位读者最多可以同时借几本书？');
      assert.equal(terms[0], '读者');
      assert.ok(terms.includes('上限') && terms.includes('最多'));
      assert.ok(searchWords(l, '遗失登记卡时，需要交多少材料费？').includes('登记卡'));
      assert.ok(searchWords(l, '为什么 COUNT 和 null 有关系？').includes('COUNT'));
      assert.ok(!searchWords(l, '预约活动需要交多少材料费？').some((w) => w === '材料费' || w === '预约'));
    }
  } finally {
    Object.defineProperty(Intl, 'Segmenter', descriptor);
  }
});

function lesson(): Lesson {
  const l = newLesson(
    '计时方法',
    '初测',
    Array.from({ length: 81 }, (_, i) => ({ title: '计时', text: '计时位置 ' + (i + 1) })),
    'jade',
    date,
  );
  l.duration = 91;
  l.cues = [{ start: 1.2, end: 3, text: '计时' }];
  l.notes = [
    { id: 'a', type: 'note', time: 6, star: true, created: date, updated: 1, text: '计时', pinnedPage: 19 },
    {
      id: 'b',
      type: 'photo',
      time: 7,
      star: false,
      created: date,
      updated: 1,
      text: '照片',
      ocr: '计时器',
      pinnedPage: 17,
    },
  ];
  l.terms = [{ term: '毫秒', definition: '用于计时的单位。' }];
  l.cards = [
    {
      id: 'c',
      page: 0,
      time: 0,
      question: '秒表的作用？',
      answer: '精确计时。',
      due: date,
      step: 0,
      archived: false,
      created: date,
    },
  ];
  l.history = [
    {
      id: 'd',
      page: 3,
      time: 8,
      parentId: null,
      question: '作用？',
      answer: '计时',
      day: date,
      createdAt: '08:10',
      mode: '提问',
      refs: [],
    },
  ];
  return l;
}
const activity: Activity = {
  id: 'e',
  title: '实验',
  kind: '实验',
  date,
  time: '13:00',
  end: '14:00',
  course: '物理',
  location: '实验楼',
  detail: '带计时器。',
};

test('逐类计数并限制预览长度，后面的板书、问答与日程仍出现，一页只计一次', () => {
  const l = lesson();
  const before = JSON.stringify(l);
  const results = findAll([l], [activity], '  计时  ');
  assert.equal(results.total, 89);
  for (const name of categories) {
    const bucket = results.counts.get(name)!;
    assert.equal(bucket.count, name === '课件' ? 81 : 1);
    assert.equal(bucket.list.length, name === '课件' ? 4 : 1);
  }
  const [photo] = results.counts.get('照片与批注')!.list;
  assert.equal(photo.kind, 'passage');
  assert.deepEqual(
    [photo.source.quote, photo.source.note, photo.source.page, photo.source.time],
    ['计时器', 'b', 17, 7],
  );
  const [back] = results.counts.get('复习卡')!.list;
  assert.equal(back.kind, 'card');
  assert.equal(back.back, '精确计时。');
  assert.equal(JSON.stringify(l), before);
});

test('来源筛选分页，不丢第 35 项以后的片段，最后一页不重复，软清空不显示全部数据', () => {
  const l = lesson(),
    next = lesson();
  const found = [];
  for (let i = 0; i < Math.ceil(162 / pageSize); i++) {
    const pages = findAll([l, next], [], '计时', '课件', i);
    assert.equal(pages.counts.get('笔记')!.list.length, 0);
    const rows = pages.counts.get('课件')!.list;
    assert.ok(rows.length <= pageSize);
    for (const row of rows) {
      assert.equal(row.kind, 'passage');
      found.push([row.source.lesson, row.source.page]);
    }
  }
  assert.deepEqual(
    found,
    [l, next].flatMap((x) => x.slides.map((_, i) => [x.id, i])),
  );
  assert.equal(findAll([l], [], '   ').total, 0);
  assert.equal(findAll([], [activity], '实验 物理').total, 0);
});

test('高亮保留原始字符索引、中文扩展字、大小写和转义字符，不把菜单查询当正则', () => {
  const phrase = 'İ𠀀 COUNT(*)、cOunt(*) 与 count(*)';
  assert.deepEqual(
    Array.from(literalSpans(phrase, 'count(*)'), ({ start, end }) => phrase.slice(start, end)),
    ['COUNT(*)', 'cOunt(*)', 'count(*)'],
  );
  assert.deepEqual(Array.from(literalSpans('İİi', 'i')), [
    { start: 0, end: 1 },
    { start: 1, end: 2 },
    { start: 2, end: 3 },
  ]);
  assert.deepEqual(Array.from(literalSpans('不应命中', '')), []);
  assert.equal(
    matchText('。COUNT(*) 统计所有行，COUNT(course_id) 跳过课程号为空的行。', '课程')?.startsWith('COUNT(*)'),
    true,
  );
  assert.ok(matchText('𠀀'.repeat(200) + 'İ最后一项', '最后一项')?.endsWith('最后一项'));
});
