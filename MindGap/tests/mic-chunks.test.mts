import assert from 'node:assert/strict';
import { test } from 'node:test';
import { micChunks, recoverableAudio, splitRecording } from '../studio/src/core/micChunks.ts';

test('恢复只用连续片段，空段和多个缺口之后的原始数据仍按编号保留', async () => {
  const rows = new Map([
    [6, new Blob(['z'])],
    [0, new Blob(['a'])],
    [1, new Blob()],
    [2, new Blob(['c'])],
  ]);
  const parts = splitRecording(rows);
  assert.equal(parts.gap, true);
  assert.equal(parts.count, 1);
  assert.equal(await parts.file!.text(), 'a');
  assert.deepEqual([...parts.rest.keys()], [2, 6]);
  assert.equal(await parts.rest.get(6)!.text(), 'z');
  assert.equal(rows.size, 4);
  rows.delete(0);
  const headless = splitRecording(rows);
  assert.equal(headless.file, undefined);
  assert.deepEqual([...headless.rest.keys()], [2, 6]);
});
test('没有后续片段时也要提示已知丢失的尾段，补齐后恢复完整录音', async () => {
  const rows = new Map([[0, new Blob(['a'])]]);
  const memory = { pending: new Map<number, Blob>(), count: 2 };
  assert.ok(splitRecording(rows, memory).gap);
  memory.pending.set(1, new Blob(['b']));
  const all = splitRecording(rows, memory, 'audio/webm;codecs=opus');
  assert.ok(!all.gap);
  assert.equal(all.file?.type, 'audio/webm;codecs=opus');
  assert.equal(await all.file?.text(), 'ab');
});

test('临时副本保留内存中尚未写入的中段，可反复另存，不改变重试队列', async () => {
  const rows = new Map<number, Blob>();
  let full = true;
  const queue = micChunks(
    async (i, blob) => {
      if (full && i === 1) throw Error('quota');
      rows.set(i, blob);
    },
    () => {},
  );
  for (const chunk of ['start', 'middle', 'end']) queue.append(new Blob([chunk]));
  for (let i = 0; i < 2; i++) {
    const copy = recoverableAudio(rows, await queue.snapshot());
    assert.equal(copy.file.type, 'audio/webm');
    assert.equal(await copy.file.text(), 'startmiddleend');
    assert.ok(!copy.gap && queue.blocked);
    assert.deepEqual([...rows.keys()], [0, 2]);
  }
  full = false;
  await queue.retry();
  assert.equal(queue.blocked, false);
  assert.equal(await recoverableAudio(rows).file.text(), 'startmiddleend');
});

test('另存录音不跨缺口拼接，丢失首段或空录音时拒绝生成伪文件', async () => {
  const blob = new Blob(['header']);
  const head = new Map([[0, blob]]);
  const gap = recoverableAudio(new Map([...head, [2, new Blob(['tail'])]]));
  assert.ok(gap.gap);
  assert.equal(await gap.file.text(), 'header');
  assert.ok(recoverableAudio(head, { pending: new Map(), count: 2 }).gap);
  assert.throws(() => recoverableAudio(new Map([[1, blob]])), /首段/);
  assert.throws(() => recoverableAudio(new Map()), /没有找到/);
});

test('停止时补写原来的键，保留已经排队的尾段，不重复写成功片段', async () => {
  const calls: number[] = [],
    pieces: Blob[] = [];
  const queue = micChunks(
    async (i, data) => {
      calls.push(i);
      if (calls.length === 2) throw Error('busy');
      pieces[i] = data;
    },
    (lost) => assert.equal(lost, false),
  );
  for (const s of ['a', '', 'b', 'c']) queue.append(new Blob([s]));
  await queue.retry();
  await queue.retry();
  assert.deepEqual(calls, [0, 1, 2, 1]);
  assert.equal(await new Blob(pieces).text(), 'abc');
  assert.equal(queue.blocked, false);
});

test('反复失败不吞掉原件，恢复只重试还没写好的片段', async () => {
  const calls: number[] = [],
    pieces: Blob[] = [];
  const queue = micChunks(
    async (i, data) => {
      calls.push(i);
      if (calls.length < 3 || calls.length === 4) throw Error('quota');
      pieces[i] = data;
    },
    () => {},
  );
  queue.append(new Blob(['first']));
  queue.append(new Blob(['second']));
  const failed = queue.retry();
  queue.append(new Blob(['tail']));
  await assert.rejects(failed, /quota/);
  assert.equal(queue.blocked, true);
  assert.equal(queue.lost, false);
  await queue.retry();
  assert.deepEqual(calls, [0, 1, 0, 1, 2, 1]);
  assert.equal(await new Blob(pieces).text(), 'firstsecondtail');
  assert.equal(queue.blocked, false);
});

test('再多的待写片段或过大的单个片段都不能让内存无限增长，达到上限不能宣称恢复完整', async () => {
  const piece = new Blob([new Uint8Array(1024)]);
  const huge = new Blob(Array(8193).fill(piece));
  for (const [input, retried] of [
    [Array<Blob>(9).fill(piece), 8],
    [[huge], 0],
  ] as const) {
    let n = 0,
      warned = false;
    const queue = micChunks(
      async () => {
        if (++n <= input.length) throw Error('quota');
      },
      (lost) => {
        warned ||= lost;
      },
    );
    for (const blob of input) queue.append(blob);
    await queue.retry();
    assert.equal(n, input.length + retried);
    assert.equal(warned, true);
    assert.equal(queue.lost, true);
    assert.equal(queue.blocked, true);
  }
});
