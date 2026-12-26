import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import type { Anchor, Cue, Slide } from '../studio/src/core/model.ts';
import { align, suggestPhoto } from '../studio/src/alignment/index.ts';
import { sql } from '../tools/perception/course.ts';

type Aligner = (
  slides: Slide[],
  cues: Cue[],
  options: { duration: number; anchors: Record<string, number> },
) => Anchor[];
type Example = { name: string; slides: Slide[]; cues: Cue[]; starts: number[]; duration: number };
const old = { window: {} } as {
  window: {
    MGLecture: { align: Aligner; pageAt: (r: Anchor[], t: number) => number };
    MGSample: Pick<Example, 'cues' | 'starts' | 'duration'>;
  };
};
for (const file of ['lecture.js', 'sample.js'])
  runInNewContext(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), old);
const baseline = old.window.MGLecture.align;
// Real local worker output for assets/lecture.wav, not the corrected captions.
// See docs/ALIGNMENT.md for the capture conditions.
const asr: Cue[] = [
  { start: 0, end: 1.48, text: '先看选课表' },
  { start: 2.12, end: 6.44, text: '设学校允许重修一行记录代表一次选课' },
  { start: 7.32, end: 12.0881875, text: '请想一想记录条数就等于学生选过的课程数吗' },
  { start: 12.9681875, end: 18.0081875, text: '聚合函数里的抗统计的是行数还是非空值' },
  { start: 18.8663125, end: 20.9063125, text: '星号统计所有行' },
  { start: 21.3063125, end: 25.4263125, text: '指定一列时这一列为空的行不计入结果' },
  { start: 26.2263125, end: 28.386312500000003, text: '小林重修了数据库' },
  { start: 28.674125, end: 31.954125, text: '两条记录算几门不同的课程' },
  { start: 32.83412500000001, end: 34.754125, text: '按行技术是两次' },
  { start: 35.034125, end: 38.994125, text: '先对课程号去重才知道是同一门课' },
  { start: 39.87412500000001, end: 44.598125, text: '试着把第二条改成另一门课两个数字会怎么变' },
  { start: 45.358125, end: 50.958125, text: '如果某位学生一门课也没有选左连接仍会保留这个学生' },
  { start: 51.713375000000006, end: 54.953375, text: '这时选课表一侧的课程号为空' },
  { start: 55.31337500000001, end: 59.833375000000004, text: '用星号计数会得到一用课程号计数得到零' },
  { start: 60.66375000000001, end: 63.143750000000004, text: '现在来做一个迁移练习' },
  { start: 63.58375000000001, end: 66.66375000000001, text: '图书馆允许同一本书续借多次' },
  { start: 67.50375, end: 72.38375, text: '查询每位读者借过多少种书时应该按捺一列去重' },
  { start: 72.66375, end: 74.34375, text: '先不要看提示' },
];

function lines(rows: [number, number, string][]): Cue[] {
  return rows.map(([start, end, text]) => ({ start, end, text }));
}

