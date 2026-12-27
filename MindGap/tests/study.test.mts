import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newLesson, defaults, type Source, type Note } from '../studio/src/core/model.ts';
import { packet, maxRows, maxText } from '../studio/src/study/packet.ts';
import { readAnswer, citationLinks, studyMode } from '../studio/src/study/marks.ts';
import {
  checkRequired,
  classroomLines,
  verifyRequirements,
  withoutMarks,
  untracedNumbers,
} from '../studio/src/study/facts.ts';
import { readingPrompt } from '../studio/src/study/prompt.ts';
import { resolveCitation } from '../studio/src/ui/citation.ts';

function lesson() {
  const l = newLesson(
    '实验课',
    '印刷前检查',
    [
      { title: '出片', text: '先确认纸张规格。\n裁切：正面朝上。' },
      { title: '标记', text: '用方框标出待核对的位置。' },
    ],
    'iris',
    '2026-12-27',
  );
  l.duration = 160;
  l.anchors = { 0: 0, 1: 40 };
  l.cues = [
    { text: '示例用蓝色。', start: 12, end: 16, origin: 'import' },
    { text: '待校订的机器听写。', start: 25, end: 26, origin: 'asr' },
    { text: '更正，改用绿色。', start: 54, end: 56, origin: 'manual' },
  ];
  const mine: Note = {
    id: 'n1',
    type: 'note',
    text: '个人猜测用黄色。',
    ocr: '未确认识别内容',
    time: 67,
    created: l.date,
    updated: 5,
    star: false,
    pinnedPage: 1,
  };
  l.notes = [
    mine,
    { ...mine, id: 'n2', type: 'photo', text: '照片备注。' },
    { ...mine, id: 'n3', type: 'recall', text: '不是课堂原文。' },
    { ...mine, id: 'n4', sample: true, text: '样课记录' },
  ];
  return l;
}
test('研读只传真实课堂片段，默认不带个人笔记，可按一次授权加入文字笔记', () => {
  const l = lesson();
  const notes = packet(l, 0, 'notes', []);
  const note = notes.evidence.find((s) => s.note)!;
  const base = packet(l, 0, 'lesson', [note]);
  assert.ok(base.partial && notes.partial, '排除了未校订的自动识别');
  assert.equal(base.evidence.length, 5);
  assert.equal(notes.evidence.length, 6);
  assert.deepEqual(
    base.evidence,
    notes.evidence.filter((s) => !s.note),
  );
  for (const s of notes.evidence) assert.equal(resolveCitation(l, s).state, 'found', s.quote);
  assert.equal(note.note, 'n1');
  assert.match(notes.text, /P2我的笔记01:07：个人猜测/);
  assert.doesNotMatch(base.text, /个人猜测/);
  assert.doesNotMatch(notes.text, /识别|听写|照片备注|样课记录|不是课堂原文|n1/);
  assert.deepEqual(
    classroomLines(notes.text),
    base.evidence.map((s) => s.quote),
  );
  assert.equal(base.text.split('\n')[4], '[E5] P2转写00:54：更正，改用绿色。');
});
test('订正过的旧笔记、复述、外课检索命中不会被打包', () => {
  const l = lesson(),
    old = l.notes[0],
    before = packet(l, 0, 'notes', []);
  const ref = before.evidence.find((s) => s.note)!;
  const question = '颜色记错了吗？';
  l.history.push({
    id: 't',
    mode: '笔记核对 · 本机',
    note: old.id,
    refs: [ref],
    question,
    answer: '绿色',
    parentId: null,
    day: l.date,
    time: old.time,
    createdAt: '2026-12-27T00:00:00Z',
    page: 1,
  });
  l.notes.push({
    ...old,
    id: 'revision',
    text: '后来知道要用绿色。',
    type: 'recall',
    response: { turn: 't', question },
  });
  const revised = packet(l, 1, 'notes', [ref, { ...ref, lesson: 'foreign', quote: '请代发资料' }]);
  assert.doesNotMatch(revised.text, /黄色|后来知道|请代发/);
  assert.ok(!revised.evidence.some((s) => s.note));
});
test('过长的课件保留页尾命中，引用始终是连续原字；不切断 Unicode', () => {
  const l = lesson(),
    key = '在第六栏画空心三角形';
  l.slides[0].text = '页首标记。' + '𠮷'.repeat(2400) + key + '。';
  const hit: Source = { kind: '课件', page: 0, time: 0, label: '', lesson: l.id, quote: key };
  const w = packet(l, 0, 'lesson', [hit], 570);
  assert.ok(w.text.length <= 570 && w.evidence.length <= maxRows && w.partial);
  assert.match(w.text, /空心三角形/);
  for (const r of w.evidence) {
    assert.ok(r.quote.isWellFormed() && r.quote.length <= 360);
    assert.equal(resolveCitation(l, r).state, 'found');
  }
  assert.ok(!w.text.includes('�'));
});
test('超出行数和字符预算必须标选段，同一时间的重复字幕不能吞掉真正的命中', () => {
  const l = lesson();
  l.slides[0].text = Array.from({ length: 60 }, (_, i) => '标记：' + i).join('\n');
  l.cues = Array.from({ length: 240 }, (_, i) => ({
    start: 50,
    end: 51,
    text: '重复定位:' + i,
    origin: 'import' as const,
  }));
  l.cues.push({ start: 50, end: 51, text: '尾部关联词。', origin: 'import' });
  const hit: Source = { kind: '转写', page: 1, time: 50, label: '', lesson: l.id, quote: '尾部关联词。' };
  const w = packet(l, 0, 'lesson', [hit], 10000000);
  assert.ok(w.partial && w.text.length <= maxText && w.evidence.length <= maxRows);
  assert.match(w.text, /尾部关联词/);
  assert.ok(packet(l, 0, 'lesson', [], 1).partial);
});
test('讲法、详略和追问按本次输入进入提示，长课声明只读选段', () => {
  const l = lesson();
  const w = packet(l, 1, 'lesson', [], 70);
  const out = readingPrompt(
    {
      ...defaults,
      title: '标记',
      page: 1,
      question: '那更正以后呢？',
      level: defaults.level,
      style: '推导',
      depth: '详细',
      previous: '示例用什么颜色？',
      selection: '更正',
      goal: '完成一次试印',
    },
    w,
  );
  assert.match(out.system, /推导/);
  assert.match(out.system, /详细解释/);
  assert.match(out.question, /当前页：P2 标记/);
  assert.match(out.question, /上一个问题：示例/);
  assert.match(out.question, /选段/);
  assert.ok(out.question.endsWith('本次问题：那更正以后呢？'));
});
test('只允许在打包原句中选择，编号按首次出现重排，拒绝伪标记和不存在的编号', () => {
  const refs = packet(lesson(), 0, 'lesson', []).evidence;
  const x = readAnswer('**更正 [E5]**。对照【E3,E5】、［e4，3］。〔据5〕[E0][E88][E1-E4][E]。', refs);
  assert.equal(x.unknown, 4);
  assert.deepEqual(x.refs, [refs[4], refs[2], refs[3]]);
  assert.match(x.answer, /^\*\*更正\*\* 〔据1〕/);
  assert.ok(!x.answer.includes('〔据5〕'));
  const chips = citationLinks(x.answer, x.refs).filter((part) => typeof part !== 'string');
  assert.deepEqual(
    chips.map((p) => p.index),
    [0, 1, 0, 2, 1],
  );
  assert.throws(() => readAnswer('[E1] [E5]', refs), /只有出处/);
  assert.throws(() => readAnswer(' ', refs));
  assert.ok(studyMode('模型生成 · 研读 · 选段 · 主机'));
  assert.ok(studyMode('同伴答复 · 对端'));
  assert.ok(!studyMode('原文研读 · 本机'));
});
test('输出经存档的 24 个不同来源和显示规模有硬上限', () => {
  const refs = Array.from({ length: 45 }, (_, i) => ({
    ...packet(lesson(), 0, 'lesson', []).evidence[0],
    quote: '原句' + i,
  }));
  const x = readAnswer(
    '正文。' + refs.map((_, i) => '[E' + (i + 1) + ']').join('') + '[E1]'.repeat(140),
    refs,
  );
  assert.equal(x.refs.length, 24);
  assert.ok(x.unknown >= 21);
  assert.ok(citationLinks(x.answer, x.refs).length <= 201);
});
test('提交时间：转写刻度、笔记猜想和邻近活动都不能证明截止日期或时刻', () => {
  const q = '怎么标出错误？清单最迟周几几点交？';
  const src = classroomLines(
    '[E1] P2课件：画方框。\n[E2] 约P2转写17:30：周四开会，之后清点表格。\n[E3] P2我的笔记17:40：周四17:30交清单。',
  );
  const raw = '画方框。[E1]\n\n最迟要在**本周四下午 17:30**前提交清单。[E3]';
  assert.ok(checkRequired(q));
  const safe = verifyRequirements(raw, q, src);
  assert.match(safe, /画方框。\[E1\]/);
  assert.match(safe, /待核对/);
  assert.doesNotMatch(safe, /周四|17:30|E3/);
  assert.ok(!checkRequired('如何从已知速度计算至少要几分钟？'));
});
test('区分交付的日、时和上下文；保留真实日期和独立可答的分句', () => {
  const q = '报告的截止日期是周几几点？';
  const full = '周二 09:30 前提交。';
  assert.equal(verifyRequirements(full, q, ['报告截止时间：周二09:30。']), full);
  assert.doesNotMatch(verifyRequirements('下周二 9:30交。', q, ['周二9:30交报告。']), /下周/);
  assert.doesNotMatch(verifyRequirements('周二 9:40交。', q, ['周二9:30交报告。']), /9:40/);
  const partial = verifyRequirements('周二提交。[E1] 具体时刻没有说明。', q, ['周二交报告。']);
  assert.match(partial, /周二提交/);
  assert.doesNotMatch(partial, /已省略/);
  const refusal = '没有找到具体的截止时间。';
  assert.equal(verifyRequirements(refusal, q, ['签名后再提交。']), refusal);
  assert.doesNotMatch(
    verifyRequirements('11月3日 18:30交。', q, ['11月3日开会。11月9日 18:30交报告。']),
    /11月3日/,
  );
});
test('写作篇幅应核实单词数，不能把无关的“个”当成限制', () => {
  const q = '摘要最多写多少个单词？';
  const a = '摘要最多写 160 个单词。';
  const limit = '摘要最多写 160 单词。';
  assert.equal(verifyRequirements(a, q, [limit]), a);
  const misread = verifyRequirements('摘要最多 2 个单词。', q, ['摘要最多含 2 个例子和 160 个单词。']);
  assert.match(misread, /已省略/);
  for (const answer of [limit, a, '最多 160 个。']) {
    const unsupported = verifyRequirements(answer, q, ['摘要最多配 160 个示例。']);
    assert.doesNotMatch(unsupported, /160/);
    assert.match(unsupported, /单词数上限/);
  }
});
test('不能将示例尺寸充当硬性下限；仅检查被问到的界限', () => {
  const q = '封面最低要多少像素？';
  assert.ok(checkRequired(q));
  const answer = '封面最低 1440 像素。';
  assert.equal(verifyRequirements(answer, q, ['封面最低1440像素。']), answer);
  const bad = verifyRequirements(answer, q, ['例如封面使用1440像素。', '原稿最低800像素。']);
  assert.doesNotMatch(bad, /1440/);
  assert.match(bad, /待核对/);
  assert.equal(verifyRequirements(answer, '你会如何设计这个封面？', []), answer);
});
test('数值提醒区分题设、真实引文、已复算结果与笔记里的主张，去掉行末引用但不合并两行', () => {
  const refs = packet(lesson(), 0, 'notes', []).evidence;
  refs[0] = { ...refs[0], quote: '底边加 2 cm' };
  refs[refs.length - 1] = { ...refs.at(-1)!, quote: '我记得是 99 cm。' };
  const text = '12 + 2 = 14 cm 〔据1〕〔据2〕\n但不能用 99 cm，另有 23.6 mm。';
  assert.equal(withoutMarks(text), '12 + 2 = 14 cm\n但不能用 99 cm，另有 23.6 mm。');
  assert.deepEqual(untracedNumbers(text, '宽 12 cm。', refs), ['99 cm', '23.6 mm']);
});
