import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blank,
  newLesson,
  newAttachment,
  parsePackage,
  uid,
  type Lesson,
  type Note,
  type Activity,
  type Workspace,
} from '../studio/src/core/model.ts';
import { mergeWorkspace, locked, pack, snapshot, unpack } from '../studio/src/core/handoff.ts';
import { durableBlob } from '../studio/src/core/durable.ts';
import { dayOf, onDay, shift } from '../studio/src/core/time.ts';
import { anchorAt, timeline, notesAt, pageAt, pageOf } from '../studio/src/core/timeline.ts';
import { assess, challenge, fromSource, personalized } from '../studio/src/core/practice.ts';
import { arrange } from '../studio/src/core/graph.ts';
import { dailyFacts, digest } from '../studio/src/core/digest.ts';
const day = '2026-12-25';
const noop = () => {};
function sample() {
  const w = blank();
  const l = newLesson(
    '算法',
    '栈与队列',
    [
      { title: '队列', text: '队列遵循先进先出原则。' },
      { title: '栈', text: '栈遵循后进先出原则。' },
    ],
    'iris',
    day,
  );
  const asset = new Blob([new Uint8Array([0, 1, 4, 255, 31, 0, 2])], { type: 'audio/mp4' });
  const audio = newAttachment(asset, '课堂录音.m4a', 'audio');
  l.files = [audio];
  l.audio = audio.id;
  l.anchors = { 0: 0, 1: 19.36 };
  l.cues = [{ start: 29.2, end: 32.2, text: '栈遵循后进先出原则。' }];
  l.page = 1;
  l.pos = 23.75;
  const n: Note = {
    id: uid(),
    pinnedPage: 1,
    time: 23.75,
    text: '栈顶是否可读？',
    created: day,
    updated: 1234,
    type: 'question',
    star: false,
  };
  l.notes = [n];
  const c = fromSource(1, n.time, '描述出队规则', '先进先出', n);
  c.created = c.due = day;
  l.cards.push(c);
  const h = {
    id: uid(),
    page: 1,
    parentId: null,
    question: n.text,
    answer: '空栈不可读。',
    time: 23.75,
    day,
    createdAt: day,
    mode: '语义导学',
    refs: [
      { lesson: l.id, kind: '笔记' as const, label: '依据', note: n.id, quote: n.text, time: 23.75, page: 1 },
    ],
    note: n.id,
  };
  l.history = [h, { ...h, id: uid(), parentId: h.id }];
  w.events.push({
    id: uid(),
    lesson: l.id,
    card: c.id,
    page: 1,
    date: day,
    time: '23:33',
    endDate: shift(day, 1),
    end: '00:00',
    title: '复测',
    kind: '复习',
    course: l.course,
    location: '',
    detail: '',
  });
  w.lessons = [l];
  w.active = l.id;
  w.prefs.model = '@qwen';
  w.prefs.alert = true;
  const files = new Map([[audio.id, asset]]);
  return { w, l, n, c, files };
}
for (const password of ['', '试验口令-1234']) {
  test('真实学习包往返，保护状态 ' + !!password, async () => {
    const { w, l, files } = sample();
    const body = await pack(
      snapshot(w, l.id),
      async (key) => files.get(key)!,
      password,
      noop,
      undefined,
      'lesson',
    );
    const file = new File([body], '操作课堂.mgpack');
    assert.equal(await locked(file), !!password);
    if (password) await assert.rejects(unpack(file, '不是这个口令', noop), /口令/);
    const packet = await unpack(file, password, noop);
    assert.equal(packet.scope, 'lesson');
    assert.deepEqual(packet.incoming.lessons[0], JSON.parse(JSON.stringify(l)));
    assert.equal(packet.incoming.prefs.model, '');
    assert.equal(packet.incoming.prefs.alert, false);
    assert.deepEqual(await packet.files.get(l.audio!)!.bytes(), await files.get(l.audio!)!.bytes());
    assert.throws(() => mergeWorkspace(w, packet, 'restore'), /完整备份/);
    const clone = mergeWorkspace(w, packet, 'copy');
    const copy = clone.workspace.lessons[1];
    assert.notEqual(copy.id, l.id);
    assert.equal(copy.history[1].parentId, copy.history[0].id);
    assert.equal(copy.history[0].refs[0].lesson, copy.id);
    assert.equal(copy.history[0].refs[0].note, copy.notes[0].id);
    assert.equal(copy.cards[0].note, copy.notes[0].id);
    assert.equal(clone.workspace.events[1].card, copy.cards[0].id);
    assert.equal(copy.files[0].id, copy.audio);
    parsePackage(clone.workspace);
  });
}
test('完整恢复保留可迁移偏好，禁止带入设备模型和权限', async () => {
  const { w, files } = sample();
  w.prefs.depth = '详细';
  w.prefs.goal = '期末技能考核';
  const file = new File([await pack(snapshot(w), async (k) => files.get(k)!, '', noop)], '全量.mgpack');
  const packet = await unpack(file, '', noop);
  const old = sample();
  const out = mergeWorkspace(old.w, packet, 'restore');
  assert.deepEqual(out.remove, [old.l.audio]);
  assert.equal(out.workspace.prefs.depth, '详细');
  assert.equal(out.workspace.prefs.goal, w.prefs.goal);
  assert.equal(out.workspace.prefs.model, '');
  assert.equal(out.workspace.prefs.alert, false);
});
test('重复导入去重，冲突不吞本机修改', () => {
  const { w, l, n, files } = sample();
  const remote = structuredClone(w);
  const second = { ...n, id: uid(), text: '补充' };
  Object.assign(remote.lessons[0], {
    notes: [{ ...n, text: '另一版' }, second],
    updated: l.updated + 1,
    pos: 53.1,
  });
  const once = mergeWorkspace(w, { incoming: remote, files }, 'append');
  const twice = mergeWorkspace(once.workspace, { incoming: remote, files }, 'append');
  assert.equal(once.workspace.lessons[0].pos, 53.1);
  assert.deepEqual(twice.workspace, once.workspace);
  assert.deepEqual(twice.workspace.lessons[0].notes, [n, second]);
  remote.lessons[0].slides[1].text = '不同内容';
  assert.throws(() => mergeWorkspace(w, { incoming: remote, files }, 'append'), /副本/);
  assert.equal(w.lessons[0].notes.length, 1);
});
test('拒绝异常锚点和错位的来源、残包、过期录音', async () => {
  const { w, l } = sample();
  assert.throws(() => anchorAt(l, 0, 24));
  assert.throws(() => parsePackage({ ...w, lessons: [{ ...l, anchors: { 0: 29, 1: 22 } }] }), /冲突/);
  assert.throws(() => parsePackage({ ...w, lessons: [{ ...l, files: [] }] }), /缺失/);
  assert.throws(() => parsePackage({ ...w, lessons: [{ ...l, page: 2 }] }), /不在/);
  assert.throws(() => parsePackage({ ...w, lessons: [{ ...l, history: [l.history[1]] }] }), /上文/);
  await assert.rejects(
    pack(w, async () => new Blob([]), '', noop),
    /大小不符/,
  );
  await assert.rejects(locked(new File(['not an archive'], 'bad.mgpack')), /无法读取/);
});
test('持久化 picker File 改用独立副本，含大文件流式路径', async () => {
  for (const bytes of [73, 4 * 1024 * 1024 + 160]) {
    const arr = new Uint8Array(bytes);
    arr.set([1, 2, 3]);
    arr[bytes - 1] = 98;
    const file = new File([arr], 'test.mp4', { type: 'video/mp4' });
    const result = await durableBlob(file);
    assert.ok(!(result instanceof File));
    assert.equal(result.size, arr.length);
    assert.equal(result.type, file.type);
    assert.deepEqual(await result.bytes(), arr);
  }
});
test('手动校对只迁移未锁页的笔记，结束日期 00:00 不重复出现', () => {
  const { w, l, n } = sample();
  l.notes.push({ ...n, id: uid(), pinnedPage: undefined });
  assert.equal(pageAt(l, 19.36), 1);
  l.anchors = anchorAt(l, 1, 34);
  assert.equal(pageAt(l, 23.75), 0);
  assert.equal(pageOf(l, n), 1);
  assert.equal(notesAt(l, 0).length, 1);
  assert.equal(onDay(w.events, day).length, 1);
  assert.equal(onDay(w.events, shift(day, 1)).length, 0);
});
test('提示、自评和独立迁移分开统计，讲解随行为证据调整', () => {
  const { w, l, c } = sample();
  const self = challenge(l, c);
  const task = { ...self, options: ['a', 'b'], key: 1 };
  const output = (correct: boolean, hint: boolean, objective = true) =>
    assess(c, objective ? task : self, '回答', correct, hint, day);
  l.attempts.push(output(false, false).attempt, output(true, true).attempt);
  assert.equal(personalized(w.prefs, l, 1).profile.depth, '详细');
  assert.equal(personalized({ ...w.prefs, adaptive: false }, l, 1).profile.depth, w.prefs.depth);
  l.attempts.push(output(true, false, false).attempt);
  assert.equal(dailyFacts(w, day).independent.length, 0);
  l.attempts.push(output(true, false).attempt, output(true, false).attempt);
  assert.equal(dailyFacts(w, day).independent.length, 2);
  assert.equal(personalized(w.prefs, l, 1).profile.depth, '简短');
  assert.equal(personalized(w.prefs, l, 0).profile.depth, w.prefs.depth);
  assert.equal(output(true, false).due, '2026-12-26');
  assert.equal(output(false, false).due, day);
  assert.equal(digest(w, day).items.length, 8);
});
test('回看旧讲解时用反馈时间，而不是提问时间或合并顺序调整画像', () => {
  const { w, l, c } = sample();
  const questionTime = Date.parse(l.history[0].createdAt);
  for (const delay of [2000, 3000]) {
    const { attempt } = assess(
      c,
      { ...challenge(l, c), options: ['甲', '乙'], key: 1 },
      '乙',
      true,
      false,
      day,
    );
    l.attempts.push({ ...attempt, answerAt: questionTime + delay });
  }
  l.history[0].help = '没看懂';
  l.history[1].help = '有帮助';
  l.history[1].feedbackAt = questionTime + 1000;
  const depth = () => personalized(w.prefs, l, 1).profile.depth;
  assert.equal(depth(), '简短');
  l.history[0].feedbackAt = questionTime + 4000;
  assert.equal(depth(), '详细');
  const restored = parsePackage(JSON.parse(JSON.stringify(w)));
  assert.equal(personalized(restored.prefs, restored.lessons[0], 1).profile.depth, '详细');
  assert.equal(personalized(w.prefs, l, 0).profile.depth, w.prefs.depth);
  l.history[1].feedbackAt = questionTime + 5000;
  assert.equal(depth(), '简短');
  l.history[1].help = undefined;
  assert.equal(depth(), '详细');
  l.attempts[1].answerAt = questionTime + 6000;
  assert.equal(depth(), '简短');
});
test('分支展开：兄弟节点不重叠，深树无需递归', () => {
  const { l } = sample();
  const root = l.history[0];
  const tree = arrange([...l.history, { ...l.history[1], id: 'second' }]);
  assert.equal(tree.trees, 1);
  assert.ok(tree.list[1].y !== tree.list[2].y);
  const deep = Array.from({ length: 12000 }, (_, i) => ({
    ...root,
    id: 'n' + i,
    parentId: i ? 'n' + (i - 1) : null,
  }));
  assert.equal(arrange(deep).list.at(-1)?.level, 11999);
});
