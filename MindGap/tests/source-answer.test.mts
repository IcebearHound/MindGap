import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, newLesson } from '../studio/src/core/model.ts';
import { ask, type GuideInput } from '../studio/src/grounding/ask.ts';
import { reply, shortHandout } from '../studio/src/grounding/reply.ts';
import { requirement } from '../studio/src/grounding/requirement.ts';
import { turnVoice, subject } from '../studio/src/intelligence/voice.ts';
import { citation } from '../studio/src/intelligence/search/passages.ts';
import { claimLinks } from '../studio/src/ui/claimLinks.ts';
import { questions } from '../studio/src/grounding/goals.ts';
import { decide } from '../studio/src/grounding/decision.ts';
import { interpret } from '../studio/src/grounding/index.ts';
import { combine, studyText } from '../studio/src/grounding/retrieve.ts';
import { highlight } from '../studio/src/grounding/versions.ts';

function course(...rows: string[]) {
  return newLesson(
    '写作课',
    '课堂摘记',
    rows.map((text, i) => ({ title: '课件 ' + (i + 1), text })),
    'iris',
    '2026-12-26',
  );
}

test('分别答两个问题，跨页回查不借错题，单独一句为什么不拆开', async () => {
  const a = '采访完成后，先检查手机是否还在录音。';
  const b = '成片送审时，文件必须保留原有的时间码。';
  const l = course(a, '# 课堂安排\n今天讨论剪辑流程。', b);
  const q = '刚做完采访要检查什么？成片送审时要留着时间码吗？';
  const prompts: string[] = [];
  const r = await reply(input(l, q), async (s, docs) => {
    prompts.push(s);
    return docs.map((d) => (d.includes(s.includes('采访') ? '录音' : '时间码') ? 0.85 : 0.3));
  });
  assert.deepEqual(
    r!.refs.map((s) => s.quote),
    [a, b],
  );
  assert.match(r!.answer, /第一问[\s\S]*是否还在录音[\s\S]*第二问[\s\S]*时间码/);
  assert.deepEqual(questions(q), ['刚做完采访要检查什么？', '成片送审时要留着时间码吗？']);
  assert.equal(questions('交卷前能改成片吗？为什么？'), undefined);
  assert.equal(questions('可退票吗？什么情况下会这样？'), undefined);
  const linked = claimLinks(r!);
  assert.ok(linked?.complete);
  assert.deepEqual(
    linked.claims.map((x) => x.source?.page),
    [0, 2],
  );
  assert.ok(prompts.length <= 2);
});

test('原句链接只认完整语句；部分重叠、来源歧义、提示和模型输出都不作逐句归因', () => {
  const x = '取消预约必须登记姓名。',
    y = '当天可以现场领票。';
  const l = course(x, y, '取消预约不必须登记姓名。');
  const refs = l.slides.map((s, page) => citation({ lesson: l, page, ...s }, s.text));
  const a = { mode: '原句答疑 · 推导 · 标准', refs, answer: '**第一问**\n' + x + '\n\n' + y };
  assert.equal(claimLinks(a)?.complete, false);
  assert.equal(claimLinks({ ...a, refs: [...refs, { ...refs[0], page: 3 }] }), undefined);
  assert.equal(claimLinks({ ...a, answer: '必须登记姓名。\n\n' + y }), undefined);
  assert.equal(claimLinks({ ...a, mode: '模型生成 · 推导' }), undefined);
  assert.equal(claimLinks({ ...a, mode: '原句答疑 · 启发' }), undefined);
});

