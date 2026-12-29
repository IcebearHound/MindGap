import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, newLesson } from '../studio/src/core/model.ts';
import { turnVoice } from '../studio/src/intelligence/voice.ts';
import { type GuideInput } from '../studio/src/grounding/ask.ts';
import { reply, shortHandout } from '../studio/src/grounding/reply.ts';
import { interpret } from '../studio/src/grounding/index.ts';

function handout(question: string, text: string, second?: string) {
  const slides = [text, ...(second ? [second] : [])].map((t, i) => ({
    title: '活动说明 ' + (i + 1),
    text: t,
  }));
  const lesson = newLesson('课外实践', '活动说明', slides, 'iris', '2026-12-26');
  const { hint, profile } = turnVoice(defaults, lesson, 0, question);
  const i: GuideInput = { lesson, question, profile, hint, page: 0, refs: [], resolved: true };
  i.refs = shortHandout(i) ?? [];
  return i;
}

function prefer(phrase: string, hit = 0.86, near = 0.79) {
  return async (_: string, docs: string[]) => docs.map((s) => (s.includes(phrase) ? hit : near));
}

test('同页相邻的两条要求需要各自回答问题', async () => {
  const a = '每组只需提交现场照片和作品照片各一张。';
  const i = handout(
    '拍到的照片要全部提交吗？',
    '补交照片时只需写明补交原因。' + a + '报名表必须用黑色签字笔填写。',
  );
  const r = await reply(i, prefer('现场'));
  assert.deepEqual(
    r?.refs.map((x) => x.quote),
    [a],
  );
  assert.doesNotMatch(r!.answer, /补交|报名表/);
});

test('保留原句中的限制，问题没有问重复出现时的处理', async () => {
  const one = '再次提及实验记录时，只保留实验编号。';
  const two = '实验记录只写装置和误差来源，过程见操作单。';
  const r = await reply(handout('实验记录的操作过程要全写吗？', one + two), prefer('再次', 0.68, 0.63));
  assert.deepEqual(
    r?.refs.map((x) => x.quote),
    [two],
  );
});

test('两项要求保留原次序、空行和可核对的出处，即使第二句相似度低', async () => {
  const text = '交接时必须携带钥匙。\n\n登记表只需放在前台。';
  const r = await reply(
    handout('交接的时候，钥匙和登记表都要带吗？', text + '联络卡只写姓名。'),
    prefer('钥匙', 0.85, 0.42),
  );
  assert.equal(r?.mode, '原句答疑');
  assert.deepEqual(
    r.refs.map((x) => x.quote),
    [text],
  );
  assert.match(r.answer, /钥匙[\s\S]*登记表/);
  assert.equal(r.refs[0].page, 0);
  assert.equal(r.refs[0].kind, '课件');
});

test('三项只找到两项，按名字指出哪项还要查', async () => {
  const text = '签到时必须出示证件。照片可以留在家里。';
  const r = await reply(handout('资料、证件和照片都要带吗？', text), prefer('证件'));
  assert.equal(r?.mode, '资料不足');
  assert.deepEqual(
    r.refs.map((x) => x.quote),
    [text],
  );
  assert.match(r.answer, /「资料」/);
  assert.doesNotMatch(r.answer, /「照片」/);
});

for (const second of [
  '报到后钥匙必须交给值班员。',
  '钥匙必须在复赛时归还。',
  '如果是领队，钥匙必须交给老师。',
  '钥匙是否归还还不确定。',
]) {
  test('不同阶段或未核定的要求不能填补缺项 · ' + second, async () => {
    const a = '报名时只需交胸卡。';
    const r = await reply(handout('报名时，胸卡和钥匙都要交吗？', a + second), prefer('胸卡'));
    assert.equal(r?.mode, '资料不足');
    assert.deepEqual(
      r.refs.map((x) => x.quote),
      [a],
    );
    assert.match(r.answer, /「钥匙」/);
  });
}

test('不能跳过另一条要求、坏句或跨页拼接', async () => {
  const q = '胸卡和钥匙都要交吗？',
    a = '胸卡必须交给值班员。',
    b = '钥匙无需交回。';
  for (const i of [
    handout(q, a, b),
    handout(q, a + '现场务必保持安静。' + b),
    handout(q, a + '待核实。' + b),
  ]) {
    const r = await reply(i, prefer('胸卡', 0.88, 0.46));
    assert.equal(r?.mode, '资料不足');
    assert.deepEqual(
      r.refs.map((x) => x.quote),
      [a],
    );
  }
});

test('每次要看两条，第一次不能只答再次', async () => {
  const a = '第一次开会只需要讨论主题。',
    b = '再次开会时必须写成纪要。';
  const rank = prefer('再次', 0.89, 0.64);
  const both = await reply(handout('每次开会都要写纪要吗？', a + b), rank);
  assert.equal(both?.refs[0]?.quote, a + b);
  const first = await reply(handout('第一次开会都要写纪要吗？', a + b), rank);
  assert.deepEqual(
    first?.refs.map((x) => x.quote),
    [a],
  );
  const gap = await reply(handout('第一次开会都要写纪要吗？', b), rank);
  assert.equal(gap?.mode, '资料不足');
  assert.deepEqual(gap.refs, []);
});

test('正反面、内外表面可以互补，点名某面或不同场合不扩展', async () => {
  const a = '模型外表面必须刷漆。',
    b = '内表面无需刷漆。';
  const all = await reply(handout('模型表面必须全部刷漆吗？', a + b), prefer('外表面'));
  assert.deepEqual(
    all?.refs.map((x) => x.quote),
    [a + b],
  );
  const inside = await reply(handout('内表面都要刷漆吗？', a + b), prefer('内表面'));
  assert.deepEqual(
    inside?.refs.map((x) => x.quote),
    [b],
  );
  const training = '训练时上层必须铺垫子。';
  const stage = await reply(
    handout('训练时上下两层都要铺垫子吗？', training + '比赛时下层无需铺垫子。'),
    prefer('训练'),
  );
  assert.deepEqual(
    stage?.refs.map((x) => x.quote),
    [training],
  );
});

test('带例外的通则只能连同合格的例外引用，不能当成单一因果或必要条件', async () => {
  const text = '所有人必须按时到岗。\n但是，已经请假的同学不用到岗。';
  const i = handout('所有人都必须到岗吗？', text);
  const r = await reply(i, prefer('到岗'));
  assert.equal(r?.mode, '原句答疑');
  assert.deepEqual(
    r.refs.map((x) => x.quote),
    [text],
  );
  assert.match(r.answer, /所有人.*到岗。但是，.*不用到岗/);
  assert.doesNotMatch(r.answer, /但\*\*是|必要条件/);
  assert.equal(interpret(i).passages.length, 1);
  assert.equal(
    interpret({ ...i, hint: true }).passages.some((p) => p.body.includes('所有人必须')),
    false,
  );
});

test('不拼接存疑的规则、连续转折或不同来源', async () => {
  const q = '所有人都要参加彩排吗？',
    a = '所有人必须参加彩排。',
    b = '不过，外地选手可以不参加彩排。';
  for (const text of [
    '听不清，' + a + b,
    a + '但是这句话是错误示例。',
    a + b + '但是，决赛入围者必须参加彩排。',
  ]) {
    const r = await reply(handout(q, text), prefer('彩排'));
    assert.deepEqual(r?.refs, []);
  }
  const separate = interpret(handout(q, a, b)).passages;
  assert.ok(separate.every((p) => !(p.body.includes('所有人') && p.body.includes('外地'))));
});
