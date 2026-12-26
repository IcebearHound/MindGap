import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, newLesson, type Source } from '../studio/src/core/model.ts';
import { ask, type GuideInput } from '../studio/src/grounding/ask.ts';
import { collect, definitionLines } from '../studio/src/grounding/collect.ts';
import { questions } from '../studio/src/grounding/goals.ts';
import { reply } from '../studio/src/grounding/reply.ts';
import { claimLinks } from '../studio/src/ui/claimLinks.ts';
import { reread } from '../studio/src/grounding/continuation.ts';

function lesson(...pages: string[]) {
  return newLesson(
    '课内实作',
    '第二次实作',
    pages.map((text) => ({ text, title: text.startsWith('# ') ? text.slice(2).split('\n')[0] : '本课' })),
    'iris',
    '2026-12-27',
  );
}
function input(l: ReturnType<typeof lesson>, question: string, previous?: Source): GuideInput {
  return {
    lesson: l,
    page: 0,
    question,
    profile: defaults,
    hint: false,
    previous,
    refs: l.slides.map((s, page) => ({
      lesson: l.id,
      page,
      time: 0,
      kind: '课件',
      label: s.title,
      quote: s.text,
    })),
  };
}
const rank = (first: string) => async (_: string, docs: string[]) =>
  docs.map((d) => (d.includes(first) ? 0.91 : 0.31));

