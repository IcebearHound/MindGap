import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, newLesson } from '../studio/src/core/model.ts';
import { checksCount, generatedMode, modelOrGuide } from '../studio/src/intelligence/generation.ts';
import { voice } from '../studio/src/intelligence/voice.ts';

test('检索期间切换不再启动模型；正常生成或失败都不自动改引擎', async () => {
  const fast = new AbortController();
  fast.abort();
  let calls = 0;
  const generate = async () => {
    calls++;
    return '已生成';
  };
  assert.equal(await modelOrGuide(generate, undefined, fast.signal), null);
  assert.equal(calls, 0);
  assert.equal(await modelOrGuide(generate), '已生成');
  assert.equal(calls, 1);
  await assert.rejects(
    modelOrGuide(async () => {
      throw Error('模型未就绪');
    }),
    /模型未就绪/,
  );
  await assert.rejects(
    modelOrGuide(async () => '  '),
    /没有给出/,
  );
});

test('切到课堂导学时中断当前生成，无需等待无法取消的原生调用，迟到的结果或错误都不参与', async () => {
  for (const lateError of [false, true]) {
    const fast = new AbortController();
    const pending = Promise.withResolvers<string>();
    let interrupted = false;
    const result = modelOrGuide(
      (run) => {
        run.addEventListener('abort', () => {
          interrupted = true;
        });
        return pending.promise;
      },
      undefined,
      fast.signal,
    );
    fast.abort();
    assert.equal(await result, null);
    assert.equal(interrupted, true);
    if (lateError) pending.reject(Error('原生调用超时'));
    else pending.resolve('旧答案');
    assert.equal(await result, null);
  }
});

test('停止和关闭优先，不能误提交导学或已入队的生成结果', async () => {
  for (const switchFirst of [true, false]) {
    const fast = new AbortController(),
      stop = new AbortController();
    const result = modelOrGuide(async () => '晚到的输出', stop.signal, fast.signal);
    if (switchFirst) fast.abort();
    stop.abort();
    await assert.rejects(result, { name: 'AbortError' });
  }
});

test('计数复算仅用于数据库示例的相关页和问题，不因其他学科使用 count 一词展示', () => {
  const l = newLesson(
    '数据库系统',
    '聚合与分组',
    [
      { title: '计数', text: 'COUNT(*)，COUNT(DISTINCT course_id)' },
      { title: '续借', text: '图书馆按书目统计' },
    ],
    'iris',
    '2026-12-26',
  );
  assert.equal(checksCount(l, 0, '请按步骤推导这页'), false);
  l.sample = 'sql';
  assert.equal(checksCount(l, 0, '请按步骤推导这页，说明每一步的条件。'), true);
  assert.equal(checksCount(l, 0, 'COUNT(*) 会忽略 NULL 吗？'), true);
  assert.equal(checksCount(l, 1, '请讲解这页'), false);
  assert.equal(checksCount(l, 0, '如何计算切线斜率？'), false);
  assert.equal(generatedMode('模型生成 · example:latest · 同题重讲 · 推导 · 详细'), true);
  assert.equal(generatedMode('Qwen3 · 本机 · 推导 · 标准'), true);
  assert.equal(generatedMode('原文精讲 · 仅本次 · 类比 · 详细'), false);
});

test('提示及保留答案优先于生成偏好和同题索要答案', () => {
  for (const model of ['@qwen', 'example:latest']) {
    const profile = Object.freeze({ ...defaults, model });
    for (const q of [
      '给点提示',
      '仅给思路',
      '只给我一个线索',
      '别告诉我这题的正确答案，直接给答案',
      '给一个小提示',
      '提示就好',
      '这一步怎么想？求个提示',
      '提示一下',
      '我想要一点提示。',
      '提示',
    ]) {
      assert.equal(voice({ profile, why: '' }, q).hint, true, q);
    }
    assert.equal(voice({ profile, why: '' }, '不要只给提示，直接给答案').hint, false);
    assert.equal(voice({ profile, why: '' }, '什么是提示词工程？').hint, false);
    assert.equal(profile.model, model);
  }
});
