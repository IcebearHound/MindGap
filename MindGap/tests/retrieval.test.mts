import test from 'node:test';
import assert from 'node:assert/strict';
import { newLesson, type Lesson, type Note } from '../studio/src/core/model.ts';
import {
  findEvidence,
  literalRefs,
  pageSource,
  sources,
  stopIndex,
} from '../studio/src/intelligence/retrieval.ts';
import { best, candidates, queryOf } from '../studio/src/intelligence/search/rank.ts';
import { passages } from '../studio/src/intelligence/search/passages.ts';
import { wordpiece } from '../studio/src/intelligence/wordpiece.ts';

function chapter(...texts: string[]): Lesson {
  return newLesson(
    '课程',
    '本地材料',
    texts.map((text, i) => ({ title: '第' + (i + 1) + '页', text })),
    'jade',
    '2026-12-12',
  );
}

const note = (id: string, text: string): Note => ({
  id,
  text,
  type: 'note',
  time: 35,
  star: false,
  updated: 1,
  created: '2026-12-12',
});

test('逐字查找：课件、笔记、照片 OCR 和字幕尾部都能回到原始坐标', () => {
  const prefix = '无关说明。'.repeat(620);
  const target = '缓冲命中率';
  const l = chapter('目录', prefix + target + '定义为命中的次数除以访问总次数。');
  l.anchors = { 0: 0, 1: 53 };
  l.notes = [
    { ...note('a', prefix + target + '在笔记最后。'), pinnedPage: 1 },
    { ...note('b', '实验仪器照片'), type: 'photo', ocr: prefix + target + '为 96%。' },
  ];
  l.cues = [{ start: 84.75, end: 106, text: prefix + target + '下降了。' }];
  const hits = literalRefs([l], target);
  assert.deepEqual(
    hits.map((x) => [x.kind, x.page, x.time, x.note]),
    [
      ['课件', 1, 53, undefined],
      ['笔记', 1, 35, 'a'],
      ['照片', 0, 35, 'b'],
      ['转写', 1, 84.75, undefined],
    ],
  );
  const originals = [l.slides[1].text, l.notes[0].text, l.notes[1].ocr!, l.cues[0].text];
  for (const [i, hit] of hits.entries()) {
    assert.ok(originals[i].includes(hit.quote));
    assert.ok(hit.quote.includes(target) && hit.quote.indexOf(target) < 35);
    assert.equal(hit.lesson, l.id);
  }
  assert.deepEqual(literalRefs([l], target, 1), hits.slice(0, 1));
  assert.deepEqual(literalRefs([l], target, 0), []);
  assert.deepEqual(literalRefs([l], '照片\n无关说明'), []);
  assert.equal(sources(l).length, 5);
  assert.equal(pageSource(l, 1).time, 53);
  l.slides[1] = { title: '标题命中', text: '已经改过内容。' };
  assert.equal(literalRefs([l], '标题命中')[0].quote, '标题命中');
  assert.equal(literalRefs([l], target).length, 3);
});

test('笔记查询线性遍历：用直接访问计数捕捉嵌套的 id 回查', () => {
  const l = chapter('目录');
  const n = 4000;
  let reads = 0;
  l.notes = Array.from({ length: n }, (_, i) => ({
    ...note('n' + i, '复习第 ' + i + ' 个概念'),
    get id() {
      reads++;
      return 'n' + i;
    },
  }));
  assert.deepEqual(literalRefs([l], '禁止的重查'), []);
  assert.ok(reads <= n, '每条笔记不应重新扫描数组查找 id');
  assert.equal(literalRefs([l], '3999')[0].note, 'n3999');
});

test('按句分段不丢文本；强制切分有重叠，增补跨界长引文和 Unicode 字符', async () => {
  const long =
    '导言。'.repeat(26) + '𠀀'.repeat(18) + '课程号字段需要排除重复值。' + 'a'.repeat(188) + '尾句';
  const slices = [...passages(long)];
  for (const part of slices) {
    assert.ok(part.length <= 100 && long.includes(part));
    assert.doesNotMatch(part, /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u);
  }
  assert.ok(slices.at(-1)?.endsWith('尾句'));
  const phrase = '在已经按日期完成排序的访问记录中查找最先出现错误日志的位置';
  const l = chapter('甲'.repeat(92) + phrase + '乙'.repeat(2000));
  const rows = await candidates([l], queryOf(phrase));
  const result = best(rows, undefined, 1);
  assert.ok(result[0].quote.includes(phrase));
  assert.ok(l.slides[0].text.includes(result[0].quote));
});