test('发令时机、话术和计时起点在同段时共引；不能越过空行或漏词补指令', async () => {
  const clock = '从运动员碰到蓝色标志开始计时。';
  const trigger = '若三秒仍未出发，教练只说一次“现在可以出发”，并勾选“已指导”。';
  const limit = '不得念出下一关的任务。';
  const q = '运动员碰到蓝色标志了，我什么时候可以提醒？具体说什么？';
  assert.equal(questions(q), undefined);
  for (const first of ['蓝色标志', '现在可以出发']) {
    const got = (await reply(input(lesson(clock + trigger + limit), q), rank(first)))!;
    assert.equal(got.mode, '原句答疑');
    assert.deepEqual(
      got.refs.map((r) => r.quote),
      [clock + trigger + limit],
    );
    assert.match(got.answer, /三秒.*一次.*现在可以出发/);
  }
  for (const gap of ['\n\n', '这里听不清。', '举个例子可以吗？']) {
    const got = (await reply(input(lesson(clock + gap + trigger), q), rank('蓝色标志')))!;
    assert.equal(got.mode, '资料不足');
    assert.deepEqual(
      got.refs.map((r) => r.quote),
      [clock],
    );
    assert.doesNotMatch(got.answer, /现在可以出发/);
  }
});
test('已经同时交代放置位置，就不为短问重复检索；不答题目没有给出的数量', async () => {
  const text = '换班后，把工单编号写在登记本右上角。';
  const l = lesson(text, '扳手放在抽屉里。');
  let count = 0;
  const got = await reply(
    input(l, '换班后还要写什么？放在哪儿？'),
    async (...args: Parameters<ReturnType<typeof rank>>) => {
      count++;
      return rank('换班')(...args);
    },
  );
  assert.equal(count, 1);
  assert.equal(got?.answer, text);
  const follow = await reply(input(l, '那要写在哪里？', got?.refs[0]), rank('抽屉'));
  assert.equal(follow?.answer, text);
  const other = await reply(input(l, '换班后还要写什么？工单有多少页？'), rank('换班'));
  assert.equal(other?.mode, '资料不足');
  assert.match(other!.answer, /第二问[\s\S]*数值/);
});
test('短问只补同一说明里的画法；换段、无关动作和跨页不联想', async () => {
  const base = '雨水口的位置一旦标定，不再移动。',
    add = '还要画出雨水口周围的坡向。';
  const q = '雨水口的位置标定了还能移动吗？示意图上还应加什么？';
  const got = await reply(input(lesson(base + add), q), rank('标定'));
  assert.equal(got?.mode, '原句答疑');
  assert.deepEqual(
    got?.refs.map((r) => r.quote),
    [base, add],
  );
  assert.ok(claimLinks(got!)?.complete);
  for (const l of [
    lesson(base + '\n\n' + add),
    lesson(base, '另画出雨水口。'),
    lesson(base + '另画窗户的立面。'),
  ]) {
    const got = await reply(input(l, q), rank('标定'));
    assert.equal(got?.mode, '资料不足');
    assert.deepEqual(
      got?.refs.map((r) => r.quote),
      [base],
    );
  }
});
test('只读课件里的明确编辑规定，保留带引号的原字；个人犹疑、字幕及猜测仍排除', async () => {
  const edit = '转录时必须保留“好像”这类词。';
  const boundary = '底稿上的指示不得写进证词。';
  const l = lesson('底稿的日期和证词中的日子不同。', edit, boundary);
  const q = '底稿写的是上月，我能把证词里的“好像是冬天”删掉吗？';
  const got = await reply(input(l, q), rank('日期'));
  assert.deepEqual(
    got?.refs.map((r) => r.quote),
    [edit, boundary],
  );
  const none = await reply(input(lesson('证词中的“好像是冬天”是一个时间点。'), q), rank('时间点'));
  assert.equal(none?.mode, '资料不足');
  const test = lesson('他好像在写报告。评语是“听不清”。听不清的地方先标为“〔听不清〕”。');
  test.cues.push({ start: 0, end: 2, text: edit, origin: 'manual' });
  const arg = input(test, '转录时的规则是什么？');
  assert.deepEqual(
    collect(arg, ask(arg)).map((p) => p.ref.quote),
    ['听不清的地方先标为“〔听不清〕”。'],
  );
  assert.deepEqual([...definitionLines('录音', '讲者说话的地方好像是西门。')], []);
});
test('共同前提下的两个动作各找证据。缺一项时保留另一项，不拿同一场景代替动作', async () => {
  const a = '# 申请表\n遇到重名，先写工号，再写全名。';
  const b = '# 联系卡\n遇到重名，选带单位的称呼。';
  const q = '收件人重名。写申请表和选联系卡各该怎么办？';
  assert.deepEqual(questions(q), ['收件人重名。写申请表该怎么办？', '收件人重名。选联系卡该怎么办？']);
  assert.equal(questions('手工制品和预制品分别怎么处理？'), undefined);
  const got = await reply(input(lesson(a, b, '收件人重名是常见的现象。'), q), async (_, docs) =>
    docs.map(() => 0.82),
  );
  assert.equal(got?.mode, '原句答疑');
  assert.deepEqual(
    got?.refs.map((r) => r.page),
    [0, 1],
  );
  assert.match(got!.answer, /写申请表[\s\S]*写工号[\s\S]*选联系卡[\s\S]*带单位/);
  const gap = await reply(input(lesson(a), q), async (_, docs) => docs.map(() => 0.82));
  assert.equal(gap?.mode, '资料不足');
  assert.deepEqual(
    gap?.refs.map((r) => r.page),
    [0],
  );
});
test('量的起点而非字段清单；无起点时承认缺失，不干扰要求两个端点的区间问题', async () => {
  const meta = '电表登记卡包括采集人、通道和时间。';
  const start = '采集时间从仪器通电时算起。';
  const q = '电表登记卡上的时间从哪里开始计算？';
  const r = await reply(input(lesson(meta + start), q), async (_, docs) =>
    docs.map((d) => (d.includes('电表') ? 0.92 : 0.72)),
  );
  assert.deepEqual(
    r?.refs.map((r) => r.quote),
    [start],
  );
  const missing = await reply(input(lesson(meta), q), rank('电表'));
  assert.equal(missing?.mode, '资料不足');
});
const heard = '若十秒仍未完成，裁判说一次“留意顶部标志”，并在表中勾选“已指导”。';
const rules =
  '“配对成功”看颜色，选蓝就算正确，指导过也照记。“独力完成”看全程，完成挑战且没有接受过任何指导或协助才算达成。';
const scenario = '他听到这句话就选了蓝色，最后完成挑战，两栏分别怎么记？';

