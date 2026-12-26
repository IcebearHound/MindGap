import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blank, newLesson, newAttachment, uid } from '../studio/src/core/model.ts';
import { keyCard, keysOf, type Session } from '../studio/src/network/account.ts';
import { reconcile, portable, onDevice } from '../studio/src/network/reconcile.ts';
import { type Head, type Portal, applySync, readCloud } from '../studio/src/network/remote.ts';
import { type Bytes, encode, fresh, open, seal, utf8 } from '../studio/src/network/codec.ts';
import { ServiceError } from '../studio/src/network/api.ts';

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
  const card = keyCard('learner_3');
  const session: Session = { ...(await keysOf(card)), token: encode(fresh()), expires: Date.now() + 30000 };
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
  return { store, run, read, ctrl, card };
}
test('账号密钥可迁移；认证凭据与应用密钥分开，错误账号或附加数据无法解密', async () => {
  const card = keyCard('StUdy_id');
  const a = await keysOf(card),
    b = await keysOf(card);
  assert.equal(a.name, 'study_id');
  assert.equal(a.proof, b.proof);
  assert.equal(a.key.extractable, false);
  assert.equal(a.index.extractable, false);
  const packet = await seal(a.key, utf8('本节课'), 'dir:1');
  assert.deepEqual(await open(b.key, packet, 'dir:1'), utf8('本节课'));
  await assert.rejects(open(b.key, packet, 'dir:2'));
  await assert.rejects(open((await keysOf(card.replace('study_id', 'other_id'))).key, packet, 'dir:1'));
  await assert.rejects(keysOf(card.slice(0, -1)));
  assert.notEqual(a.proof, a.tag);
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
