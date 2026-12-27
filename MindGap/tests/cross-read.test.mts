import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, newLesson, type Lesson, type Note, type Source } from '../studio/src/core/model.ts';
import { ask, type GuideInput } from '../studio/src/grounding/ask.ts';
import { collect } from '../studio/src/grounding/collect.ts';
import { crossRead } from '../studio/src/grounding/crossRead.ts';
import { reply } from '../studio/src/grounding/reply.ts';
import { namedAmount } from '../studio/src/grounding/requirement.ts';
import { compareLimit, measured, offsets } from '../studio/src/grounding/measured.ts';
import { claimLinks } from '../studio/src/ui/claimLinks.ts';
import { resolveCitation } from '../studio/src/ui/citation.ts';

function lesson(text: string, clips: string[] = [], title = '记录步骤') {
  const l = newLesson('课堂', '本周练习', [{ title, text }], 'iris', '2026-12-26');
  l.duration = 120;
  l.anchors = { 0: 0 };
  l.cues = clips.map((text, i) => ({ start: 5 * i, end: 5 * i + 4, text, origin: 'import' }));
  return l;
}
function record(l: Lesson, text: string, id = 'mine'): Note {
  const n: Note = {
    type: 'note',
    text,
    id,
    created: l.date,
    updated: 1,
    time: 3,
    star: false,
    pinnedPage: 0,
  };
  l.notes.push(n);
  return n;
}
function query(lesson: Lesson, question: string, props: Partial<GuideInput> = {}): GuideInput {
  return { lesson, question, page: 0, profile: defaults, refs: [], hint: false, ...props };
}
function check(l: Lesson, props: Partial<GuideInput> = {}) {
  return query(l, '我这条笔记记对了吗？', { note: 'mine', checkNote: true, ...props });
}
function valid(l: Lesson, refs: Source[]) {
  for (const s of refs) assert.equal(resolveCitation(l, s).state, 'found', s.quote);
}

test('核对指定记录：给出完整动作、紧邻的替代步骤和准确的回听时间，不带入含同名词的开场白', async () => {
  const l = lesson('收起画板前，不要马上按停止键。保持光源不动，再多拍两帧作对照。转到下一幕时，更换镜头。', [
    '今天我们介绍画板拍摄。',
    '收起画板前，先别按停止键。',
    '光源别动，再多拍两帧对照。',
  ]);
  const original = record(l, '收起画板前，马上按停止键。');
  record(l, '这台相机需要排队借。', 'unrelated');
  const r = await reply(check(l));
  assert.equal(r?.mode, '笔记核对');
  assert.equal(r!.refs[0].note, original.id);
  assert.deepEqual(
    r!.refs.slice(1).map((s) => [s.kind, s.time]),
    [
      ['课件', 0],
      ['转写', 5],
      ['转写', 10],
    ],
  );
  assert.match(r!.answer, /不要\*\*马上按停止键/);
  assert.match(r!.answer, /再多拍两帧/);
  assert.doesNotMatch(r!.answer, /「按停」|更换镜头|需要排队借|今天我们/);
  valid(l, r!.refs);
  assert.ok(claimLinks(r!)?.complete);
  const q = await reply(
    check(l, { question: '帮我看看这步', profile: { ...defaults, style: '推导', depth: '详细' } }),
  );
  assert.match(q!.answer, /先看限制词/);
  assert.match(q!.answer, /自测/);
  const short = await reply(check(l, { profile: { ...defaults, depth: '简短' } }));
  assert.ok(short!.answer.length < r!.answer.length);
  assert.deepEqual(short!.refs, r!.refs);
});