test('追问分项判断：复用课件中的明确记录而非助手文字，区分充分条件与被违反的必要条件', async () => {
  const l = lesson(heard, rules);
  const arg = input(l, scenario);
  arg.previous = arg.refs[0];
  arg.refs = arg.refs.slice(1);
  const got = await reply(arg);
  assert.equal(got?.mode, '原句答疑');
  assert.match(got!.answer, /配对成功：是.*独力完成：否/);
  assert.match(got!.answer, /留意顶部标志.*已指导.*没有接受过任何指导/);
  assert.deepEqual(
    got!.refs.map((r) => r.quote),
    [rules, heard],
  );
  const direct = await reply(input(l, '他选蓝，接受了协助，两项怎么填？'));
  assert.match(direct!.answer, /配对成功：是.*独力完成：否/);
  const masked = await reply({ ...arg, hint: true });
  assert.doesNotMatch(JSON.stringify(masked ?? {}), /配对成功：是|已指导/);
});

test('否定、不同当事人、多个口令、缺数据、跨课引用、改过的引文都不能套用前提', async () => {
  const l = lesson(heard, rules);
  const ref = input(l, scenario).refs[0];
  for (const arg of [
    input(l, scenario),
    input(l, scenario.replace('听到', '没听到'), ref),
    input(l, '他选蓝，朋友接受了协助，两栏怎么记？'),
    input(l, '他选蓝，两栏怎么记？'),
    input(l, scenario, { ...ref, lesson: 'old' }),
    input(l, scenario, { ...ref, quote: '留意顶部标志' }),
    input(l, scenario, { ...ref, quote: heard.replace('指导', '协助') }),
    { ...input(l, scenario), context: '原文记作“已指导”' },
    input(l, scenario.replace('选了蓝色', '没选蓝'), ref),
  ]) {
    const r = await reply(arg, rank('颜色'));
    assert.doesNotMatch(r?.answer ?? '', /配对成功：是|独力完成：否/);
  }
  l.slides[0].text = heard + heard;
  assert.deepEqual(reread(input(l, scenario, ref)), []);
  const other = lesson(heard.replace('并在', '接着说“看角落”，并在'), rules);
  const test = input(other, scenario);
  const blocked = await reply({ ...test, previous: test.refs[0] });
  assert.equal(blocked?.mode, '资料不足');
});

test('“听到这句话”只接受同一个人、同一条明确的肯定记录', async () => {
  const start = '引导员走上前后开始计时。';
  const cue = '若已过五秒，引导员说“请看上方”，';
  const q = '引导员什么时候可以开口？具体说什么？';
  for (const [tail, follow] of [
    ['不可勾选“已指导”。', scenario],
    ['只有第二次才勾选“已指导”。', scenario],
    ['并勾选“已指导”。', '小艾听到这句话，小周选了蓝色，两栏怎么记？'],
  ]) {
    const l = lesson(start + cue + tail, rules);
    const first = await reply(input(l, q), rank('开始计时'));
    assert.equal(first?.mode, '原句答疑');
    const next = await reply(input(l, follow, first!.refs[0]));
    assert.equal(next?.mode, '资料不足');
    assert.doesNotMatch(next!.answer, /独力完成：否/);
  }
  const no = await reply(input(lesson(start + '若选手犹豫五秒，他会说“好难选啊”。'), q), rank('开始计时'));
  assert.equal(no?.mode, '资料不足');
  assert.doesNotMatch(no!.answer, /好难选/);
  const limit = '未经许可严禁提醒选手。';
  const limited = await reply(input(lesson(start + cue + '并勾选“已指导”。' + limit), q), rank('开始计时'));
  assert.ok(limited?.answer.includes(limit));
});