test('没有证据的半问只能说资料不足；缺失条件不拿别的章节代替', async () => {
  const l = course('展厅按照预约的先后顺序叫号。', '讲座按报名时间先后选人。');
  l.slides[0].title = '展厅预约';
  l.slides[1].title = '讲座入场';
  const a = await reply(input(l, '展厅预约按什么顺序选人？'), async (_, docs) => docs.map(() => 0.81));
  assert.equal(a!.mode, '资料不足');
  const b = await reply(input(l, '展厅的叫号顺序是什么？讲座入场的价格是多少元？'), async (_, docs) =>
    docs.map((s) => (s.includes('展厅') ? 0.88 : 0.5)),
  );
  assert.match(b!.answer, /第一问[\s\S]*叫号[\s\S]*第二问[\s\S]*没有找到/);
  assert.deepEqual(
    b!.refs.map((x) => x.page),
    [0],
  );
});
function input(lesson: ReturnType<typeof course>, question: string, props: Partial<GuideInput> = {}) {
  const { hint, profile } = turnVoice(defaults, lesson, 0, question);
  const args: GuideInput = { lesson, page: 0, question, refs: [], profile, hint, resolved: true, ...props };
  if (!props.refs) args.refs = shortHandout(args) ?? [];
  return args;
}
const skipped = async () => {
  throw Error('do not allocate semantic model');
};

test('一次性讲法不被问句重新覆盖，讲法不写进主题，也不裁掉术语', async () => {
  const l = course('平均速度是位移与时间的比值。平均速率是路程与时间的比值。');
  const q = '请用类比讲解，平均速度和平均速率一样吗？';
  const { profile } = turnVoice(defaults, l, 0, q, false, { style: '推导', depth: '标准', level: '熟练' });
  const explicit = input(l, q, { profile });
  assert.equal(ask(explicit).style, '推导');
  const plan = await reply(explicit, skipped);
  assert.match(plan!.answer, /位移.*路程/);
  assert.doesNotMatch(plan!.answer, /底座/);
  assert.match((await reply(input(l, q), skipped))!.answer, /底座/);
  for (const s of [
    '请别打比方，什么是平均速度？',
    '不要用类比。平均速度是什么意思？',
    '平均速度是什么意思？不用类比。',
  ]) {
    const a = input(l, s);
    assert.equal(a.profile.style, '推导');
    assert.equal(ask(a).name, '平均速度');
    assert.match((await reply(a, skipped))!.answer, /位移.*时间/);
  }
  for (const s of ['什么是类比推理？', '用类比推理分析有什么限制？', '类比法和演绎法一样吗？'])
    assert.equal(subject(s), s);
});

test('先保留情境，再拆步骤；不能把步骤明明齐全的课件说成没有操作顺序', async () => {
  const text = '校对两次观测时，先选取特征点，再解算变换矩阵，最后应用变换矩阵。';
  const l = course('# 图像配准\n' + text);
  l.slides[0].title = '图像配准';
  const plan = await reply(input(l, '图像配准的操作顺序是什么？'), skipped);
  assert.match(
    plan!.answer,
    /1\. 校对两次观测时，先选取特征点。\n2\. 再解算变换矩阵。\n3\. 最后应用变换矩阵。/,
  );
  assert.doesNotMatch(plan!.answer, /没有给出/);
  assert.equal(plan!.refs[0].quote, text);
});

