import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { newLesson } from '../studio/src/core/model.ts';
import { locate } from '../studio/src/grounding/retrieve.ts';
import { searchSession, semantic, stopIndex } from '../studio/src/intelligence/retrieval.ts';

// Control delivery, not ranking or queue management. No actual model in unit tests.
function fixture(t: TestContext, fail = false) {
  const workers: FakeWorker[] = [];
  class FakeWorker {
    sent: string[] = [];
    closed = false;
    onmessage!: (event: { data: object }) => void;
    constructor() {
      workers.push(this);
    }
    postMessage({ id, query, texts }: { id: number; query: string; texts: string[] }) {
      this.sent.push(query);
      this.reply = (score) => this.onmessage({ data: { id, scores: texts.map(() => score) } });
      if (fail) queueMicrotask(() => this.onmessage({ data: { id, error: '模型不可用' } }));
    }
    reply!: (score: number) => void;
    terminate() {
      this.closed = true;
    }
  }
  Object.assign(globalThis, { Worker: FakeWorker, document: { baseURI: 'http://localhost/' } });
  t.after(() => {
    stopIndex();
    Reflect.deleteProperty(globalThis, 'Worker');
    Reflect.deleteProperty(globalThis, 'document');
  });
  return { workers, recover: () => (fail = false) };
}

test('分段检索失败一次后，同题的另一问和原句核对都不重试；新问题可重新加载', async (t) => {
  const { workers, recover } = fixture(t, true);
  const lesson = newLesson(
    '材料',
    '课程',
    [
      { title: '甲', text: '平均速度是位移与时间的比值。' },
      { title: '乙', text: '平均速率是路程与时间的比值。' },
    ],
    'iris',
    '2026-12-26',
  );
  const question = '平均速度是什么？平均速率是什么？';
  const current = searchSession();
  const result = await locate(lesson, 0, question, question, true, undefined, current);
  assert.match(result.warning ?? '', /暂不可用.*关键词/);
  assert.deepEqual(
    result.choices.map((r) => r.page),
    [0, 1],
  );
  recover();
  assert.deepEqual(await current.score('原句', ['平均速率']), []);
  assert.equal(workers.length, 1);
  const next = searchSession();
  const scores = next.score('再问', ['平均速率']);
  workers[1].reply(0.72);
  assert.deepEqual(await scores, [0.72]);
  assert.equal(next.warning, undefined);
});

test('跳过正在运行和排队中的语义任务：别的查询复用同一 Worker，不接收旧结果', async (t) => {
  const { workers } = fixture(t);
  const skip = new AbortController();
  const current = searchSession(undefined, skip.signal);
  const first = current.score('运行中', ['甲']);
  const cancel = new AbortController();
  const queued = searchSession(undefined, cancel.signal).score('排队中', ['乙']);
  const independent = semantic('其他页面', ['丙']);
  const [engine] = workers;
  skip.abort();
  cancel.abort();
  assert.deepEqual(await first, []);
  assert.deepEqual(await queued, []);
  assert.match(current.warning ?? '', /本次.*关键词/);
  assert.deepEqual(await current.score('同题第二问', ['丁']), []);
  assert.deepEqual(engine.sent, ['运行中']);
  engine.reply(0.82);
  assert.deepEqual(engine.sent, ['运行中', '其他页面']);
  engine.reply(0.54);
  assert.deepEqual(await independent, [0.54]);
  assert.equal(workers.length, 1);
  assert.equal(engine.closed, false);
});

test('停止优先于切换，迟到的结果不恢复已取消的请求', async (t) => {
  const { workers } = fixture(t);
  const stop = new AbortController();
  const skip = new AbortController();
  const current = searchSession(stop.signal, skip.signal);
  const result = current.score('已停止', ['甲']);
  skip.abort();
  stop.abort();
  await assert.rejects(result, { name: 'AbortError' });
  workers[0].reply(0.9);
  await assert.rejects(current.score('下一步', ['甲']), { name: 'AbortError' });
  assert.deepEqual(workers[0].sent, ['已停止']);
});
