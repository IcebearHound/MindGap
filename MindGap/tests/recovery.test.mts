import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, newLesson, newAttachment, uid, storedWorkspace } from '../studio/src/core/model.ts';
import { needsChoice, parseIndex, receipt, entries } from '../studio/src/recovery/index.ts';
import type { Active, Copy } from '../studio/src/recovery/state.ts';

function sample() {
  const w = blank();
  const lesson = newLesson('历史', '资料核对', [{ title: '时间', text: '以原件为准' }], 'iris', '2026-01-10');
  w.lessons.push(lesson);
  const a = newAttachment(new Blob(['doc']), '史料.md', 'deck');
  const b = newAttachment(new Blob(['abc']), '补充.txt', 'file');
  lesson.files.push(a, b);
  lesson.deck = a.id;
  w.active = lesson.id;
  const workspace = storedWorkspace(w);
  const row = { revision: 18, workspace, receipt: receipt(workspace, undefined, new Set()) };
  const size = new Blob([JSON.stringify(row)]).size;
  const copy: Copy = {
    id: row.receipt.id,
    revision: row.revision,
    lessons: 1,
    at: Date.now(),
    count: 2,
    bytes: size + 6,
    index: size,
  };
  return { row, copy, a, b };
}
test('只在首次安装生成示例，曾使用、升级、关闭副本或发现不完整副本时需核对', () => {
  const { row, copy } = sample();
  const fresh = { known: false, disabled: false };
  assert.equal(needsChoice(undefined, fresh), false);
  for (const state of [{ known: true }, { copy }, { disabled: true }, { damaged: true }])
    assert.equal(needsChoice(undefined, { ...fresh, ...state }), true);
  assert.equal(needsChoice(row, { ...fresh, copy }), false);
  assert.equal(needsChoice(row, { ...fresh, copy: { ...copy, revision: 17 } }), false);
  assert.equal(needsChoice(row, { ...fresh, copy: { ...copy, revision: 19 } }), true);
  assert.equal(needsChoice(row, { ...fresh, copy: { ...copy, id: uid() } }), true);
});
test('改笔记不重写附件，原编号同大小的替换仍写新内容，已删的文件从副本移除', () => {
  const { row, a, b } = sample();
  const step = receipt(row.workspace, row.receipt, new Set());
  assert.notEqual(step.id, row.receipt.id);
  assert.deepEqual(step.slots, row.receipt.slots);
  const changed = receipt(row.workspace, step, new Set([a.id]));
  assert.notEqual(changed.slots[0][1], step.slots[0][1]);
  assert.equal(changed.slots[1][1], step.slots[1][1]);
  row.workspace.lessons[0].files.pop();
  assert.deepEqual(receipt(row.workspace, changed, new Set([b.id])).slots, changed.slots.slice(0, 1));
});
test('恢复前核对记录、附件标识、课堂数量与总长度，拒绝截断和交叉引用', () => {
  const { row, copy } = sample();
  const decode = (value: Active) => parseIndex(JSON.stringify(value), copy);
  assert.equal(decode(row).workspace.lessons[0].title, '资料核对');
  assert.equal(decode(row).refs.length, 2);
  for (const delta of [
    { revision: 1 },
    { id: uid() },
    { lessons: 2 },
    { count: 3 },
    { bytes: copy.bytes - 1 },
  ])
    assert.throws(() => parseIndex(JSON.stringify(row), { ...copy, ...delta }));
  assert.throws(() => entries({ ...row, receipt: undefined }));
  for (const invalid of ['../file', row.receipt.id, row.receipt.slots[1][1]]) {
    const wrong = structuredClone(row);
    wrong.receipt.slots[0][1] = invalid;
    assert.throws(() => decode(wrong));
  }
  row.workspace.lessons[0].deck = uid();
  assert.throws(() => decode(row));
});
test('待保存录音只承接同一部手机的有效课堂，不把录音片段当成已经保存的附件', () => {
  const { row, copy } = sample();
  const pending = (row.workspace.pending = {
    id: uid(),
    lesson: row.workspace.active,
    platform: 'android',
    started: 1,
    title: '本节',
    mime: 'audio/mp4',
    format: 'm4a',
    initial: 0,
    times: {},
    elapsed: 10,
  });
  const read = () => parseIndex(JSON.stringify(row), copy);
  assert.deepEqual(read().workspace.pending, pending);
  pending.lesson = uid();
  assert.throws(read);
});
