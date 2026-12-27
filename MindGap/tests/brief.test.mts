import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blank, newLesson, type Activity } from '../studio/src/core/model.ts';
import { dataset, priority, requestFor, rangeFor } from '../studio/src/brief/plan.ts';
import { photoSearch, photoShortcut } from '../studio/src/brief/photos.ts';
import { assess, challenge, fromSource } from '../studio/src/core/practice.ts';

const date = '2027-01-03';
const now = +new Date(date + 'T12:00');
const task: Activity = {
  id: 'h',
  kind: '作业',
  course: '函数',
  title: '实验报告',
  location: '',
  date,
  time: '15:00',
  end: '16:30',
  detail: '',
};
function setup() {
  const w = blank();
  const l = newLesson('高等数学', '导数', [{ title: '割线', text: '割线和切线' }], 'iris', date);
  w.lessons = [l];
  w.active = l.id;
  return { l, w };
}

test('一条请求可以组合模块；跨年、跨周和追问保留课程，不重复创建日程', () => {
  const { w, l } = setup();
  const r = requestFor('明天的高等数学日程和作业', w.lessons);
  assert.deepEqual(r.panels, ['agenda', 'homework']);
  const next = requestFor('那后天呢？', w.lessons, r);
  assert.deepEqual(next.panels, r.panels);
  assert.equal(next.period, '后天');
  assert.equal(next.course, l.course);
  assert.equal(next.create, false);
  const planned = requestFor('明天有几节课', w.lessons);
  assert.deepEqual(planned.panels, ['agenda']);
  assert.equal(requestFor('那作业呢', w.lessons, planned).period, '明天');
  const tasks = requestFor('明天待交作业', w.lessons);
  assert.ok(requestFor('后天呢', w.lessons, tasks).pendingOnly);
  assert.deepEqual(rangeFor(date, '本周'), ['2026-12-28', '2027-01-03']);
  assert.deepEqual(rangeFor(date, '下周'), ['2027-01-04', '2027-01-10']);
  assert.deepEqual(requestFor('给我出一道高数题', w.lessons).panels, ['quiz']);
  assert.deepEqual(requestFor('这道作业题怎么解', w.lessons).panels, []);
  assert.deepEqual(requestFor('复习和掌握情况', w.lessons).panels, ['review', 'mastery']);
});
test('找板书按存入日、课堂和照片类型筛选；改动旧照片不把它挪到今天', () => {
  const { l, w } = setup();
  const base = {
    id: 'shot',
    type: 'photo' as const,
    text: '斜拍',
    ocr: '导数',
    file: 'image',
    created: date,
    updated: now,
    time: 13,
    star: false,
  };
  l.notes.push(
    base,
    { ...base, id: 'other', created: '2027-01-02', updated: now + 120000 },
    { ...base, id: 'sample', sample: true },
    { ...base, id: 'no-file', file: undefined },
    { ...base, id: 'hand', type: 'ink' },
  );
  const extra = newLesson('英语', '阅读', [{ title: 'A', text: 'B' }], 'iris', date);
  extra.notes.push({ ...base, id: 'read', file: 'reading' });
  w.lessons.push(extra);
  const first = requestFor('帮我找今天的高数板书', w.lessons);
  assert.deepEqual(first.panels, ['classes']);
  assert.equal(first.course, '高等数学');
  assert.deepEqual(
    dataset(w, now, first).photos?.map((x) => x.n.id),
    ['shot'],
  );
  const previous = requestFor('那昨天呢？', w.lessons, first);
  assert.equal(previous.course, first.course);
  assert.deepEqual(
    dataset(w, now, previous).photos?.map((x) => x.n.id),
    ['other'],
  );
  assert.equal(dataset(w, now, requestFor('全部课堂照片', w.lessons, previous)).photos?.length, 3);
  assert.deepEqual(dataset(w, now, requestFor('明天的板书', w.lessons)).photos, []);
  assert.deepEqual(requestFor('明天作业呢？', w.lessons, first).panels, ['homework']);
  assert.equal(requestFor('这道板书题怎么解', w.lessons, first).photos, undefined);
  assert.equal(photoShortcut(w.lessons, date), '今天的板书');
  assert.equal(photoShortcut(w.lessons, '2027-01-04'), '全部板书');
  assert.equal(photoShortcut([{ ...l, notes: l.notes.slice(-3) }], date), undefined);
  assert.equal(requestFor('打开班级相册以外的课堂', w.lessons).photos, undefined);
});
test('在板书中找字，日期和课程只从关键词以外读取，保留原 OCR 拼写与数学符号', () => {
  const { l, w } = setup();
  const shot = {
    id: 'original',
    file: 'image',
    created: date,
    updated: now,
    type: 'photo' as const,
    time: 0,
    star: false,
    text: '订正：切线',
    ocr: '今天的作业\nＦrOnT 改为一，rear 不动。\nx² ≤ y。',
  };
  l.notes.push(shot, { ...shot, id: 'old', created: '2026-12-26', text: '课堂照片', ocr: 'front 变了' });
  const extra = newLesson('英语', '阅读', [{ title: 'A', text: 'B' }], 'iris', date);
  extra.notes.push({ ...shot, id: 'other', text: '导数', ocr: '高数' });
  w.lessons.push(extra);
  const find = (text: string, prev?: ReturnType<typeof requestFor>) =>
    dataset(w, now, requestFor(text, w.lessons, prev)).photos!;
  assert.deepEqual(
    find('找带有「今天的作业」的板书').map((x) => x.n.id),
    ['original'],
  );
  assert.deepEqual(
    find('板书里搜：高数').map((x) => x.n.id),
    ['other'],
  );
  assert.equal(find('高数板书里搜：切线')[0].hit!.kind, '笔记');
  assert.equal(find('板书里搜：导数')[0].n.id, 'other');
  assert.equal(find(photoSearch + '「导数」')[0].n.id, 'other');
  assert.equal(find(photoSearch + 'front\n改为一')[0].hit!.matched, 'ＦrOnT 改为一');
  const excerpt = '为什么要新建作业？\n' + '明天的高数'.repeat(16);
  assert.deepEqual(requestFor(photoSearch + excerpt, w.lessons), {
    panels: ['classes'],
    photos: true,
    phrase: excerpt,
  });
  const current = requestFor('今天高数板书里搜：front改为一', w.lessons);
  assert.equal(current.course, l.course);
  assert.equal(dataset(w, now, current).photos![0].hit!.matched, 'ＦrOnT 改为一');
  assert.equal(find('帮我找写着front的照片').length, 2);
  assert.equal(find('找包含x²的板书')[0].hit!.matched, 'x²');
  assert.equal(find('板书里搜:x2').length, 0);
  assert.equal(find('板书里搜:课堂照片').length, 0);
  assert.equal(find('板书里搜:.*?').length, 0);
  const follow = requestFor('上周呢？', w.lessons, current);
  assert.equal(follow.phrase, current.phrase);
  assert.equal(follow.course, current.course);
  assert.deepEqual(rangeFor(date, follow.period), ['2026-12-21', '2026-12-27']);
  assert.equal(find('上周呢？', current).length, 0);
  assert.equal(find('上周的板书里搜:front')[0].n.id, 'old');
  assert.deepEqual(rangeFor(date, '前天'), ['2027-01-01', '2027-01-01']);
  assert.equal(requestFor('全部课堂照片', w.lessons, current).phrase, undefined);
  assert.equal(requestFor('请解释板书里的“高等数学”', w.lessons, current).photos, undefined);
});
test('跨日任务按截止时间筛选，优先将到期的个人任务，不把过去时段当完成', () => {
  const { w } = setup();
  const overnight = { ...task, id: 'overnight', end: '01:00', endDate: '2027-01-04' };
  w.events = [
    { ...task, id: 'old', date: '2027-01-01' },
    overnight,
    { ...task, id: 'sample', sample: true, end: '15:30' },
    task,
    { ...task, id: 'done', completed: true },
  ];
  const d = dataset(w, now);
  assert.equal(priority(d, now).event?.id, task.id);
  assert.equal(d.pending.length, 4);
  assert.deepEqual(
    dataset(w, now, requestFor('明天作业', w.lessons)).homework.map((x) => x.id),
    ['overnight'],
  );
  assert.equal(dataset(w, now, requestFor('今天待交作业', w.lessons)).homework.length, 2);
  assert.equal(w.events[0].completed, undefined);
});
test('掌握情况只取近七天独立客观练习，使用提示、自评和原题重复均可核对', () => {
  const { l, w } = setup();
  const c = { ...fromSource(0, 0, '求导', '切线'), topic: 'slope', due: date };
  l.cards.push(c);
  const t = challenge(l, c);
  assert.ok(t.options);
  for (const [day, hint] of [
    ['2026-12-27', false],
    ['2027-01-01', false],
    [date, true],
  ] as const) {
    const a = assess(c, t, '', true, hint, day).attempt;
    a.answerAt = +new Date(day + 'T09:00');
    l.attempts.push(a);
  }
  l.attempts.push(assess(c, { ...t, options: undefined }, '', true, false, date).attempt);
  const d = dataset(w, now);
  assert.equal(d.answers.length, 3);
  assert.equal(d.assisted, 1);
  assert.equal(d.objective.length, 2);
  assert.equal(d.independent.length, 1);
  assert.equal(d.independent[0].form, 'repeat');
  assert.equal(priority(d, now).card?.id, c.id);
});
test('没有个人课堂或记录时，不构造掌握度、练习、任务或虚假课件', () => {
  const d = dataset(blank(), now);
  assert.equal(d.selected, undefined);
  assert.equal(d.answers.length + d.weak.length + d.pending.length + d.due.length, 0);
  assert.ok(!priority(d, now).lesson);
});