test('无可用 Worker 时只用明确的词面证据，不把当前页或单字重合当作命中', async () => {
  const l = chapter('目录', '第一节的摘要。'.repeat(1024) + '行缓冲策略需要换行符才能刷新。');
  const result = await findEvidence([l], '请解释一下行缓冲策略是什么？', { lesson: l.id, page: 0 });
  assert.equal(result.matched, true);
  assert.match(result.warning ?? '', /关键词/);
  assert.equal(result.choices[0].page, 1);
  assert.ok(result.choices[0].quote.includes('行缓冲策略'));
  for (const text of ['水的沸点是多少', '如何养好水仙花', '为什么', '  ']) {
    const none = await findEvidence([l], text, { lesson: l.id, page: 1 });
    assert.deepEqual(none.choices, []);
    assert.equal(none.matched, false);
  }
  assert.equal((await findEvidence([l], '行缓冲策略', undefined, 0)).matched, false);
  const circumference = await findEvidence([chapter('圆的周长等于直径乘以圆周率。')], '求圆的周长');
  assert.ok(circumference.matched);
  stopIndex();
});

test('跨课抽样覆盖弱词面候选；不让大课前 24 段或重复页脚挤掉第二门课', async () => {
  const a = chapter(
    ...Array.from({ length: 540 }, (_, i) => '第 ' + i + ' 号运动员穿越第一个赛段后，速度有多快？'),
  );
  const b = chapter('位移对时间求导得到瞬时速度。');
  const c = chapter(...Array(600).fill('图表来源：课堂讲义。'));
  const text = '车辆某一刻行驶得多快？';
  const rows = await candidates([a, c, b], queryOf(text));
  assert.ok(rows.some((row) => row.owner.lesson === b));
  assert.ok(rows.filter((row) => row.owner.lesson === c).length <= 1);
  assert.ok(rows.length <= 96 && rows.reduce((n, r) => n + Math.min(r.doc.length, 510) + 8, 0) <= 3400);
  // Isolate reranking from the actual packaged model (tested in Chromium).
  const simulated = rows.map((r) => (r.owner.lesson === b ? 0.76 : 0.29));
  const result = best(rows, simulated, 3);
  assert.equal(result[0].lesson, b.id);
  assert.equal(result[0].quote, b.slides[0].text);
});

test('相同原句优先焦点页，但无关焦点不加置信度；过滤弱匹配和同页重叠', async () => {
  const s = '反射系数是反射波与入射波振幅的比值。';
  const l = chapter(s, s, '无关章节。');
  const rows = await candidates([l], queryOf('反射系数'), { lesson: l.id, page: 1 });
  const selected = best(
    rows,
    rows.map(() => 0.31),
    10,
  );
  assert.equal(selected.length, 1);
  assert.equal(selected[0].page, 1);
  const irrelevant = await candidates([l], queryOf('煤炭运输价格是多少'), { lesson: l.id, page: 2 });
  assert.deepEqual(
    best(
      irrelevant,
      irrelevant.map(() => 0.39),
      5,
    ),
    [],
  );
  const partial = await candidates([chapter('同一学生在不同学期选择同一门课。')], queryOf('新学期的课程表'));
  assert.deepEqual(best(partial, [0.52], 5), []);
  const tail = await candidates(
    [chapter('实验过程的说明。'.repeat(8) + '共振频率取决于弹簧刚度。')],
    queryOf('共振频率'),
  );
  assert.ok(best(tail, undefined, 1)[0].quote.startsWith('共振频率'));
  const long = chapter('反射系数是一种指标。'.repeat(85));
  const parts = await candidates([long], queryOf('反射系数'));
  assert.equal(best(parts, undefined, 5).length, 1);
});

test('匹配完整技术标识且不混淆子串；WordPiece 使用本机大小写敏感词表', async () => {
  const l = chapter('discounted item', 'COUNT(course_id) 忽略空值。');
  const rows = await candidates([l], queryOf('count'));
  assert.deepEqual(
    best(rows, undefined, 5).map((s) => s.page),
    [1],
  );
  const token = wordpiece('[PAD]\n[UNK]\n[CLS]\n[SEP]\n教\n室\nA\n##bc\n，\n𠀀\n');
  assert.deepEqual(token('教室 Abc，𠀀'), [2, 4, 5, 6, 7, 8, 9, 3]);
  assert.deepEqual(token('abc'), [2, 1, 3]);
  assert.deepEqual(token(' \t\n'), [2, 3]);
  assert.deepEqual(token('Abc', 3), [2, 6, 3]);
  assert.deepEqual(token('教'.repeat(101) + '室', 128).slice(-2), [5, 3]);
  assert.throws(() => wordpiece('[CLS]'), /词表/);
});