test('自动转写、其他同学的笔记和语义高分都不是本条笔记的独立证据', async () => {
  const l = lesson('调色时先还原白平衡。', ['书脊标签贴在上方。']);
  l.cues[0].origin = 'asr';
  record(l, '书脊标签贴在下方。');
  record(l, '书脊标签贴在上方。', 'other');
  const close = async (_: string, rows: string[]) => rows.map(() => 0.95);
  for (const q of [check(l), query(l, '请核对我的笔记。'), check(l, { note: 'gone' })]) {
    const r = await reply(q, close);
    assert.equal(r?.mode, '资料不足');
    assert.deepEqual(r!.refs, []);
    assert.doesNotMatch(r!.answer, /书脊标签|调色/);
  }
  l.notes.pop();
  const r = await reply(query(l, '我记的书脊标签位置对吗？'), close);
  assert.equal(r?.mode, '资料不足');
  assert.deepEqual(r!.refs, []);
  assert.equal(await crossRead(check(l, { hint: true })), undefined);
  assert.equal(await crossRead(check(l, { material: '书脊标签' })), undefined);
});

test('纯录音课堂可核对有明确位置的人工转写；同一句话写对了不判错', async () => {
  const l = lesson('', ['保留录音开头，不要删除呼吸声。', '本周二改为线上例会。']);
  l.cues[0].origin = 'manual';
  record(l, l.cues[0].text);
  const r = await reply(check(l));
  assert.equal(r?.mode, '笔记核对');
  assert.match(r!.answer, /一致/);
  assert.doesNotMatch(r!.answer, /线上例会|做法会变/);
  assert.deepEqual(
    r!.refs.map((s) => s.kind),
    ['笔记', '转写'],
  );
  valid(l, r!.refs);
});

test('不把相邻事项的修改或双重否定套到用户笔记上', async () => {
  const l = lesson('底片编号不能不写在封袋上。合影原定放在礼堂门口。', ['合影改到教学楼前。']);
  record(l, '底片编号写在封袋上。');
  const r = await reply(check(l));
  assert.equal(r?.mode, '笔记核对');
  assert.doesNotMatch(r!.answer, /原方案|合影|教学楼|遮住|限制词/);
  assert.equal(r!.refs.length, 2);
  valid(l, r!.refs);
});

test('数值只对照同一对象的写法，不将相邻量当作矛盾', async () => {
  const l = lesson('每条短片保留十秒环境声。');
  record(l, '我记得每条短片保留三十秒环境声。');
  const r = await reply(check(l));
  assert.match(r!.answer, /笔记里是 \*\*三十秒\*\*，课件 P1 里是 \*\*十秒\*\*/);
  const other = lesson('每条短片保留十秒环境声，片尾字幕占五秒。');
  record(other, '我记得每条短片保留三十秒环境声。');
  assert.doesNotMatch((await reply(check(other)))!.answer, /核对这个量/);
});

test('临时方案、改动原因和口头更正各保留自己的证据；无明确修改时不得擅自认定最新版', async () => {
  const l = lesson('原定用邮件附件提交录音。每组还要交逐字稿。', [
    '下课前检查录音设备。',
    '邮箱附件容量有限，装不下整段录音。',
    '录音改为传到共享盘，邮件里只发链接。',
  ]);
  const q = query(l, '提交录音的办法原来是什么，后来改成什么了？为什么要改？');
  const r = await reply(q);
  assert.equal(r?.mode, '课堂对读');
  assert.deepEqual(
    r!.refs.map((s) => [s.kind, s.time]),
    [
      ['课件', 0],
      ['转写', 5],
      ['转写', 10],
    ],
  );
  assert.match(r!.answer, /邮件附件[\s\S]*容量有限[\s\S]*共享盘/);
  assert.doesNotMatch(r!.answer, /逐字稿|设备/);
  valid(l, r!.refs);
  const no = lesson(l.slides[0].text, ['录音的说明要改写得具体。', '别把录音删掉了。']);
  assert.equal(await crossRead({ ...q, lesson: no }), undefined);
});

