import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blank, newLesson, newAttachment, uid } from '../studio/src/core/model.ts';
import { frame } from '../studio/src/photo/geometry.ts';
import { accountName, checkPassword, workspaceKeys, type Session } from '../studio/src/network/account.ts';
import { reconcile, portable, onDevice } from '../studio/src/network/reconcile.ts';
import { type Head, type Portal, applySync, readCloud } from '../studio/src/network/remote.ts';
import { type Bytes, encode, fresh, open, seal, utf8 } from '../studio/src/network/codec.ts';
import { ServiceError } from '../studio/src/network/api.ts';
import { classroomScope } from '../studio/src/network/scope.ts';
import { readSelection, selectionKey, writeSelection } from '../studio/src/network/scopePrefs.ts';

const date = '2026-01-08';
function make() {
  const w = blank();
  const l = newLesson('计网', '多路复用', [{ title: '通道', text: '只保存在本地与密文中。' }], 'iris', date);
  w.lessons = [l];
  w.active = l.id;
  w.events.push({
    id: uid(),
    title: '期末测验',
    time: '09:00',
    end: '09:30',
    course: l.course,
    date,
    kind: '考试',
    location: 'A1',
    detail: '',
  });
  l.notes.push({
    id: uid(),
    type: 'note',
    time: 0,
    updated: 1,
    created: date,
    star: false,
    text: '复习多路复用',
  });
  return w;
}
async function setup() {
  const name = 'learner_3';
  const session: Session = {
    name,
    ...(await workspaceKeys(name, fresh())),
    token: encode(fresh()),
    expires: Date.now() + 30000,
  };
  const store = new Map<string, Bytes>();
  let head: Head = { revision: 0, blocks: [], size: 0, limit: 128 * 1024 * 1024 };
  const api: Portal = {
    head: async () => head,
    async get(id) {
      if (!store.has(id)) throw Error('不存在');
      return store.get(id)!;
    },
    async put(id, box) {
      assert.ok(box.length > 0 && box.length <= 524288);
      if (store.has(id)) throw new ServiceError('暂存冲突', 409);
      store.set(id, box);
    },
    async commit(revision, blocks) {
      if (revision !== head.revision) throw new ServiceError('版本已变更', 409);
      assert.equal(new Set(blocks).size, blocks.length);
      head = {
        ...head,
        revision: revision + 1,
        blocks,
        size: blocks.reduce((a, k) => a + store.get(k)!.length, 0),
      };
      return head;
    },
  };
  const ctrl = new AbortController();
  const run = {
    session,
    api,
    signal: ctrl.signal,
    device: '测试设备',
    progress: () => {},
    beforeCommit: async () => {},
  };
  const read = () => readCloud(session, api, ctrl.signal);
  return { store, run, read, ctrl };
}
test('账号名不分大小写；密码按字符计长，支持中文、空格和表情', () => {
  assert.equal(accountName('  StUdy_id '), 'study_id');
  assert.throws(() => accountName('张三@学校'));
  assert.throws(() => checkPassword('abc'));
  assert.throws(() => checkPassword('🌲🍂'.repeat(7)));
  assert.throws(() => checkPassword(' '.repeat(15)));
  assert.throws(() => checkPassword('a'.repeat(129)));
  checkPassword('夏天傍晚 去图书馆借一本新书📖🌳');
  checkPassword('🌲🍂'.repeat(64));
});
test('工作区密钥不可导出；账号和附加数据必须一致才能解密', async () => {
  const raw = fresh();
  const a = await workspaceKeys('study_id', raw),
    b = await workspaceKeys('study_id', raw);
  assert.equal(a.key.extractable, false);
  assert.equal(a.index.extractable, false);
  const packet = await seal(a.key, utf8('本节课'), 'dir:1');
  assert.deepEqual(await open(b.key, packet, 'dir:1'), utf8('本节课'));
  await assert.rejects(open(b.key, packet, 'dir:2'));
  await assert.rejects(open((await workspaceKeys('other_id', raw)).key, packet, 'dir:1'));
  assert.notEqual(a.tag, (await workspaceKeys('study_id', fresh())).tag);
});
test('两台设备分别新增、修改、删除；只有同一项发生不可合并编辑才要求核对', () => {
  const original = make(),
    a = structuredClone(original),
    b = structuredClone(original);
  a.lessons[0].notes.push({ ...a.lessons[0].notes[0], id: uid(), text: '本机新增' });
  b.lessons[0].notes[0].text = '手机修改';
  b.events = [];
  a.prefs.name = '冰';
  const plan = reconcile(original, a, b);
  assert.equal(plan.pending, 0);
  assert.ok(plan.result);
  assert.deepEqual(
    plan.result.lessons[0].notes.map((n) => n.text),
    ['手机修改', '本机新增'],
  );
  assert.equal(plan.result.events.length, 0);
  assert.equal(plan.result.prefs.name, '冰');
  a.lessons[0].notes[0].text = '电脑修改';
  a.events[0].title = '期末考试';
  const manual = reconcile(original, a, b);
  assert.equal(manual.pending, 2);
  const resolved = reconcile(original, a, b, new Map(manual.conflicts.map((c) => [c.id, 'cloud'])));
  assert.equal(resolved.pending, 0);
  assert.equal(resolved.result!.lessons[0].notes[0].text, '手机修改');
  assert.equal(resolved.result!.events.length, 0);
  a.prefs.model = 'Local';
  a.prefs.alert = true;
  a.prefs.theme = 'dark';
  assert.equal(portable(a).prefs.model, '');
  assert.equal(onDevice(portable(a), a).prefs.theme, 'dark');
  assert.equal(onDevice(portable(a), a).prefs.alert, true);
});
test('照片合并展示取景、页码和秒数；删图与改图冲突时，原件服从笔记选择', async () => {
  const { run, read } = await setup();
  const f = new Blob(['合成课堂照片'], { type: 'image/jpeg' });
  const item = newAttachment(f, '课上.jpg', 'photo');
  const raw = make(),
    l = raw.lessons[0];
  l.slides.push({ title: '另一页', text: '另一组条件' });
  l.files.push(item);
  l.notes = [{ ...l.notes[0], type: 'photo', file: item.id, text: '课堂照片', time: 3.25, pinnedPage: 0 }];
  const base = portable(raw);
  // Compare the entire serialized record: optional fields set to undefined
  // during a merge have no representation in the cloud document.
  const wire = (value: unknown) => JSON.parse(JSON.stringify(value));
  const framed = structuredClone(base);
  framed.lessons[0].notes[0].board = frame(0.1);
  framed.lessons[0].notes[0].ocr = '分时复用';
  const timed = structuredClone(base);
  timed.lessons[0].notes[0].time = 17.125;
  timed.lessons[0].notes[0].pinnedPage = 1;
  const both = reconcile(base, framed, timed);
  assert.equal(both.pending, 1);
  assert.match(both.conflicts[0].device, /校正板面 · 固定 P1 · 00:03\.25.*分时复用/);
  assert.match(both.conflicts[0].cloud, /整张照片 · 固定 P2 · 00:17\.125/);
  const deleted = structuredClone(base);
  deleted.lessons[0].notes = [];
  deleted.lessons[0].files = [];
  for (const [left, right, preserve] of [
    [deleted, framed, 'cloud'],
    [framed, deleted, 'device'],
  ] as const) {
    const plan = reconcile(base, left, right);
    assert.equal(plan.problem, '');
    assert.equal(plan.pending, 1);
    const id = plan.conflicts[0].id;
    const keep = reconcile(base, left, right, new Map([[id, preserve]]));
    assert.equal(keep.pending, 0);
    assert.deepEqual(wire(keep.result), wire(framed));
    const gone = reconcile(base, left, right, new Map([[id, preserve === 'cloud' ? 'device' : 'cloud']]));
    assert.deepEqual(wire(gone.result), wire(deleted));
  }
  await applySync({
    ...run,
    expected: framed,
    desired: framed,
    getLocal: async () => f,
    remote: await read(),
  });
  const current = await read();
  assert.deepEqual(wire(current.doc!.workspace), wire(framed));
  const decision = new Map([[both.conflicts[0].id, 'cloud' as const]]);
  const desired = reconcile(base, deleted, current.doc!.workspace, decision).result!;
  const restored = await applySync({
    ...run,
    expected: deleted,
    desired,
    remote: current,
    getLocal: async () => {
      throw Error('本机已删除');
    },
  });
  assert.equal(restored.downloaded, 1);
  assert.equal(await restored.files.get(item.id)?.text(), await f.text());
  assert.deepEqual(restored.workspace.lessons[0].notes[0].board, frame(0.1));
});

