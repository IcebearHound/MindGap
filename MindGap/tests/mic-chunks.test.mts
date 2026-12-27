import assert from 'node:assert/strict';
import { test } from 'node:test';
import { micChunks } from '../studio/src/core/micChunks.ts';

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