// Synthetic held-out lesson authored before the first alignment run.
// Includes a silent drawing page, false starts, ASR substitutions and a pause.
const optics: Example = {
  name: '光学·合成保留',
  slides: [
    { title: '探究光的反射', text: '激光灯、平面镜、纸板。入射光线和反射光线分别在哪一侧？' },
    { title: '光路可逆', text: '反射光线反向照射，原路返回，交换入射角与反射角。' },
    { title: '平面镜成像', text: '等大、等距、虚像。用玻璃板和蜡烛寻找像的位置。' },
    { title: '作图步骤', text: '示意图' },
    { title: '水中的铅笔', text: '界面处出现折射。水中铅笔看似弯折，折射角随入射角变化。' },
    { title: '折射定律', text: '空气和水的界面，两种介质中的传播速度不同。入射角和折射角。' },
    { title: '全反射与临界角', text: '光从水斜射入空气，入射角超过临界角，不再有折射光线。' },
    { title: '光纤传输', text: '光导纤维通过全反射传输信号。弯折半径过小会怎样？' },
  ],
  duration: 138,
  starts: [0, 17.5, 33.6, 47.2, 55.4, 77.1, 96.5, 119.4],
  cues: lines([
    [0, 2.1, '先把上节课的实验器材拿出来'],
    [3.8, 9, '探究光的反射把纸板立在镜子前'],
    [9.7, 14.6, '入射光线在左边看反射光线在不在右边'],
    [15, 15.8, '坐后面的能看清吗'],
    [17.5, 21.4, '交换一下两条光线让它原路返回'],
    [22, 26, '所以这里的光路可逆'],
    [28.4, 31.5, '接下来还是拿出平面镜'],
    [33.6, 39.2, '拿玻璃板和蜡竹找找相的位置'],
    [40, 45, '平面镜成像里要注意虚像跟实物是等大的'],
    [47.2, 48.7, '大家跟我画一下'],
    [55.4, 58.4, '水里的铅笔好像弯折了'],
    [59, 64, '看这张图水中铅笔看似弯折'],
    [64.2, 69, '这是从一种介质到另一种介质时发生折射'],
    [77.1, 81, '空气和水的界面上还会看到什么'],
    [82.8, 89, '折射定律是说入射角和折射角之间的关系'],
    [90, 93, '先想想刚才水里的铅笔'],
    [96.5, 99.8, '什么叫全反射和临界角'],
    [101, 108, '在水里逐渐增大入射角超过临界角就会看到'],
    [109.6, 114.3, '现在不能看到折射光线'],
    [119.4, 123, '光导纤维大家听说过吗'],
    [124, 128, '光纤传输就是利用全反射传输信号'],
    [130, 136, '回顾一下光路可逆和平面镜成像'],
  ]),
};
const examples: Example[] = [
  { name: 'SQL·校对', slides: sql, ...old.window.MGSample },
  { name: 'SQL·本机ASR', slides: sql, ...old.window.MGSample, cues: asr },
  optics,
];

function evaluate(example: Example, fn: Aligner) {
  const { slides, cues, starts, duration } = example;
  const rows = fn(slides, cues, { duration, anchors: {} });
  const error = rows.map((r, i) => Math.abs(r.start - starts[i]));
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  return { rows, error, mae: mean(error), changes: mean(error.slice(1)) };
}
function checkTimeline(rows: Anchor[], duration: number) {
  assert.equal(rows.at(-1)?.end, duration);
  for (const [i, r] of rows.entries()) {
    assert.ok(r.start >= 0 && r.end > r.start);
    assert.ok(r.confidence >= 0 && r.confidence <= 1);
    if (i) assert.equal(rows[i - 1].end, r.start);
  }
}
const report = process.env.ALIGNMENT_REPORT === '1';
for (const example of examples)
  test(example.name + ' — page starts without manual anchors', () => {
    const equal = evaluate(example, (slides, _cues, opts) => align(slides, [], opts));
    const before = evaluate(example, baseline);
    const after = evaluate(example, align);
    if (report) {
      console.log(
        example.name,
        JSON.stringify({
          expected: example.starts,
          equalMAE: equal.mae,
          before: {
            mae: before.mae,
            changes: before.changes,
            starts: before.rows.map((r) => r.start),
            error: before.error,
          },
          after: { mae: after.mae, changes: after.changes, rows: after.rows, error: after.error },
        }),
      );
    }
    assert.equal(after.rows.length, example.slides.length);
    checkTimeline(after.rows, example.duration);
    assert.ok(after.changes < before.changes);
    assert.ok(after.mae < equal.mae);
  });