test('同一照片的两个视图各删一个后只释放该照片，独立附件不受影响', () => {
  const original = make(),
    l = original.lessons[0];
  const file = newAttachment(new Blob(['x']), '原件.jpg', 'photo');
  const extra = newAttachment(new Blob(['y']), '补充.txt', 'file');
  l.files = [file, extra];
  const photo = { ...l.notes[0], type: 'photo' as const, file: file.id };
  l.notes = [photo, { ...photo, id: uid(), board: frame(0.15) }];
  const a = structuredClone(original),
    b = structuredClone(original);
  a.lessons[0].notes.shift();
  b.lessons[0].notes.pop();
  const merged = reconcile(original, a, b);
  assert.equal(merged.pending, 0);
  assert.deepEqual(merged.result?.lessons[0].notes, []);
  assert.deepEqual(merged.result?.lessons[0].files, [extra]);
});

test('跨多个加密目录和附件块；首次上传、断点续传、只改笔记、另一端接收均还原真实字节', async () => {
  const { store, run, read, ctrl } = await setup();
  const w = make(),
    l = w.lessons[0];
  l.slides[0].text = '长课件'.repeat(120000);
  const file = new Blob([fresh(1024), new Uint8Array(1500000), fresh(1024)], { type: 'audio/webm' });
  const f = newAttachment(file, '合成教案.webm', 'audio');
  l.files = [f];
  l.audio = f.id;
  const getLocal = async () => file;
  const first = { ...run, expected: w, desired: w, getLocal, remote: await read() };
  await assert.rejects(
    applySync({
      ...first,
      beforeCommit: async () => {
        throw Error('本地已变更');
      },
    }),
    /已变更/,
  );
  assert.equal((await read()).head.revision, 0);
  const sent = await applySync(first);
  assert.equal(sent.uploaded, 3);
  assert.equal(sent.head.blocks.length, 6);
  for (const value of store.values()) assert.ok(!Buffer.from(value).includes('合成教案'));
  const v1 = await read();
  assert.deepEqual(v1.doc!.workspace, portable(w));
  const old = structuredClone(w);
  l.notes[0].text = '课后新改动';
  const v2 = await applySync({ ...first, remote: v1 });
  assert.equal(v2.uploaded, 0);
  assert.equal(v2.head.revision, 2);
  await assert.rejects(applySync({ ...first, remote: v1 }), /版本/);
  const down = await read();
  const out = await applySync({
    ...run,
    expected: blank(),
    remote: down,
    desired: down.doc!.workspace,
    getLocal: async () => {
      throw Error('从未保存');
    },
  });
  assert.equal(out.downloaded, 1);
  assert.equal(out.head.revision, 2);
  assert.deepEqual(await out.files.get(f.id)!.arrayBuffer(), await file.arrayBuffer());
  assert.equal(out.workspace.lessons[0].notes[0].text, '课后新改动');
  await assert.rejects(
    applySync({
      ...run,
      expected: old,
      remote: down,
      desired: w,
      getLocal: async () => new Blob([new Uint8Array(file.size)]),
    }),
    /内容不同/,
  );
  store.get(down.head.blocks[0])![52] ^= 1;
  await assert.rejects(read(), /校验/);
  ctrl.abort();
  await assert.rejects(read(), { name: 'AbortError' });
});
test('目录兼容旧课，带作答的课堂必须由能保留引用的版本读取，不重复发布', async () => {
  const { run, read, store } = await setup();
  const w = make(),
    l = w.lessons[0];
  const send = async () =>
    applySync({
      ...run,
      expected: w,
      desired: w,
      getLocal: async () => {
        throw Error('无附件');
      },
      remote: await read(),
    });
  for (const [version, revision] of [
    [2, 1],
    [3, 2],
    [3, 2],
  ]) {
    if (version === 3 && l.notes.length === 1)
      l.notes.push({
        ...l.notes[0],
        id: uid(),
        type: 'recall',
        text: '我的作答内容',
        response: { turn: 'old', question: '什么是多路复用？' },
        refs: [{ lesson: l.id, page: 0, time: 0, kind: '课件', label: '通道', quote: l.slides[0].text }],
      });
    const out = await send();
    assert.equal(out.head.revision, revision);
    const [id] = out.head.blocks;
    const raw = await open(run.session.key, store.get(id)!, 'cn.mindgap.sync/1/doc/' + revision + '/0/' + id);
    assert.equal(JSON.parse(new TextDecoder().decode(raw.subarray(4))).workspace.version, version);
    assert.deepEqual((await read()).doc!.workspace, portable(w));
  }
});