test('已知的提交要求与未知的三脚架型号分开，只有一组证据也能点回原文', async () => {
  const l = lesson('作业要交一张标注图和一段成片。', ['成片作业可以发到小组群。']);
  const r = await reply(query(l, '作业只交一张标注图就行吗？这次指定用哪种三脚架型号了吗？'));
  assert.equal(r?.mode, '资料不足');
  assert.match(r!.answer, /标注图和一段成片/);
  assert.match(r!.answer, /没有找到「三脚架型号」/);
  assert.ok(claimLinks(r!)?.complete);
  valid(l, r!.refs);
});

test('前一页长录音不耗尽本页预算；跳页检索的原句仍可用', () => {
  const l = lesson('先读作者姓名，再读书名。');
  l.slides.push({ title: '排练', text: '排练时将提词器调暗。' });
  l.anchors = { 0: 0, 1: 52 };
  l.cues = Array.from({ length: 95 }, (_, i) => ({
    start: i,
    end: i + 0.8,
    text: i === 54 ? '调暗提词器，再开始排练。' : '练习编号' + i + '读取旁白。',
  }));
  const q = query(l, '排练前要怎么调暗提词器？', { page: 1 });
  const refs = collect(q, ask(q), new Set([0])).map((p) => p.ref);
  assert.ok(refs.find((s) => s.time === 54 && s.page === 1 && s.kind === '转写'));
  assert.equal(refs.filter((s) => s.kind === '转写' && s.page === 0).length, 12);
  assert.equal(refs.filter((s) => s.kind === '转写' && s.page === 1).length, 32);
});

test('显式核对上一页的笔记：按页名或页码找，不猜相似标题，也不拿当前页记录顶替', async () => {
  const l = lesson('删除轨道之前，先保存项目。', ['删除轨道之前别忘了先保存项目。'], '整理音轨');
  l.slides.push({ title: '导出成品', text: '文件名写组号和日期。' });
  l.anchors = { 0: 0, 1: 30 };
  record(l, '删除轨道之前，我要先保存项目。', 'source');
  record(l, '文件名写组号和日期。', 'local').pinnedPage = 1;
  for (const question of [
    '我在整理音轨那页记的办法能用吗？',
    '帮我核对上一页的笔记。',
    '看下我第1页的笔记记对没？',
  ]) {
    const r = await reply(query(l, question, { page: 1 }));
    assert.equal(r?.mode, '笔记核对', question);
    assert.equal(r!.refs[0].note, 'source');
    assert.ok(r!.refs.every((s) => s.page === 0));
    valid(l, r!.refs);
    assert.ok(claimLinks(r!)?.complete);
  }
  l.slides[1].title = '整理音轨进阶';
  for (const question of ['我在整理音轨那页记的办法能用吗？', '请核对那页的笔记', '第8页的笔记记对了吗？']) {
    const r = await reply(query(l, question, { page: 1 }));
    assert.equal(r?.mode, '资料不足');
    assert.deepEqual(r!.refs, []);
  }
});