const slidesOf = (...titles: string[]) => titles.map((title) => ({ title, text: '' }));
test('legacy page boundaries, unmatched interpolation and missing final end', () => {
  const slides = slidesOf('选课记录', '复习图示', '课程号去重', 'COUNT统计');
  const cues = lines([
    [0, 8, '选课记录'],
    [8, 40, '其他'],
    [40, 50, '课程号去重'],
    [50, 50, 'COUNT统计'],
  ]);
  const rows = align(slides, cues, { duration: 90 });
  assert.deepEqual(
    rows.map((r) => r.start),
    [0, 20, 40, 50],
  );
  assert.deepEqual(
    rows.map((r) => r.method),
    ['text', 'estimate', 'text', 'text'],
  );
  assert.equal(rows[1].confidence, 0);
  assert.deepEqual(
    [39.99, 40, 90, 91].map((t) => old.window.MGLecture.pageAt(rows, t)),
    [1, 2, 3, -1],
  );
  assert.equal(align(slides, cues).at(-1)?.method, 'text');
});
test('manual pins outrank automatic suggestions and must leave positive intervals', () => {
  const slides = slidesOf('导言', '归纳', '练习');
  const cues = lines([
    [0, 10, '导言'],
    [10, 40, '归纳'],
    [40, 40, '练习'],
  ]);
  const rows = align(slides, cues, { anchors: { 0: 3, 1: 24 }, duration: 60 });
  assert.equal(old.window.MGLecture.pageAt(rows, 2), -1);
  assert.equal(rows[1].method, 'manual');
  assert.deepEqual(
    rows.map((t) => t.start),
    [3, 24, 40],
  );
  assert.deepEqual(
    align(slides, [], { duration: 90 }).map((t) => t.start),
    [0, 30, 60],
  );
  assert.throws(() => align(slides, cues, { anchors: { 0: 12, 1: 5 } }), /冲突/);
  assert.throws(() => align(slides, cues, { duration: 10, anchors: { 2: 22 } }), /冲突/);
  assert.throws(() => align(slides, cues, { duration: 60, anchors: { 2: 60 } }), /冲突/);
  assert.throws(() => align(slides, cues, { duration: 60, anchors: { 1: 0 } }), /冲突/);
  assert.throws(() => align(slides, cues, { duration: 60, anchors: { 4: 7 } }), /校正/);
});
test('ordered chain never crosses a manual boundary; adding and removing it is reversible', () => {
  const original = align(sql, asr, { duration: examples[0].duration });
  const pins = { 4: examples[0].starts[4] };
  const fixed = align(sql, asr, { duration: examples[0].duration, anchors: pins });
  assert.equal(fixed[4].start, pins[4]);
  assert.equal(fixed[4].confidence, 1);
  assert.equal(fixed[4].method, 'manual');
  assert.equal(original[4].method, 'text');
  assert.deepEqual(align(sql, asr, { duration: examples[0].duration, anchors: {} }), original);
  checkTimeline(fixed, examples[0].duration);
  const drawing = align(optics.slides, optics.cues, { duration: optics.duration, anchors: { 3: 47.2 } });
  assert.equal(align(optics.slides, optics.cues, { duration: optics.duration })[3].method, 'estimate');
  if (report)
    console.log(
      'manual',
      fixed.map((r) => r.start),
      drawing.map((r) => r.start),
    );
  assert.equal(drawing[3].start, 47.2);
  assert.ok(drawing.slice(0, 3).every((r) => r.end <= 47.2));
  assert.ok(drawing.slice(4).every((r) => r.start > 47.2));
});
test('a later cluster beats an isolated preview across a long silence', () => {
  const slides = slidesOf('绪论', '金融曲线', '分析模型', '综合案例');
  const cues = lines([
    [0, 2, '绪论'],
    [5, 7, '一会儿看金融曲线'],
    [19, 21, '金融曲线'],
    [22, 25, '再看金融曲线'],
    [41, 45, '分析模型'],
    [52, 57, '综合案例'],
  ]);
  const rows = align(slides, cues, { duration: 60 });
  assert.equal(rows[1].start, 19);
  assert.match(rows[1].reason, /金融曲线/);
  assert.ok(rows[1].evidenceAt! >= 19);
});
test('no duplicate ownership, order dependence, or evidence fabricated from empty and shared text', () => {
  const slides = slidesOf('空气传热', '熔点测量', '温度变化');
  const cues = lines([
    [20, 24, '温度变化'],
    [0, 5, '空气传热'],
    [20, 23, '熔点测量'],
  ]);
  const rows = align(slides, cues, { duration: 40 });
  assert.equal(rows.filter((r) => r.start === 20 && r.method === 'text').length, 1);
  assert.equal(cues[0].start, 20);
  checkTimeline(rows, 40);
  assert.deepEqual(align([], []), []);
  const same = slidesOf('相同标题', '相同标题', '相同标题');
  assert.ok(align(same, lines([[7, 10, '相同标题']])).every((x) => x.method === 'estimate'));
  assert.throws(() => align(slides, lines([[NaN, 0, '坏时间']])), /时间/);
  assert.throws(() => align(slides, [], { duration: -3 }), /时长/);
});
test('photo suggestions separate strong, weak, ambiguous, and absent evidence', () => {
  const slides = slidesOf('导数定义', '切线斜率', '积分');
  const photo = suggestPhoto(slides, '切 线 斜 率');
  assert.equal(photo?.page, 1);
  assert.ok(photo!.confidence >= 0.55);
  assert.match(photo!.reason, /切线斜率/);
  const weak = suggestPhoto(slides, '积分');
  assert.equal(weak?.page, 2);
  assert.ok(weak!.confidence < 0.55);
  assert.equal(suggestPhoto(slides, '积分与球面几何 导数定义 切线斜率'), null);
  assert.equal(suggestPhoto(slides, '没有相关术语'), null);
  assert.equal(suggestPhoto(slides, ' '), null);
  assert.equal(suggestPhoto([], '切线斜率'), null);
  assert.equal(suggestPhoto(slidesOf('重复课件', '重复课件', '首页'), '重复课件'), null);
});
// Actual model outputs on seven controlled JPEGs. Deliberately retain
// line breaks, punctuation substitutions, and a spurious trailing "o".
const ocr = [
  '一行记录代表什么？\n选课表中，一行代表一次选课行为。允许重修时，同\n一个人可以在两个学期选择同一门课。',
  'COUNT 如何处理空值?\nCOUNT(*) 统计所有行，COUNT(co\nurse_id) 跳过课程号为 NULL 的行',
  '重修一门课，该怎么数?\n同一学生在两个学期选择了同一门课。COUNT(\n*) 数选课记录，COUNT(DISTINCT\ncourse_id) 对非空课程号去重后计数\no',
  '没选课，为什么还有一行？\n学生表 LEFT JOIN 选课表，没选课的同\n学也会保留一行。右侧的课程号为 NULL，此时\nCOUNT(*)得到1，COUNT(co\nurse_id) 得到 0。',
  '换到图书馆试一试\n每次续借都会写入一条新记录。按读者分组，如何统\n计每人借过的不同书目数？书目编号为 book_\nid.',
  '数据库系统\nCOUNT 统计 课程号 选课表',
  '课堂练习\n太阳高度角与地球自转',
];
test('OCR from a different moment suggests the page, never changes where the note was taken', () => {
  const rows = align(sql, asr, { duration: examples[0].duration });
  const takenAt = 15;
  const current = old.window.MGLecture.pageAt(rows, takenAt);
  assert.equal(current, 1);
  const suggestions = ocr.map((x) => suggestPhoto(sql, x));
  if (report) console.log('OCR', JSON.stringify(suggestions));
  assert.deepEqual(
    suggestions.map((s) => s?.page ?? null),
    [0, 1, 2, 3, 4, null, null],
  );
  const bodies = ocr.slice(0, 5).map((x) => suggestPhoto(sql, x.slice(x.indexOf('\n') + 1)));
  if (report) console.log('OCR without heading line', JSON.stringify(bodies));
  assert.deepEqual(
    bodies.map((s) => s?.page ?? null),
    [0, 1, 2, 3, 4],
  );
  assert.equal(old.window.MGLecture.pageAt(rows, takenAt), current);
  const suggested = suggestions[2]!;
  assert.ok(suggested.page !== current);
  assert.ok(suggested.confidence >= 0.55);
  assert.match(suggested.reason, /重修|去重|DISTINCT|同一学生/);
  assert.ok(rows[suggested.page].start > takenAt);
});
test('large sparse deck maintains the final page and avoids a full score matrix', () => {
  const n = report ? 20000 : 2000;
  const slides = Array.from({ length: n }, (_, i) => ({
    title: '专题 UNIT' + i,
    text: '大课件通用页眉 单元主题及练习 第' + i + '页',
  }));
  const cues = Array.from({ length: n * 5 }, (_, i) => ({
    start: i * 5,
    end: i * 5 + 2,
    text: i % 5 === 0 ? '进入下个专题 UNIT' + i / 5 : '大课件通用页眉单元主题',
  }));
  const start = performance.now();
  const rows = align(slides, cues, { duration: n * 25 });
  if (report) console.log('sparse', n, cues.length, Math.round(performance.now() - start), 'ms');
  assert.ok(rows.every((r, i) => r.method === 'text' && r.start === i * 25));
  checkTimeline(rows, n * 25);
});
