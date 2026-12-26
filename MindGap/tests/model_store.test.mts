import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyModel, saveModel } from '../studio/src/intelligence/modelStore.ts';

const block = 4 * 1024 * 1024;

function recorder() {
  const operations: (string | number[])[] = [];
  const writer = {
    async write(data: ArrayBuffer) {
      operations.push([data.byteLength, new Uint8Array(data)[0]]);
    },
    async close() {
      operations.push('close');
    },
    async abort() {
      operations.push('abort');
    },
  };
  return { operations, writer };
}

test('OPFS 模型副本按顺序写入，每片至多 4 MiB，尾片完成后才提交', async () => {
  const { operations, writer } = recorder();
  const file = new Blob([
    new Uint8Array(block).fill(12),
    new Uint8Array(block).fill(89),
    new Uint8Array([31, 42]),
  ]);
  const progress: number[] = [];
  await copyModel(file, writer, (rate) => progress.push(rate));
  assert.deepEqual(operations, [[block, 12], [block, 89], [2, 31], 'close']);
  assert.deepEqual(progress, [block / file.size, (block * 2) / file.size, 1]);
});

test('中途读取失败或存储耗尽时放弃暂存，不提交残缺文件', async () => {
  const { writer, operations } = recorder();
  const short = new Blob([new Uint8Array(block + 50)]);
  const read = short.slice.bind(short);
  short.slice = (a, b) => read(a, a === block ? block + 2 : b);
  await assert.rejects(
    copyModel(short, writer, () => {}),
    /不完整/,
  );
  assert.deepEqual(operations, [[block, 0], 'abort']);
  const full = recorder();
  full.writer.write = async () => {
    throw new DOMException('full', 'QuotaExceededError');
  };
  await assert.rejects(
    copyModel(new Blob(['ok']), full.writer, () => {}),
    { name: 'QuotaExceededError' },
  );
  assert.deepEqual(full.operations, ['abort']);
});

test('模型长度或头部不匹配时不会触碰现有安装', async () => {
  const file = new File(['GGUF'], 'incorrect.gguf');
  await assert.rejects(
    saveModel(file, () => {}),
    /请选择与本版配套/,
  );
  const fake = new File(['non-model file'], 'incorrect.gguf');
  Object.defineProperty(fake, 'size', { value: 396705472 });
  await assert.rejects(
    saveModel(fake, () => {}),
    /请选择与本版配套/,
  );
});
