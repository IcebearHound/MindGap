import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blank, newLesson, uid, type Workspace, type Lesson } from '../studio/src/core/model.ts';
import { classroomScope, attachmentSize } from '../studio/src/network/scope.ts';
import { comparison } from '../studio/src/network/changes.ts';
import { reconcile } from '../studio/src/network/reconcile.ts';

const day = '2026-06-08';
const lesson = (name: string) => newLesson('材料', name, [{ title: name, text: '课堂' }], 'sky', day);
function sample() {
  const w = blank();
  const large = lesson('录音课');
  const small = lesson('习题课');
  w.lessons = [large, small, lesson('实验课')];
  w.active = large.id;
  large.files = [{ id: uid(), kind: 'audio', name: '上半场.m4a', size: 170_000_000, type: 'audio/mp4' }];
  large.audio = large.files[0].id;
  const title = '实验课准备';
  const e = {
    id: uid(),
    lesson: large.id,
    title,
    date: day,
    time: '14:30',
    end: '15:15',
    kind: '实验' as const,
    location: '三楼',
    detail: '',
    course: large.course,
  };
  w.events = [e, { ...e, id: uid(), lesson: small.id, title: '只复习小课' }];
  const item = {
    lesson: large.id,
    page: 0,
    time: 0,
    label: '第 1 页',
    quote: '仅录音课有',
    kind: '课件' as const,
  };
  w.journals = [
    { day, text: '引用课堂', title: '6月8日', model: '', items: [item] },
    { day: '2026-06-09', text: '自评', title: '6月9日', model: '', items: [] },
  ];
  return w;
}
function change(l: Lesson, text: string) {
  l.notes.push({ id: uid(), text, type: 'note', time: 10, created: day, updated: 1, star: false });
}
function finish(a: Workspace, b: Workspace, base: Workspace | undefined, paused: string[]) {
  const scope = classroomScope(a, b, base, paused);
  const p = reconcile(scope.base, scope.local, scope.other!);
  assert.equal(p.problem, '');
  assert.equal(p.pending, 0);
  return scope.assemble(p.result!);
}

test('首次选择：暂停的大课、引用日程与整份日报不上传，其他课堂和日期照常同步', () => {
  const w = sample(),
    l = w.lessons[0];
  const v = classroomScope(w, undefined, undefined, [l.id]);
  assert.equal(attachmentSize(v.local), 0);
  assert.equal(attachmentSize(w), 170_000_000);
  const { device, cloud, shared } = v.assemble(v.local);
  assert.deepEqual(device, w);
  assert.deepEqual(cloud.lessons, w.lessons.slice(1));
  assert.deepEqual(cloud.events, w.events.slice(1));
  assert.deepEqual(cloud.journals, w.journals.slice(1));
  assert.equal(cloud.active, cloud.lessons[0].id);
  assert.equal(JSON.stringify(cloud).includes(l.id), false);
  assert.equal(JSON.stringify(shared).includes(l.id), false);
  assert.equal(comparison(v.local, undefined, v.local)?.removed, 0);
  assert.throws(() => v.assemble(w), /范围/);
});

test('三种方式均保留两端各自暂停的课堂与冲突日程；云端版、本机版仅影响范围内的记录', () => {
  const base = sample(),
    a = structuredClone(base),
    b = structuredClone(base);
  const id = base.active;
  a.lessons[0].title = '仅本机改';
  b.lessons[0].title = '仅云端改';
  a.journals[0].items = [];
  a.events[0].lesson = a.lessons[1].id;
  b.events[0].title = '另一端曾改过';
  change(a.lessons[1], '本机参与');
  change(b.lessons[1], '云端参与');
  b.active = b.lessons[1].id;
  const view = classroomScope(a, b, base, [id]);
  const merged = reconcile(view.base, view.local, view.other!);
  assert.equal(merged.pending, 0);
  for (const candidate of [view.local, view.other!, merged.result!]) {
    const { device, cloud } = view.assemble(candidate);
    assert.deepEqual(device.lessons[0], a.lessons[0]);
    assert.deepEqual(cloud.lessons[0], b.lessons[0]);
    assert.deepEqual(device.events[0], a.events[0]);
    assert.deepEqual(cloud.events[0], b.events[0]);
    assert.deepEqual(device.journals[0], a.journals[0]);
    assert.deepEqual(cloud.journals[0], b.journals[0]);
    assert.equal(device.active, a.active);
    assert.equal(cloud.active, b.active);
    assert.deepEqual(device.lessons[1], cloud.lessons[1]);
    assert.equal(comparison(view.local, view.other, candidate)?.removed, candidate === merged.result ? 0 : 1);
  }
});

test('暂停后各自新增、恢复时首次合并；其余课程确实发生的删除仍会比较', () => {
  const original = sample(),
    a = structuredClone(original),
    b = structuredClone(original);
  change(a.lessons[0], '来自电脑');
  change(b.lessons[0], '来自手机');
  a.lessons.pop();
  const first = finish(a, b, original, [a.active]);
  assert.equal(first.cloud.lessons.length, 2);
  assert.equal(first.shared.lessons.length, 1);
  const resume = finish(first.device, first.cloud, first.shared, []);
  assert.deepEqual(
    resume.device.lessons[0].notes.map((n) => n.text),
    ['来自电脑', '来自手机'],
  );
  assert.deepEqual(resume.device, resume.cloud);
  assert.equal(resume.device.lessons.length, 2);
});

test('暂停时一端没有该课；以本机为准也不移除云端副本，重新加入时保留未删除一侧', () => {
  const b = sample(),
    a = structuredClone(b);
  const id = a.lessons.shift()!.id;
  a.active = a.lessons[0].id;
  a.journals.shift();
  a.events.shift();
  const v = classroomScope(a, b, b, [id]);
  const result = v.assemble(v.local);
  assert.deepEqual(result.device, a);
  assert.deepEqual(result.cloud, b);
  const back = finish(result.device, result.cloud, result.shared, []);
  assert.deepEqual(
    back.device.lessons.find((l) => l.id === id),
    b.lessons[0],
  );
  assert.equal(back.device.events.length, 2);
});

test('暂停课只在另一端更改：再同步不反复提交或交换排序，恢复时不能静默覆盖冲突', () => {
  const a = sample(),
    b = structuredClone(a);
  b.lessons = [b.lessons[1], b.lessons[0], b.lessons[2]];
  change(b.lessons[1], '出现在另一端');
  const held = [a.active];
  const first = finish(a, b, a, held);
  assert.deepEqual(first.device, a);
  assert.deepEqual(first.cloud, b);
  const replay = finish(first.device, first.cloud, first.shared, held);
  assert.deepEqual(replay, first);
  a.lessons[0].title = '资料1';
  b.lessons[1].title = '资料2';
  const p = reconcile(first.shared, a, b);
  assert.equal(p.pending, 1);
  assert.match(p.conflicts[0].title, /课堂信息/);
});

test('全部暂停时仍同步独立日程、日报与画像，不会把其他设备的未选课拉回', () => {
  const a = sample(),
    b = blank();
  a.prefs.name = '晨晨';
  const v = classroomScope(
    a,
    b,
    undefined,
    a.lessons.map((l) => l.id),
  );
  const { device, cloud } = v.assemble(v.local);
  assert.deepEqual(device, a);
  assert.equal(cloud.active, '');
  assert.equal(cloud.lessons.length, 0);
  assert.equal(cloud.events.length, 0);
  assert.equal(cloud.journals.length, 1);
  assert.equal(cloud.prefs.name, a.prefs.name);
});