test('不把旧规、例题、反向表述、不同选择或不同人当作同一判断的依据', async () => {
  const v = rules.replace('选蓝', '走东');
  const prompt = '小齐走东，接受了指导，两栏怎么记？';
  const other = '“配对成功”看颜色，走东就算错误。';
  const mixed = lesson(v);
  mixed.notes.push({
    id: 'n',
    type: 'note',
    text: other,
    star: false,
    created: '2026-12-26',
    time: 0,
    pinnedPage: 0,
    updated: 1,
  });
  for (const l of [lesson(v, other), mixed]) {
    const result = await reply(input(l, prompt));
    assert.equal(result?.mode, '出处对照');
    assert.equal(result?.refs.length, 2);
    assert.doesNotMatch(result!.answer, /配对成功：是/);
  }
  for (const text of ['# 反例\n' + v, '以下是已经停用的旧规。' + v, v + '以上两项只用于预赛。']) {
    const result = await reply(input(lesson(text), prompt));
    assert.equal(result?.mode, '资料不足');
    assert.doesNotMatch(result!.answer, /配对成功：是/);
  }
  for (const verb of ['拒绝走东', '走东北', '走东，小严赶到', '计划走东']) {
    const result = await reply(input(lesson(v), prompt.replace('走东', verb)));
    assert.equal(result?.mode, '资料不足');
  }
});

test('更正与限制不能被当作许可的尾注丢弃；动作接续不等于沿用同一字段', async () => {
  const text = '说明里可以删除“大约”。';
  const q = '能把说明里的“大约三次”删掉吗？';
  for (const s of [text + '上述做法是错的。', '# 反例\n' + text]) {
    assert.equal((await reply(input(lesson(s), q)))?.mode, '资料不足');
  }
  const two = await reply(input(lesson(text, '说明里严禁删除“大约”。'), q));
  assert.equal(two?.mode, '出处对照');
  assert.deepEqual(
    two!.refs.map((r) => r.page),
    [0, 1],
  );
  const l = lesson('借书时需要填写借书证号。然后把还书日期写在封面。');
  const r = await reply(input(l, '借书时需要填写什么？那要写在哪里？'), rank('借书证号'));
  assert.equal(r?.mode, '资料不足');
  assert.doesNotMatch(r!.answer, /还书日期/);
});

test('比较要同时说清两端和所问属性。只靠关键词、语义排错第一句时也能找到同一句依据', async () => {
  const cases = [
    [
      '排多场讲座的海报，场次之间和场次内部哪边留白多？',
      '如果海报上有好几场讲座，就把每场讲座的时间和地点排在对应的讲座名旁边。',
      '场次之间的空白要大于同一场次内部的间隔。',
    ],
    ['邮寄和自取，哪个费用更高？', '邮寄和自取费用都需要登记，费用高的先登记。', '自取的费用低于邮寄。'],
    ['快车与慢车哪种用时更短？', '快车与慢车的行程表按用时从短到长排列。', '慢车的耗时比快车更长。'],
  ];
  for (const [q, other, expected] of cases) {
    for (const similarity of [undefined, rank(other)]) {
      const r = await reply(input(lesson(other, expected), q), similarity);
      assert.equal(r?.mode, '原句答疑', q);
      assert.deepEqual(
        r.refs.map((s) => s.quote),
        [expected],
        q,
      );
      assert.equal(r.refs[0].page, 1);
    }
  }
});

test('两项各自与第三项比较、只比较了另一属性、别名部分重叠，都不能据此判定高低', async () => {
  const q = '东区和西区哪个温度高？';
  for (const s of [
    '东区和西区的温度都高于北区。',
    '东区温度较高，西区气温也高。',
    '东区的湿度高于西区的湿度，温度按小时测量。',
    '东区比西区海拔高，东区和西区都设有温度计。',
    '东区的温度高于北区，其他时间记录西区的气温。',
    '请记录东区和西区的温度。',
  ]) {
    const r = await reply(input(lesson(s), q), rank(s));
    assert.equal(r?.mode, '资料不足', s);
    assert.equal(r.refs.length, 0);
  }
  const s = '老校区的温度高于其他地点。';
  assert.equal((await reply(input(lesson(s), '老校区和校区哪个温度高？'), rank(s)))?.mode, '资料不足');
  const a = '夏天，东区温度高于西区。';
  const b = '冬天，西区气温高于东区。';
  const r = await reply(input(lesson(a, b), q));
  assert.equal(r?.mode, '出处对照');
  assert.deepEqual(r.refs.map((s) => s.quote).sort(), [a, b].sort());
  assert.doesNotMatch(r.answer, /不一致/);
});
