import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { align } from '../studio/src/alignment/index.ts';
import { reviewImport } from '../studio/src/combined/plan.ts';
import { newLesson, type Cue, type Slide } from '../studio/src/core/model.ts';
import { pageAt, timeline } from '../studio/src/core/timeline.ts';

// For these UTF-8 Markdown fixtures the bundled reader uses the same page
// separators and title extraction as Studio's plain reader. No browser needed.
const window = {} as {
  MGLecture: {
    readDeck(file: File): Promise<{ slides: Slide[] }>;
    readTranscript(file: File): Promise<Cue[]>;
  };
};
runInNewContext(readFileSync(new URL('../lecture.js', import.meta.url), 'utf8'), { window });
const seconds = (time: string) =>
  time.split(':').reduce((sum, part) => sum * 60 + Number(part.replace(',', '.')), 0);

for (const suite of ['studio-field', 'transfer-quiz']) {
  const dir = new URL('./classroom/' + suite + '/', import.meta.url);
  const { materials } = JSON.parse(readFileSync(new URL('cases.json', dir), 'utf8'));
  const file = (name: string) => new File([readFileSync(new URL(name, dir))], name);
  for (const material of materials)
    test(suite + ' ' + material.id + '：只导入课件和字幕，核对全部页首和逐句归页', async () => {
      const { slides } = await window.MGLecture.readDeck(file(material.markdown));
      const srt = file(material.srt);
      const cues = await window.MGLecture.readTranscript(srt);
      const plan = reviewImport(slides, { caption: { file: srt, cues } });
      const lesson = Object.assign(newLesson('实习', '记录', slides, 'jade', '2026-12-20'), plan.timing);
      const rows = timeline(lesson);
      const starts: number[] = material.pages.map((p: { start: string }) => seconds(p.start));
      const misplaced = Array.from(cues, (c, i) =>
        pageAt(lesson, c.start) === starts.findLastIndex((t) => t <= c.start) ? 0 : i + 1,
      ).filter(Boolean);
      if (process.env.ALIGNMENT_REPORT === '1')
        console.log(suite, material.id, JSON.stringify({ starts, rows, misplaced, review: plan.review }));
      assert.deepEqual(
        plan.pages.map((p) => p.row),
        rows,
      );
      assert.deepEqual(
        rows.map((r) => r.start),
        starts,
      );
      assert.deepEqual(misplaced, []);
      for (const row of rows) {
        if (row.method !== 'text') continue;
        assert.ok(row.evidenceAt! >= row.start && row.evidenceAt! < row.end);
        assert.ok(cues.some((c) => c.start === row.evidenceAt));
      }
    });
}

const spoken = (rows: [number, number, string][]) => rows.map(([start, end, text]) => ({ start, end, text }));

test('讲解中顺带提到上一页，不把本页开头截断', () => {
  const rows = align(
    [
      { title: '准备工作', text: '清扫镜头' },
      { title: '曝光参数', text: '测光，快门，光圈，感光度，直方图。' },
    ],
    spoken([
      [0, 6, '早上好。'],
      [10, 17, '先调曝光参数。'],
      [18, 25, '清扫镜头后，固定光圈再测光。'],
      [27, 36, '再调一次曝光参数。'],
      [38, 45, '曝光参数包括快门、光圈和感光度。'],
    ]),
  );
  assert.equal(rows[1].start, 10);
  assert.equal(rows[1].evidenceAt, 38);
});

test('按整课字幕节奏判断停顿；频繁的短空档不同于长静音', () => {
  const slides = [
    { title: '序言', text: '' },
    { title: '正投影法', text: '水平投影，侧面投影。' },
  ];
  const input = spoken([
    [0, 10, '序言。'],
    [14, 24, '先读要求。'],
    [28, 38, '分好组了吗？'],
    [42, 52, '水平投影。'],
    [56, 66, '再来看看侧面投影。'],
    [70, 80, '这就是正投影法，刚才画了水平投影和侧面投影。'],
  ]);
  assert.equal(align(slides, input)[1].start, 42);
  const pause = input.map((c, i) => (i < 4 ? c : { ...c, start: c.start + 20, end: c.end + 20 }));
  assert.equal(align(slides, pause)[1].start, 76);
  assert.equal(align(slides, input, { anchors: { 0: 47 } })[1].start, 56);
  assert.equal(align(slides, input, { anchors: { 1: 61 } })[1].start, 61);
});

test('句首带出新标题，句尾回顾旧标题；只推定页首，保留后续证据', () => {
  const slides = [
    { title: '开场', text: '构图' },
    { title: '色彩选择', text: '深浅对比' },
    { title: '分层构图', text: '前景、后景' },
    { title: '小结', text: '' },
  ];
  const input = spoken([
    [0, 7, '开场'],
    [10, 17, '色彩选择，深浅对比。'],
    [19, 26, '构图怎么做？色彩选择刚才讲过。'],
    [27, 33, '分层构图，先画前景、后景。'],
    [35, 40, '小结。'],
  ]);
  for (const cues of [input, input.map((c) => ({ ...c, text: c.text.replace(/\p{P}/gu, '') }))]) {
    const row = align(slides, cues)[2];
    assert.equal(row.start, 19);
    assert.equal(row.evidenceAt, 27);
    assert.ok(row.confidence < 0.55);
  }
});

test('没有标点的口语预告不能把下一页提前，当前页原文仍然可用', () => {
  const slides = [
    { title: '开场', text: '' },
    { title: '交接分组', text: '' },
    { title: '现场核对', text: '逐本复查' },
  ];
  const rows = align(
    slides,
    spoken([
      [0, 7, '开场'],
      [9, 16, '现在交接分组稍后现场核对并逐本复查'],
      [18, 27, '换到桌子右侧'],
      [30, 39, '逐本复查'],
    ]),
  );
  assert.deepEqual(
    rows.map((r) => r.start),
    [0, 9, 30],
  );
  assert.match(rows[1].reason, /交接分组/);
  assert.match(rows[2].reason, /逐本复查/);
});

test('弱片段需要上下文：单字替换仅弱匹配，只有一个重合词不抢走前句', () => {
  const slides = [
    { title: '课前说明', text: '备用纸' },
    { title: '热身', text: '' },
    { title: '刻印', text: '按下印章。观察纹路。' },
  ];
  const input = spoken([
    [0, 6, '课前说明'],
    [9, 17, '热身'],
    [18, 23, '备用纸上按下图章。'],
    [25, 36, '刻印完了，观察纹路。'],
  ]);
  const row = align(slides, input)[2];
  assert.equal(row.start, 18);
  assert.equal(row.evidenceAt, 25);
  assert.ok(row.confidence < 0.55);
  assert.doesNotMatch(row.reason, /按下印章|按下图章/);
  const other = input.map((c, i) => (i === 2 ? { ...c, text: '备用纸上按下按钮。' } : c));
  assert.equal(align(slides, other)[2].start, 25);
});
