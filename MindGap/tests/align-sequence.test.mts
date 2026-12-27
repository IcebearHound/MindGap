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

for (const suite of ['studio-field', 'transfer-quiz', 'field-lesson']) {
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
        if (row.reason.includes('停顿')) assert.ok(row.confidence < 0.55);
      }
      if (suite === 'field-lesson') {
        // Pin a proposed start, not a timestamp read from the answer key.
        const page = Math.floor(rows.length / 2);
        const pinned = align(slides, cues, { anchors: { [page]: rows[page].start } });
        assert.equal(pinned[page].method, 'manual');
        assert.deepEqual(
          pinned.map((r) => r.start),
          rows.map((r) => r.start),
        );
        // Keep every word and start; remove only the gaps on a separate copy.
        const continuous = cues.map((c, i) => ({ ...c, end: cues[i + 1]?.start ?? c.end }));
        const control = align(slides, continuous);
        assert.ok(!control.some((r) => r.reason.includes('停顿')));
        const correct = cues.filter(
          (c) =>
            control.findLastIndex((r) => r.start <= c.start) === starts.findLastIndex((t) => t <= c.start),
        ).length;
        const strongErrors = control.filter((r, i) => r.start !== starts[i] && r.confidence >= 0.55).length;
        assert.ok(correct >= (material.id === 'A' ? 30 : 29));
        assert.equal(strongErrors, 0);
        if (process.env.ALIGNMENT_REPORT === '1') {
          console.log(
            suite,
            material.id,
            '无空档',
            JSON.stringify({ correct, strongErrors, starts: control.map((r) => r.start) }),
          );
        }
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

const workshop = [
  { title: '勘察场地', text: '木板' },
  { title: '清洁表面', text: '污垢' },
  { title: '固定支架', text: '螺栓、背衬' },
  { title: '检查平衡', text: '重心。水平仪。调整四个角的高度。' },
];
function practice(
  lines: Record<number, string> = {},
  gaps: Record<number, number> = { 4: 1, 8: 1.5, 12: 2 },
) {
  const script = [
    '勘察场地',
    '先别动',
    '还有呢',
    '可以了',
    '清洁表面',
    '这样行吗',
    '还有呢',
    '可以了',
    '固定支架',
    '听到了吧',
    '摆好了吗',
    '可以了',
    '重心往哪儿跑？',
    '手先松开试试看。',
    '检查平衡，调整四个角的高度。',
    '下课。',
  ];
  let tail = 0;
  return script.map((line, i) => {
    const start = tail + (i ? (gaps[i] ?? 0.25) : 0);
    tail = start + 3 + (i % 3) / 5;
    return { start, end: tail, text: lines[i] ?? line };
  });
}

test('两次独立换页印证本课节奏；额外的停顿不占页，回找只算弱线索', () => {
  const cues = practice({}, { 2: 1, 4: 1.1, 8: 1.5, 12: 2 });
  const rows = align(workshop, cues);
  assert.deepEqual(
    rows.map((r) => r.start),
    [0, 4, 8, 12].map((i) => cues[i].start),
  );
  assert.equal(rows[3].evidenceAt, cues[14].start);
  assert.match(rows[3].reason, /停顿.*检查平衡/);
  assert.ok(rows[3].confidence < 0.55);
  const pin = cues[12].start + 0.7;
  const manual = align(workshop, cues, { anchors: { 3: pin } })[3];
  assert.equal(manual.start, pin);
  assert.equal(manual.confidence, 1);
  assert.equal(align(workshop, cues, { anchors: { 2: pin } })[3].start, cues[14].start);
});

test('孤立停顿、沉默、预告、准备动作、前页内容和无关对话都不能代替证据', () => {
  for (const cues of [
    practice({}, { 8: 1.5, 12: 2 }),
    practice({}, { 4: 1, 8: 1.5, 12: 8 }),
    practice({ 12: '稍后再讲重心。' }),
    practice({ 12: '大家先拿出量重心的仪器。' }),
    practice({ 13: '固定支架用的是螺栓。' }),
    practice({ 12: '这两位同学先放下包。' }),
  ])
    assert.equal(align(workshop, cues)[3].start, cues[14].start);
  const omitted = align(workshop, practice({ 14: '打铃了吗？' }))[3];
  assert.equal(omitted.method, 'estimate');
  assert.equal(omitted.confidence, 0);
});

test('句中停顿不截断明确标题或独有正文，远隔几句的正文匹配提示复核', () => {
  for (const line of ['检查平衡。', '调整四个角的高度。']) {
    const cues = practice({ 11: line });
    assert.equal(align(workshop, cues)[3].start, cues[11].start);
  }
  const cues = practice({ 10: '调整四个角。', 11: '水平仪。' });
  const row = align(workshop, cues)[3];
  assert.equal(row.start, cues[10].start);
  assert.equal(row.evidenceAt, cues[14].start);
  assert.ok(row.confidence < 0.55);
});

test('短标题后有独立正文词，比稍后孤立出现的另一页标题更可靠', () => {
  const slides = [
    { title: '班级公告', text: '' },
    { title: '相机', text: '' },
    { title: '夜景', text: '脚架' },
    { title: '课后作业', text: '夜景' },
  ];
  const cues = spoken([
    [0, 11, '班级公告。'],
    [11, 16, '夜景。'],
    [16, 20, '别忘记脚架。'],
    [20, 24, '相机。'],
    [24, 42, '随时可以来借。'],
    [42, 50, '课后作业。'],
  ]);
  const rows = align(slides, cues);
  assert.equal(rows[1].method, 'estimate');
  assert.equal(rows[2].start, 11);
  assert.equal(rows[2].evidenceAt, 16);
  assert.ok(rows[2].confidence < 0.55);
  assert.match(rows[2].reason, /夜景.*脚架/);
  const gap = cues.map((c, i) => (i === 2 ? { ...c, text: '多云。' } : c));
  assert.equal(align(slides, gap)[1].start, 20);
});

test('转场不依赖字幕空档；不能盖过仍在讲的上一页或明确正文', () => {
  const cues = practice({ 12: '现在重心往哪儿跑？' }, {});
  for (let i = 1; i < cues.length; i++) cues[i - 1].end = cues[i].start;
  const row = align(workshop, cues)[3];
  assert.equal(row.start, cues[12].start);
  assert.equal(row.evidenceAt, cues[14].start);
  assert.match(row.reason, /转场/);
  assert.ok(row.confidence < 0.55);
  const prior = cues.map((c, i) => (i === 12 ? { ...c, text: '现在给固定支架再加一个螺栓。' } : c));
  assert.equal(align(workshop, prior)[3].start, cues[14].start);
});

test('单页缺少逐字命中时，邻字颠倒只作弱提示，重复或预告仍然留空', () => {
  const slides = [
    { title: '菜单设计', text: '' },
    { title: '海鲜选购', text: '' },
    { title: '鱼虾蟹', text: '' },
    { title: '清洗步骤', text: '' },
  ];
  const cues = spoken([
    [0, 5, '菜单设计。'],
    [5, 12, '海鲜选购。'],
    [12, 18, '大家记一下。'],
    [18, 24, '先分一分鱼蟹虾。'],
    [24, 31, '慢慢来。'],
    [31, 39, '清洗步骤。'],
  ]);
  const row = align(slides, cues)[2];
  assert.equal(row.start, 18);
  assert.equal(row.evidenceAt, 18);
  assert.ok(row.confidence < 0.55);
  assert.match(row.reason, /鱼蟹虾.*鱼虾蟹/);
  const repeated = cues.map((c, i) => (i === 4 ? { ...c, text: '鱼蟹虾。' } : c));
  assert.equal(align(slides, repeated)[2].method, 'estimate');
  const preview = cues.map((c, i) => (i === 3 ? { ...c, text: '稍后再讲鱼蟹虾。' } : c));
  assert.equal(align(slides, preview)[2].method, 'estimate');
  assert.equal(align(slides, cues, { anchors: { 1: 20 } })[2].method, 'estimate');
});

test('没有共同词组的引入句须更接近本页；不能把散字拼成引文', () => {
  const slides = [
    { title: '帐篷搭建', text: '' },
    { title: '山林露营', text: '防风火种' },
    { title: '整理行李', text: '' },
  ];
  const cues = spoken([
    [0, 6, '帐篷搭建。'],
    [6, 12, '山里林间入夜风大。'],
    [12, 18, '露营。'],
    [18, 23, '整理行李。'],
  ]);
  const row = align(slides, cues)[1];
  assert.equal(row.start, 6);
  assert.equal(row.evidenceAt, 12);
  assert.ok(row.confidence < 0.55);
  assert.doesNotMatch(row.reason, /山林|山里|防风/);
  const other = cues.map((c, i) => (i === 1 ? { ...c, text: '山里林间。' } : c));
  assert.equal(align(slides, other)[1].start, 12);
});