test('云端目录顺序、附件清单和导入前提均做验证', async () => {
  const { run, read } = await setup();
  const local = make();
  const part = new Blob(['教学资料']);
  local.lessons[0].files.push(newAttachment(part, '课堂.txt', 'file'));
  const first = await applySync({
    ...run,
    expected: local,
    remote: await read(),
    desired: local,
    getLocal: async () => part,
  });
  first.head.blocks.pop();
  await assert.rejects(read(), /目录与附件/);
});

test('暂停两端不同的附件，不打开本机原件、不拉取云端原件，也不改变旧块', async () => {
  const { run, read } = await setup();
  const seed = make();
  const file = new Blob([new Uint8Array(750000), '云端原件']);
  const original = newAttachment(file, '听课录音.webm', 'audio');
  const classes = seed.lessons;
  classes[0].files.push(original);
  classes[0].audio = original.id;
  classes.push(newLesson('实验', '课堂一', [{ title: '做实验', text: '' }], 'iris', date));
  await applySync({
    ...run,
    expected: seed,
    desired: seed,
    getLocal: async () => file,
    remote: await read(),
  });
  const remote = await read();
  const participant = structuredClone(seed);
  // Keep the same ID but give the local side a different file.
  participant.lessons[0].files[0].size += 1;
  participant.lessons[0].files[0].name = '本机另一份.webm';
  participant.lessons[0].notes[0].text = '本机课堂私有内容';
  participant.lessons[1].title = '需要发出的课名';
  const scope = classroomScope(participant, remote.doc!.workspace, seed, [seed.active]);
  const draft = scope.assemble(scope.local);
  assert.equal(draft.cloud.lessons[0].files[0].size, file.size);
  assert.equal(draft.device.lessons[0].files[0].size, file.size + 1);
  let reads = 0,
    fetches = 0;
  const job = {
    ...run,
    expected: participant,
    desired: draft.cloud,
    remote,
    paused: scope.held,
    getLocal: async () => {
      reads++;
      throw Error('不允许读取');
    },
    api: {
      ...run.api,
      get: async () => {
        fetches++;
        throw Error('不允许下载');
      },
    },
  };
  const result = await applySync(job);
  assert.deepEqual(result.remove, []);
  assert.equal(result.uploaded, 0);
  assert.equal(result.downloaded, 0);
  assert.equal(reads, 0);
  assert.equal(fetches, 0);
  const final = await read();
  assert.equal(final.head.revision, 2);
  assert.deepEqual(final.doc!.parts, remote.doc!.parts);
  assert.deepEqual(final.doc!.workspace.lessons[0], seed.lessons[0]);
  assert.equal(final.doc!.workspace.lessons[1].title, '需要发出的课名');
  const check = await applySync({
    ...run,
    expected: blank(),
    desired: final.doc!.workspace,
    remote: final,
    getLocal: async () => {
      throw Error('空设备');
    },
  });
  assert.deepEqual(await check.files.get(original.id)!.arrayBuffer(), await file.arrayBuffer());
  await assert.rejects(applySync({ ...job, remote: final, desired: participant }), /不一致/);
  assert.deepEqual((await read()).head, final.head);
});