function battery(change = '损耗从 0.4 伏改为 0.6 伏。') {
  const l = lesson('输出电压等于总电压减损耗。备用电池：总电压 12.6 V，损耗 0.4 V。', [
    '总电压十二点六伏没错，不动。',
    change,
  ]);
  record(l, '备用电池要动总电压，损耗保留 0.4。');
  return l;
}
const request = '看下我的笔记记对没，究竟要改哪一项？输出电压应该是多少？';
test('两项只改一项：核对保留项、被改项和原文公式，再按同单位算一步', async () => {
  const l = battery();
  const r = await reply(query(l, request));
  assert.equal(r?.mode, '笔记核对');
  assert.match(r!.answer, /总电压不动，改的是损耗/);
  assert.match(r!.answer, /12\.6 − 0\.6 = \*\*12 V/);
  assert.ok(r!.refs.some((s) => s.quote.includes('输出电压等于总电压减损耗')));
  assert.deepEqual(
    r!.refs.filter((s) => s.kind === '转写').map((s) => s.time),
    [0, 5],
  );
  valid(l, r!.refs);
  assert.ok(claimLinks(r!)?.complete);
  assert.equal(await crossRead(query(l, request, { hint: true })), undefined);
  const hint = await reply(query(l, '只给提示，' + request));
  assert.doesNotMatch(JSON.stringify(hint) ?? '', /改的是损耗|12 V|0\.6/);
});
test('不同单位、未确认保留项、二次改口、假设和自动转写不能触发复算', async () => {
  const silent = battery();
  silent.cues[0].origin = 'asr';
  const conflict = battery();
  conflict.cues.push({ origin: 'manual', start: 12, end: 15, text: '损耗再次改为 0.7 伏。' });
  for (const l of [
    silent,
    conflict,
    battery('损耗从 0.4 伏改为 0.6 毫伏。'),
    battery('损耗从 0.3 伏改为 0.6 伏。'),
    battery('如果换电池，损耗从 0.4 伏改为 0.6 伏。'),
  ]) {
    const r = await reply(query(l, request));
    assert.doesNotMatch(r!.answer, /12\.6 −|12 V/);
    if (l === silent) assert.ok(!r!.refs.some((s) => s.quote.includes('十二点六伏')));
  }
});
test('计数限制按量的种类表达；不能拿字节数、月份或配图数回答写作篇幅', () => {
  const words = namedAmount('摘要最多能写多少个单词？')!;
  assert.equal(words.label, '单词数上限');
  assert.ok(words.supports('摘要最多写 250 单词。'));
  assert.ok(!words.supports('摘要最多配 2 个示例。'));
  assert.ok(!words.supports('摘要最多保留 3 个月。'));
  const text = namedAmount('引言至少写多少字？')!;
  assert.equal(text.label, '字数下限');
  assert.ok(text.supports('引言最少 30 字。'));
  assert.ok(!text.supports('引言至少 60 字节。'));
  assert.equal(namedAmount('每班至多坐几个人？')!.label, '人数上限');
  assert.equal(namedAmount('最多拍几张照片？')!.label, '张数上限');
  assert.equal(namedAmount('至少要几分钟？')!.label, '所问的下限（分钟）');
});
test('数值和时点查同一属性，不拿其他作业、示例、日期栏和时长代替', () => {
  const min = namedAmount('封面最低要多少像素？')!;
  assert.equal(min.boundUnit, '像素');
  assert.match(min.label, /封面最低像素/);
  assert.ok(min.supports('封面宽至少 600 px。'));
  for (const s of ['头像最低 600 px。', '封面提供两张。', '封面最多 600 px。', '比如封面最低 300 px。'])
    assert.ok(!min.supports(s), s);
  const when = namedAmount('讲义最晚周几几点交？')!;
  assert.equal(when.due, 'both');
  assert.deepEqual(
    when.parts?.map((p) => p.due),
    ['day', 'clock'],
  );
  assert.equal(namedAmount('几点开门？')!.due, undefined);
  assert.ok(when.supports('周四下午三点前交纸质讲义。'));
  for (const s of [
    '讲义封面写 12 月 8 日。',
    '录音长度 02:00。',
    '报名截止周六十点。',
    '上周三 11:00 交。',
    '只交一份，讲座周一 12:00 开始。',
  ])
    assert.ok(!when.supports(s), s);
  assert.equal(namedAmount('哪几点需要留意？'), undefined);
  const distance = namedAmount('离红线几厘米？')!;
  assert.ok(distance.supports('端点距红线 3 cm。'));
  assert.ok(!distance.supports('端点距蓝线 3 cm。'));
});
test('知道交件日但没有时刻：保留具体做法、日期、未提及的钟点，各有依据', async () => {
  const l = lesson('展板装箱前包好四角。', ['展板装箱时，正面朝上。', '展板周五交。']);
  const r = await reply(query(l, '展板装箱怎么做？展板最晚周几几点交？'));
  assert.equal(r?.mode, '资料不足');
  assert.match(r!.answer, /包好四角/);
  assert.match(r!.answer, /周五交/);
  assert.match(r!.answer, /没有找到截止时刻/);
  valid(l, r!.refs);
  assert.ok(claimLinks(r!)?.complete);
});
test('两组带符号的量按绝对值比较；不同单位、范围、多个上限都不代入', async () => {
  const l = lesson('偏移量的绝对值不超过 8 mm 才能入库。', [
    '正好等于上限也算通过。超了就先停下来。',
    '先检查读数，再去校准。无误仍超限就退回。',
    '例如昨天测得正五毫米。',
  ]);
  const question = '偏移量为负八毫米和 -9 mm，分别该怎么做？';
  const a = query(l, question);
  const result = await reply(a);
  assert.match(result!.answer, /恰好达标[\s\S]*超出允许范围/);
  assert.match(result!.answer, /先检查读数，再去校准/);
  assert.doesNotMatch(result!.answer, /正五毫米/);
  valid(l, result!.refs);
  const page = collect(a, ask(a));
  assert.equal(measured('负八毫米和正十二点二厘米'), '-8mm和+12.2cm');
  for (const q of [
    '偏移量为 -8 cm 和 -9 cm，分别合格吗？',
    '偏移量约为 -8 mm 和 -9 mm，分别合格吗？',
    '偏移量为 -8 mm/s 和 -9 mm/s，分别合格吗？',
    '长度 -8 mm 和 -9 mm，分别合格吗？',
    '直径测得 -8 mm 和 -9 mm，分别合格吗？',
  ])
    assert.equal(compareLimit(q, page), undefined, q);
  assert.equal(compareLimit(question, [...page, ...page]), undefined);
  const strict = collect(a, ask(a)).map((p) => ({ ...p, body: p.body.replace('不超过', '小于') }));
  const answer = compareLimit(question, strict);
  assert.ok(answer && !answer.inclusive);
  assert.equal(answer.answer.match(/超出允许范围/g)?.length, 2);
});

