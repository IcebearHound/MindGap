import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, newLesson, type Lesson, type Note, type Source } from '../studio/src/core/model.ts';
import { ask, type GuideInput } from '../studio/src/grounding/ask.ts';
import { collect } from '../studio/src/grounding/collect.ts';
import { crossRead } from '../studio/src/grounding/crossRead.ts';
import { reply } from '../studio/src/grounding/reply.ts';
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
