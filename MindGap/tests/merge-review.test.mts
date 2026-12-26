import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, newLesson, newAttachment, uid } from '../studio/src/core/model.ts';
import { changes, comparison } from '../studio/src/network/changes.ts';
import { reconcile, portable } from '../studio/src/network/reconcile.ts';
import { compareFiles } from '../studio/src/link/equal.ts';

function fixture() {
  const w = blank();
  const l = newLesson('数据库', '分组', [], 'iris', '2026-11-20');
  w.lessons = [l];
  w.active = l.id;
  for (const text of ['主键', '查询计划'])
    l.notes.push({ id: uid(), text, created: l.date, time: 0, type: 'note', star: false, updated: 0 });
  return portable(w);
}
test('两端先后添加笔记后，再次只读拉取不产生互换顺序的空版本', () => {
  const original = fixture();
  const l = structuredClone(original),
    r = structuredClone(original);
  l.lessons[0].notes.push({ ...l.lessons[0].notes[0], id: uid(), text: '本地添加' });
  r.lessons[0].notes.push({ ...r.lessons[0].notes[0], id: uid(), text: '云端添加' });
  const merged = reconcile(original, l, r).result!;
  const next = reconcile(r, r, merged);
  assert.equal(next.result, merged);
  assert.deepEqual(
    next.result!.lessons[0].notes.map((n) => n.text),
    ['主键', '查询计划', '本地添加', '云端添加'],
  );
  assert.equal(reconcile(r, merged, r).result, merged);
});
test('同样的总数也能看清新增、修改和移除；没有差异时列表为空', () => {
  const w = fixture(),
    x = structuredClone(w);
  const notes = x.lessons[0].notes;
  notes[0].text = '候选键';
  notes[1].id = uid();
  notes[1].text = '索引';
  const diff = comparison(w, x, x)!;
  assert.equal(diff.removed, 1);
  assert.deepEqual(
    diff.left.map((c) => c.action),
    ['更新', '移除', '新增'],
  );
  assert.ok(diff.left[1].title.includes('查询计划'));
  assert.ok(diff.left[2].title.includes('索引'));
  assert.deepEqual(changes(x, x), []);
  assert.deepEqual(diff.right, []);
});
test('双向同步只写入新附件；同标识不同字节、残件和中断都不写入', async () => {
  const w = fixture(),
    l = w.lessons[0],
    bytes = new Uint8Array(602411);
  bytes[600000] = 4;
  const file = new Blob([bytes]);
  const old = newAttachment(file, '原件', 'file');
  l.files = [old];
  const x = structuredClone(w);
  const extra = newAttachment(new Blob(['ok']), '新增', 'file');
  x.lessons[0].files.push(extra);
  const incoming = new Map([
    [old.id, file],
    [extra.id, new Blob(['ok'])],
  ]);
  const ctrl = new AbortController();
  const verify = () =>
    compareFiles(
      w,
      x,
      incoming,
      async () => file,
      () => {},
      ctrl.signal,
    );
  assert.deepEqual([...(await verify()).keys()], [extra.id]);
  bytes[600000] = 5;
  incoming.set(old.id, new Blob([bytes]));
  await assert.rejects(verify(), /内容不同/);
  incoming.delete(old.id);
  await assert.rejects(verify(), /不完整/);
  ctrl.abort();
  await assert.rejects(verify(), { name: 'AbortError' });
});