test('暂停的本机课附件不会落入删除集，参与的旧附件仍按确认删除；云端暂停课不占手机下载', async () => {
  const { run, read } = await setup();
  const a = make(),
    b = make();
  const raw = new Blob(['原件']);
  const personal = newAttachment(raw, '本课.txt', 'file');
  const other = newAttachment(raw, '另一课.txt', 'file');
  const deleted = newAttachment(raw, '要移除.txt', 'file');
  a.lessons[0].files = [personal];
  b.lessons[0].files = [other];
  const shared = newLesson('实验', '共同课堂', [{ title: '活动', text: '' }], 'iris', date);
  a.lessons.push({ ...shared, files: [deleted] });
  b.lessons.push(shared);
  await applySync({ ...run, expected: b, desired: b, getLocal: async () => raw, remote: await read() });
  const v = classroomScope(a, b, undefined, [a.active, b.active]);
  const plan = v.assemble(v.other!);
  const got = await applySync({
    ...run,
    expected: a,
    remote: await read(),
    paused: v.held,
    desired: plan.cloud,
    getLocal: async () => {
      throw Error('不应读取');
    },
  });
  assert.deepEqual(got.remove, [deleted.id]);
  assert.equal(got.downloaded, 0);
  assert.equal(got.head.revision, 1);
  assert.equal(plan.device.lessons[0].files[0].id, personal.id);
});

test('同步范围按账号与站点保存在本机；无记录默认全选，读不到原范围时必须停止', async () => {
  const {
    run: { session },
  } = await setup();
  const other = (await setup()).run.session;
  const site = 'https://demo.invalid';
  assert.deepEqual((await readSelection(site, session)).paused, []);
  const { selection, record } = await writeSelection(site, session, ['l3', 'l2', 'l3']);
  assert.deepEqual(selection.paused, ['l2', 'l3']);
  assert.deepEqual(await readSelection(site, session, record), selection);
  assert.notEqual(selectionKey(site, session), selectionKey(site, other));
  await assert.rejects(readSelection(site, other, record), /已停止/);
  await assert.rejects(readSelection(site + 'other', session, record), /已停止/);
  await assert.rejects(readSelection(site, session, { ...record, stamp: '' }), /已停止/);
  await assert.rejects(writeSelection(site, session, ['bad id']), /已停止/);
  const { record: enabled } = await writeSelection(site, session, []);
  assert.notEqual(record.stamp, enabled.stamp);
  assert.deepEqual((await readSelection(site, session, enabled)).paused, []);
});
