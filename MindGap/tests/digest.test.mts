import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blank,
  newLesson,
  parsePackage,
  type Lesson,
  type Activity,
  type Attempt,
  type Journal,
} from '../studio/src/core/model.ts';
import { atTime, shift } from '../studio/src/core/time.ts';
import { digest, dailyFacts } from '../studio/src/core/digest.ts';
import { pack, unpack, mergeWorkspace } from '../studio/src/core/handoff.ts';
import {
  records,
  totals,
  activity,
  successes,
  resultLabel,
  evidenceText,
} from '../studio/src/journal/evidence.ts';
import {
  snapshotOf,
  putJournal,
  withInsight,
  withReflection,
  reportMarkdown,
} from '../studio/src/journal/archive.ts';
import { nextStep } from '../studio/src/journal/step.ts';

const today = '2027-01-03';
const day = (n: number) => shift(today, n);
const now = new Date(today + 'T12:00:00');
function sample() {
  const w = blank();
  const l = newLesson('算法', '栈与队列', [{ title: '栈', text: '先进后出。' }], 'iris', day(-10));
  l.cards.push({
    id: 'a',
    time: 0,
    page: 0,
    due: day(2),
    step: 0,
    created: day(-8),
    question: '栈顶元素？',
    answer: '最后压入的元素',
    archived: false,
  });
  w.lessons.push(l);
  w.active = l.id;
  return { w, l };
}
function answer(l: Lesson, n: number, question: string, extra: Partial<Attempt> = {}) {
  const a: Attempt = {
    id: l.id + '-try' + l.attempts.length,
    card: l.cards[0].id,
    question,
    day: day(n),
    page: 0,
    answerAt: atTime(day(n), '10:10') + l.attempts.length,
    correct: true,
    hint: false,
    self: false,
    answer: '课堂内容',
    prompt: '我的作答',
    error: '',
    ...extra,
  };
  l.attempts.push(a);
  return a;
}
const exam = (opts: Partial<Activity> = {}): Activity => ({
  id: 'exam',
  course: '算法',
  kind: '考试',
  title: '期末考核',
  location: '东楼 A101',
  date: day(2),
  time: '08:30',
  end: '10:30',
  detail: '',
  ...opts,
});

test('只有示例素材时不显示分数或安排；用户在示例课的自测按真实行动计数并标明来源', () => {
  const { w, l } = sample();
  l.sample = 'search';
  l.cards[0].sample = true;
  l.cards[0].due = today;
  l.notes.push({
    id: 'demo',
    sample: true,
    created: today,
    updated: 1,
    type: 'question',
    text: '演示笔记',
    time: 0,
    star: false,
  });
  l.history.push({
    id: 'h',
    sample: true,
    parentId: null,
    page: 0,
    question: '演示提问',
    answer: '示例',
    time: 0,
    day: today,
    createdAt: today,
    refs: [],
    mode: '示例',
  });
  w.events.push(exam({ sample: true }));
  const empty = records(w, today, 7);
  assert.equal(activity(totals(empty)), 0);
  assert.equal(nextStep(w, empty, now), undefined);
  assert.doesNotMatch(digest(w, today).text, /分|答对|练习/);
  answer(l, 0, '栈是先进先出吗？');
  const j = digest(w, today);
  assert.equal(j.items.length, 1);
  assert.match(j.items[0].label, /示例课/);
  assert.match(j.title, /示例卡/);
  assert.equal(dailyFacts(w, today, now).independent.length, 1);
  assert.equal(nextStep(w, records(w, today, 7), now)?.kind, 'page');
});

test('示例课里的个人卡不算示例卡；周报、日报、归档标清示例卡作答，个人推荐不转向示例卡', () => {
  const { w, l } = sample();
  l.sample = 'sql';
  const mine = { ...l.cards[0], id: 'mine', sample: false };
  l.cards[0].sample = true;
  l.cards.push(mine);
  answer(l, -1, '昨天的示例卡');
  answer(l, 0, '自建卡', { card: mine.id });
  answer(l, 0, '示例变式');
  answer(l, 0, '示例提示', { hint: true });
  const before = structuredClone(w);
  const days = records(w, today, 7);
  const d = days.at(-1)!;
  assert.deepEqual(
    d.attempts.map((x) => x.sample),
    [true, true, false],
  );
  assert.match(
    evidenceText(
      totals(days),
      days.flatMap((x) => x.attempts),
    ),
    /练习 4 次，含示例卡 3 次（独立答对 2 次）/,
  );
  const archive = snapshotOf(d, undefined, +now);
  assert.equal(archive.snapshot?.attempts, 3);
  assert.equal(successes(d.counts), 2);
  assert.match(archive.text, /练习 3 次，含示例卡 2 次（独立答对 1 次）/);
  assert.equal(archive.title, '回看这次练习');
  assert.match(archive.text, /「自建卡」/);
  assert.match(archive.items[0].label, /示例卡/);
  assert.doesNotMatch(archive.items[2].label, /示例卡/);
  assert.match(archive.items[2].label, /示例课/);
  assert.equal(nextStep(w, days, now)?.title, '自建卡');
  assert.deepEqual(w, before);
  l.cards[0].archived = true;
  assert.equal(digest(w, today).text, archive.text);
  assert.match(reportMarkdown(archive), /含示例卡 2 次/);
});