test('只把问题相关的完整句送去排序；不要返回页名、原问题、片段或旧引文', async () => {
  const target = '陶片表面必须全干，才可入柜。';
  const l = course('陶片需要登记吗？', '# 入库\n标签编号写在盒盖左侧。' + target + '每只盒子只放一件藏品。');
  const p = input(l, '这块陶片还有水迹，我能直接收起来吗？');
  const saved = structuredClone(p);
  const result = await reply(p, async (query, docs) => {
    assert.equal(query, p.question);
    assert.equal(
      docs.some((d) => /#|登记吗/.test(d)),
      false,
    );
    return docs.map((d) => (d.includes('全干') ? 0.82 : 0.45));
  });
  assert.equal(result?.mode, '原句答疑');
  assert.equal(result!.refs.length, 1);
  assert.equal(result!.refs[0].page, 1);
  assert.equal(result!.refs[0].quote, target);
  assert.match(result!.answer, /全干/);
  assert.deepEqual(p, saved);
});

test('两项要求必须有不同依据；跨页的出处不能合并，不用同名词根猜另一项', async () => {
  const air = '空运件在交接后两个工作日内送达。';
  const sea = '海运件在到港后办理入库手续。';
  const l = course(air, sea);
  const q = '空运件和海运件分别怎么处理？';
  const r = await reply(input(l, q), async (_, docs) => docs.map((_, i) => 0.78 - i * 0.08));
  assert.deepEqual(
    r!.refs.map((x) => x.quote),
    [air, sea],
  );
  assert.deepEqual(
    r!.refs.map((x) => x.page),
    [0, 1],
  );
  const missing = await reply(input(course(air), q), async () => [0.87]);
  assert.equal(missing?.mode, '资料不足');
  assert.deepEqual(missing!.refs, []);
});

test('只给提示时，连标签和引文都不暴露原答案', async () => {
  const l = course('档案号是档案永久保留的唯一标识。');
  const a = input(l, '只给提示，什么是档案号？');
  const p = await reply(a, skipped);
  assert.doesNotMatch(JSON.stringify(p), /永久保留|唯一/);
  assert.equal(shortHandout(a), undefined);
});

test('强语义匹配不等于有数值。排除单位错位、物理量错位和题干中的数值', async () => {
  const l = course('本学期读书会在主楼演讲厅举行。讲者展示了 38 张投影片。');
  const q = '本学期读书会有多少名学生参加？';
  const a = input(l, q);
  assert.equal((await reply(a, skipped))!.mode, '资料不足');
  const second = input(course('每块木板的长度为两米。按预先确定的间距布设木板。'), '木板之间要相隔多少米？');
  assert.equal((await reply(second, skipped))!.mode, '资料不足');
  const need = (s: string) => requirement(s, ask({ ...a, question: s }));
  assert.equal(need('相邻展台的间距是多少米？')?.supports('相邻展台间距为 2.5 米。'), true);
  assert.equal(need('展览开放几天？')?.supports('展览开放 3 天。'), true);
  assert.equal(need('促销是哪几天？')?.supports('五月一日到五月三日。'), true);
  assert.equal(need('我再试几次就能提高成绩吗？'), undefined);
  const note = {
    type: 'note' as const,
    created: '2026-12-26',
    star: false,
    id: 'n',
    time: 3,
    updated: 3,
    text: '本学期读书会有 32 名学生参加。',
  };
  l.notes.push(note);
  assert.equal(shortHandout(a), undefined);
  const ref = citation({ lesson: l, title: '', text: note.text, note }, note.text);
  const b = await reply(input(l, q, { refs: [ref], context: q }), async (_, docs) => docs.map(() => 0.8));
  assert.equal(b!.refs[0].note, note.id);
  assert.match(b!.answer, /32/);
});

test('不把不可靠的自动转写、错误命题和先前 AI 摘录当成新的原句', async () => {
  const l = course('误区：展品低于三件不用登记。');
  l.cues = [{ start: 2, end: 4, origin: 'asr', text: '展品低于三件不必登记。' }];
  l.notes.push({
    id: 'n',
    time: 1,
    star: false,
    created: '2026-12-26',
    updated: 1,
    type: 'ai',
    text: '展品低于三件不用登记。',
  });
  const r = await reply(input(l, '展品很少能跳过登记吗？'), skipped);
  assert.equal(r!.mode, '资料不足');
  assert.deepEqual(r!.refs, []);
});

test('分页很多或已挂音频转写时，继续使用原有全课检索入口，精讲只带用过的证据', async () => {
  const l = course(...Array.from({ length: 9 }, (_, i) => '标题' + i));
  const excerpt = '图像滤波是一种抑制图像噪声的处理方法。';
  l.slides[8].text = '无关标题。\n' + excerpt;
  const ref = citation({ lesson: l, page: 8, ...l.slides[8] }, excerpt);
  const a = input(l, '什么是图像滤波？', { refs: [ref] });
  assert.equal(shortHandout(a), undefined);
  const r = await reply(a, skipped);
  assert.deepEqual(
    r!.refs.map((s) => s.quote),
    [excerpt],
  );
});

test('并列问句带回限定词，不把未知数、目的或追问当成一个新任务', () => {
  assert.deepEqual(questions('如果设备断线，现场记录怎么写，备份文件放哪一页？'), [
    '如果设备断线，现场记录怎么写？',
    '如果设备断线，备份文件放哪一页？',
  ]);
  assert.deepEqual(questions('有一份还没盖章的申请。照片要几张，申请能交吗？'), [
    '有一份还没盖章的申请。照片要几张？',
    '有一份还没盖章的申请能交吗？',
  ]);
  for (const q of [
    '想知道大概能存多少首歌，应该在哪里查询容量？',
    '两种门票分别什么价格，哪个更划算？',
    '箱子是什么材料，还要包起来吗？',
    '一条线有好几个观测点，该按什么顺序选？',
    '我已经试了好几次，哪个步骤需要改？',
  ])
    assert.equal(questions(q), undefined);
});

test('起止共用一个单位和情境，不把无主语的终点拆成单独一题', async () => {
  for (const q of [
    '定义测量区间时，哪一秒开始，记到哪一秒结束？',
    '剪辑时从哪一帧起，截到哪一帧为止？',
    '线下讲座何时开始，何时结束？',
  ])
    assert.equal(questions(q), undefined);
  assert.deepEqual(questions('前台登记哪一天开始，线上预约哪一天结束？'), [
    '前台登记哪一天开始？',
    '线上预约哪一天结束？',
  ]);
  const sentence = '向前过线时按下计时器，记为零圈，跑完第三圈时停表。';
  const q = '用计时器时，哪一刻算第零圈，数到哪一刻停？';
  const answer = await reply(input(course(sentence), q), async (part, docs) =>
    docs.map(() => (part.includes('计时器') ? 0.87 : 0.34)),
  );
  assert.doesNotMatch(answer!.answer, /没有找到|第二问/);
  assert.match(answer!.answer, /零圈.+第三圈/);
  assert.deepEqual(
    answer!.refs.map((r) => r.quote),
    [sentence],
  );
});

test('查询渠道、型号和单位各有门槛；否定的“相同”不是平手', async () => {
  const l = course('询价时先写好材料清单。相机的画幅可以不同。每张表有十行。');
  const need = (s: string) => requirement(s, ask(input(l, s)));
  const source = need('附近的材料报价该去哪里查？')!;
  assert.equal(source.supports('材料报价为 500 元。'), false);
  assert.equal(source.supports('材料报价可在厂商官网查询。'), true);
  const log = need('补交了多少份该看哪张清单？')!;
  assert.equal(log.supports('补交份数以现场清单为准。'), true);
  assert.equal(log.supports('总共交了十份。'), false);
  assert.equal(need('实训要用哪款相机拍摄？')?.supports('镜头焦距为 50mm。'), false);
  const rate = need('每分钟扫描多少行？')!;
  assert.equal(rate.supports('每张表有十行。'), false);
  assert.equal(rate.supports('每分钟扫描五十行。'), true);
  assert.equal(need('每本书的厚度不一样，应该怎么排书架？'), undefined);
  assert.equal(ask(input(l, '每本书的厚度不一样，应该怎么排书架？')).mode, 'overview');
  assert.equal(ask(input(l, '引用原话需要标明出处吗？')).wanted, undefined);
  assert.equal(ask(input(l, '老师的原话是怎么说的？')).wanted, '转写');
});

test('两侧命名和大小关系都明确时才适用分支；顺序颠倒、等号和否定分别处理', () => {
  const rule = '若进水量大于出水量，则水位上升；若进水量小于出水量，则水位下降。';
  const { passages } = interpret(input(course(rule), '水位怎么变？'));
  const check = (q: string) => decide(q, passages[0], passages)?.answer;
  assert.match(check('进水量高于出水量，水位怎么变？')!, /水位上升/);
  assert.match(check('出水量大于进水量，水位怎么变？')!, /水位下降/);
  for (const q of [
    '流速高于出水量，水位怎么变？',
    '进水量不低于出水量，水位怎么变？',
    '进水量等于出水量，水位怎么变？',
    '进水量 > 出水量，也可能进水量 < 出水量，水位怎么变？',
    '进水量并非小于出水量，水位怎么变？',
  ])
    assert.equal(check(q), undefined);
  const text =
    '额外供给的清水是净补给量。额外消耗的清水是净消耗量。只考虑水箱时，若净补给量大于净消耗量，则水位上升；若净补给量小于净消耗量，则水位下降。';
  const p = interpret(input(course(text), '水位怎么变？')).passages;
  const mapped = (s: string) => decide(s, p[2], p);
  const r = mapped('增加的供给的清水小于新增的消耗的清水，只看水箱，水位怎么变？');
  assert.equal(r?.used.length, 3);
  assert.match(r!.answer, /水位下降/);
  assert.equal(mapped('净补给量小于净消耗量，整个系统水位怎么变？'), undefined);
});

test('问题不挤占原句位置，分问轮流取证，总数有上限', () => {
  const l = course('应在进场前核对票面信息。', '观众从西侧大厅离场。', '普通票须提前取票。');
  const refs = l.slides.map((slide, page) => citation({ lesson: l, page, ...slide }, slide.text));
  const source = { lesson: l, ...l.slides[0], page: 0 };
  assert.equal(studyText()(source, '如何入场？' + source.text), source.text);
  assert.equal(studyText('转写')(source, source.text), '');
  assert.deepEqual(
    combine(
      [
        [refs[0], refs[1]],
        [refs[2], refs[1]],
      ],
      2,
    ),
    [refs[0], refs[2]],
  );
  assert.deepEqual(combine([refs, refs.slice(1)]), refs);
});

test('把不同记录放在一起，并逐句保留引用。指定来源时只认该来源；提示时不得揭晓', async () => {
  const l = course('完成交接后请到东侧窗口办理手续。');
  l.notes.push({
    id: 'n',
    type: 'note',
    time: 37,
    text: '完成交接后请到北侧窗口办理手续。',
    star: false,
    pinnedPage: 0,
    created: l.date,
    updated: l.updated,
  });
  l.cues = [{ start: 12, end: 18, text: '完成交接后请到南侧窗口办理手续。', origin: 'manual' }];
  const sim = async (_: string, docs: string[]) => docs.map(() => 0.87);
  const question = '交接之后去哪边办手续？';
  const a = await reply(input(l, question), sim);
  assert.equal(a!.mode, '出处对照');
  assert.match(a!.answer, /\*\*东\*\*[\s\S]*\*\*南\*\*[\s\S]*\*\*北\*\*/);
  assert.deepEqual(
    a!.refs.map((r) => [r.kind, r.time]),
    [
      ['课件', 0],
      ['转写', 12],
      ['笔记', 37],
    ],
  );
  assert.equal(claimLinks(a!)?.complete, true);
  for (const [prefix, kind] of [
    ['笔记里', '笔记'],
    ['老师的原话里', '转写'],
    ['课件上', '课件'],
  ]) {
    const b = await reply(input(l, prefix + question), sim);
    assert.deepEqual(
      b!.refs.map((r) => r.kind),
      [kind],
    );
  }
  const hint = await reply(input(l, '只给提示，' + question), skipped);
  assert.doesNotMatch(JSON.stringify(hint ?? {}), /侧窗口/);
  assert.deepEqual(highlight(['共 345 人', '共 348 人']), ['共 **345** 人', '共 **348** 人']);
  assert.deepEqual(highlight(['公式 $k=2$', '公式 $k=3$']), ['公式 $k=2$', '公式 $k=3$']);
});