test('同方向的连续位移：只有从第一段终点继续、单位一致且数值唯一才能合计', () => {
  const a = '从基准点向右量第一次的进给量到第一标记';
  const b = '再从第一标记向右量第二次的进给量到第二标记';
  const q = query(lesson('滑轨第一次进给 4.5 mm，第二次进给 2 mm。'), '离基准点几毫米？');
  const refs = collect(q, ask(q));
  assert.match(offsets(a, b, refs)?.answer ?? '', /4\.5 \+ 2 = \*\*6\.5 mm\*\*/);
  assert.equal(offsets(a, b.replace('向右', '向左'), refs)?.answer, undefined);
  assert.equal(offsets(a, b.replace('第一标记', '基准点'), refs)?.answer, undefined);
  assert.equal(offsets(a, b, [...refs, ...refs])?.answer, undefined);
  assert.equal(
    offsets(
      a,
      b,
      refs.map((p) => ({ ...p, body: p.body.replace('2 mm', '2 cm') })),
    )?.answer,
    undefined,
  );
});

test('同一组问题中的做法与缺项分开；举例中的数值和假设修改不当规定', async () => {
  const l = lesson('合照存档时按日期建文件夹。', [
    '例如海报最少 1000 像素。',
    '如果空间不够，合照存档改成只留缩略图。',
  ]);
  const r = await reply(query(l, '合照存档时怎么做？海报最低要多少像素？'));
  assert.equal(r?.mode, '资料不足');
  assert.match(r!.answer, /日期建文件夹/);
  assert.match(r!.answer, /没有找到海报最低像素/);
  assert.doesNotMatch(r!.answer, /1000|缩略图/);
  assert.ok(claimLinks(r!)?.complete);
  valid(l, r!.refs);
});