test('有了自己的课堂，未做完的示例卡不再挤进日报推荐，已安排的提醒仍可查看', () => {
  const { w, l } = sample();
  l.sample = 'sql';
  l.cards[0].sample = true;
  answer(l, 0, '上次的错题', { correct: false });
  const step = () => nextStep(w, records(w, today, 7), now);
  assert.equal(step()?.kind, 'practice');
  w.lessons.push(newLesson('我的课', '第一讲', [], 'iris', today));
  assert.equal(step(), undefined);
  w.events.push(exam({ kind: '复习', date: today, lesson: l.id, card: 'a', time: '15:00', end: '15:30' }));
  assert.equal(step()?.kind, 'event');
});

test('提示、查看答案、无辅助自评和独立作答互斥统计，旧记录无 support 仍按提示处理', () => {
  const { w, l } = sample();
  answer(l, 0, '自评', { self: true });
  answer(l, 0, '自评有帮助', { self: true, hint: true, support: 'solution' });
  answer(l, 0, '旧版提示', { hint: true });
  answer(l, 0, '答案', { hint: true, support: 'solution' });
  answer(l, 0, '异常兼容', { hint: false, support: 'solution' });
  answer(l, 0, '答错', { correct: false });
  answer(l, 0, '答对');
  const { counts: c, independent, attempts } = records(w, today, 1)[0];
  assert.equal(c.attempts, 7);
  assert.equal(c.objective, 2);
  assert.equal(c.hints, 1);
  assert.equal(c.solutions, 3);
  assert.equal(c.self, 1);
  assert.equal(c.attempts, c.objective + c.hints + c.solutions + c.self);
  assert.equal(successes(c), 1);
  assert.equal(independent[0].a.question, '答对');
  assert.match(resultLabel(attempts[3]), /对照答案后答对/);
  assert.match(resultLabel(attempts[4]), /看提示后答对/);
  assert.match(evidenceText(c), /无提示客观题 2 次，独立答对 1 次/);
});

test('近七天按自然日跨年，题干比较使用可见区间之外的记录，原题与跨日变式有不同依据', () => {
  const { w, l } = sample();
  const old = answer(l, -9, '旧题', { correct: false });
  answer(l, -6, '旧题  ');
  answer(l, -1, '变式一');
  answer(l, 0, '变式二');
  answer(l, 0, '变式三');
  answer(l, 0, '变式三');
  answer(l, 1, '未来练习');
  l.attempts.reverse();
  const days = records(w, today, 7);
  assert.equal(days[0].day, '2026-12-28');
  assert.equal(days.at(-1)!.day, today);
  const c = totals(days);
  assert.equal(c.attempts, 5);
  assert.equal(c.cross, 3);
  assert.equal(c.repeat, 2);
  assert.equal(days[0].attempts[0].prior, old);
  assert.equal(days[6].attempts[1].prior?.day, day(-1));
  assert.equal(days[6].attempts[0].form, 'repeat');
  assert.equal(days[6].attempts[0].prior?.question, '变式三');
});

test('首次、原题、同日变式只比较同一张卡的客观作答，不能借自评制造迁移证据', () => {
  const { w, l } = sample();
  answer(l, -3, '自评', { self: true });
  answer(l, 0, '第一题');
  answer(l, 0, '换个问法');
  answer(l, 0, '第一题');
  answer(l, 0, '换个问法', { card: 'b' });
  const c = records(w, today, 1)[0].counts;
  assert.deepEqual([c.first, c.repeat, c.variant, c.cross], [2, 1, 1, 0]);
});

test('回看历史日不依赖现在的到期时间、未解标志和临近考试', () => {
  const { w, l } = sample();
  answer(l, -2, '那天的题');
  const before = digest(w, day(-2));
  l.cards[0].due = day(-4);
  l.notes.push({
    id: 'old',
    created: day(-5),
    type: 'question',
    text: '后来解决了吗？',
    time: 0,
    star: false,
    updated: 1,
  });
  w.events.push(exam());
  answer(l, 0, '今天的练习', { correct: false });
  assert.deepEqual(digest(w, day(-2)), before);
  const f = dailyFacts(w, day(-2), now);
  assert.equal(f.near.length + f.issues.length + f.due.length, 0);
  assert.equal(dailyFacts(w, today, now).near.length, 1);
  assert.equal(nextStep(w, records(w, day(-2), 7), now), undefined);
});

test('旧版正文先完整保留，重算必须显式提交；保留反思和经核对的 AI 补充，不追加同日副本', () => {
  const { w, l } = sample();
  const old: Journal = {
    day: today,
    title: '我的日报',
    text: '原有文字\n\n老师提醒我留意边界',
    model: '早期模型',
    items: [],
  };
  w.journals.push(old);
  assert.equal(parsePackage(w).journals[0].snapshot, undefined);
  const prior = withReflection(withInsight(old, '本地模型', '我的修订版'), '记住出栈顺序。');
  w.journals = putJournal(w.journals, old, prior);
  answer(l, 0, '先压入甲，再压入乙');
  const draft = snapshotOf(records(w, today, 1)[0], prior, +now);
  assert.deepEqual(w.journals, [prior]);
  assert.equal(draft.original?.text, old.text);
  w.journals = putJournal(w.journals, prior, draft);
  answer(l, 0, '新题', { hint: true });
  assert.equal(w.journals[0].snapshot?.attempts, 1);
  const next = snapshotOf(records(w, today, 1)[0], draft, +now + 60_000);
  assert.equal(next.snapshot?.attempts, 2);
  assert.equal(next.reflection, prior.reflection);
  assert.deepEqual(next.original, draft.original);
  assert.deepEqual(next.insight, prior.insight);
  assert.throws(() => putJournal(w.journals, prior, next), /已变化/);
  assert.throws(() => withReflection(next, '  '), /一句/);
  assert.throws(() => withInsight(next, '测试', ' '), /核对/);
  assert.throws(() => snapshotOf(records(w, day(-1), 1)[0], next), /日期/);
  const md = reportMarkdown(next);
  assert.match(md, /我的修订版/);
  assert.match(md, /原有文字/);
  assert.match(md, /记住出栈顺序/);
  assert.doesNotMatch(reportMarkdown(draft), /新题/);
  assert.equal(putJournal(w.journals, draft, next).length, 1);
});

test('归档快照随完整学习包恢复，来源数与练习计数各自保存，反思与 AI 补充不丢失', async () => {
  const { w, l } = sample();
  for (let i = 0; i < 10; i++) answer(l, 0, '新题' + i);
  const j = withInsight(
    withReflection(snapshotOf(records(w, today, 1)[0], undefined, +now), '多做边界案例'),
    '本机',
    '逐行跟踪',
  );
  w.journals = [j];
  assert.equal(j.snapshot?.attempts, 10);
  assert.equal(j.items.length, 6);
  const file = await pack(
    w,
    async () => {
      throw Error('没有附件');
    },
    '',
    () => {},
  );
  const packet = await unpack(new File([file], '备份.mgpack'), '', () => {});
  assert.deepEqual(mergeWorkspace(blank(), packet, 'restore').workspace.journals, [j]);
});

test('今天的一步优先复习同一门考试的弱项；看过答案不说成看提示，最近独立答对不误列为待重试', () => {
  const { w, l } = sample();
  const other = newLesson('算法进阶', '另一个班', [], 'peach', today);
  other.cards.push({ ...l.cards[0], id: 'b' });
  w.lessons.push(other);
  answer(l, -2, '栈顶是谁？', { hint: true, support: 'solution' });
  answer(other, 0, '最近另一门课', { hint: true });
  w.events.push(exam({ id: '过期', date: today }), exam({ id: '示例', sample: true }), exam());
  const step = () => nextStep(w, records(w, today, 7), now);
  const next = step();
  assert.equal(next?.kind, 'practice');
  assert.equal(next?.event?.id, 'exam');
  assert.match(next!.why, /对照了答案/);
  answer(l, 0, '换一道题');
  assert.equal(step()?.title, '最近另一门课');
  answer(other, 0, '再做一次');
  assert.equal(step()?.kind, 'event');
  w.events.push(
    exam({ id: '计划', kind: '复习', date: today, lesson: l.id, card: 'a', time: '15:00', end: '16:00' }),
  );
  assert.equal(step()?.event?.id, '计划');
  w.events.push(
    exam({ id: '即将开始', date: today, time: '12:15', end: '13:05', location: '第一教学楼 202' }),
  );
  assert.equal(step()?.event?.id, '即将开始');
  assert.equal(step()?.why, '第一教学楼 202');
});
