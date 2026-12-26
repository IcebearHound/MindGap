const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.window = {};
require('../tutor.js');
const tutor = window.MGTutor;
const ctx = {
  course: '数据库系统',
  profile: { level: '入门', style: '类比', depth: '标准' },
  question: '重修也要算两门课吗？',
  page: { title: 'COUNT 与去重', text: '先看有几次选课。' },
  notes: [{ text: '先看有几次选课。' }],
  transcript: [{ start: 26.34, text: '课程号要先去重。' }],
  history: [
    { id: 'a', question: '为什么重修算两次？', answer: '每次选课都有记录。' },
    { id: 'b', parentId: 'a', question: '重复编号怎么处理？', answer: '按学号分组，再去重。' },
    { id: 'c', parentId: 'a', question: '什么是 NULL？', answer: '空值。' }
  ]
};
test('offline guides vary examples, depth, and prompts without network calls', async t => {
  const offline = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected request'); });
  const custom = profile => tutor.explain({ ...ctx, profile: { ...ctx.profile, ...profile } });
  const answer = await tutor.generate('explain', ctx);
  assert.match(answer, /票/);
  assert.match(answer, /COUNT\(DISTINCT course_id\)/);
  assert.match(custom({ level: '熟练' }), /商品种类数/);
  assert.match(custom({ style: '推导' }), /^先按学生/);
  assert.match(custom({ style: '启发', depth: '简短' }), /？$/);
  assert.match(custom({ style: '案例' }), /^同一个人/);
  assert.ok(custom({ depth: '详细' }).length > answer.length);
  assert.ok(custom({ depth: '简短' }).length < answer.length);
  assert.doesNotMatch(tutor.explain({ ...ctx, question: '重修，先不要答案，只给提示' }), /COUNT/);
  assert.match(tutor.explain({ ...ctx, question: 'LEFT JOIN 是什么？' }), /右侧各列补 NULL/);
  assert.match(tutor.explain({ ...ctx, question: 'NULL 怎么比较？' }), /IS NULL/);
  assert.match(tutor.explain({ ...ctx, question: 'HAVING 和 WHERE 的区别？' }), /按整组/);
  assert.match(tutor.explain({ ...ctx, question: '相对论的基础' }), /没有找到直接依据/);
  assert.match(tutor.explain({ page: { text: '栈的特点是后进先出。' }, question: '后进先出是什么' }), /课件：栈/);
  assert.doesNotMatch(tutor.explain({ page: { text: '栈的特点是后进先出。' }, question: '只给提示' }), /后进先出/);
  assert.equal(offline.mock.calls.length, 0);
});
test('supplement carries source time and omits existing notes', () => {
  assert.equal(tutor.supplement(ctx), '录音转写 00:26：课程号要先去重。');
  assert.match(tutor.supplement({ ...ctx, transcript: [] }), /已有笔记/);
  assert.match(tutor.supplement({}), /暂时无法补记/);
});
test('daily reports observed results, filters past and completed work, and suggests a new task', () => {
  const events = [
    { title: '旧课', date: '2026-12-10' },
    { title: '明日实验', date: '2026-12-27', time: '08:00' },
    { title: '交报告', date: '2026-12-26', done: true },
    { title: 'SQL 测验', date: '2026-12-26', time: '18:00' }
  ];
  const report = tutor.daily({ ...ctx, today: '2026-12-26', events, quiz: { correct: 1, total: 3, errors: ['未理解 LEFT JOIN'] } });
  assert.match(report, /答对 1\/3/);
  assert.match(report, /SQL 测验.*明日实验/);
  assert.match(report, /没有下单/);
  assert.doesNotMatch(report, /旧课|交报告/);
  assert.doesNotMatch(tutor.daily({}), /答对/);
});
test('only an explicitly named local Ollama model receives the necessary learning context', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({ url, opts });
    const body = url.endsWith('tags')
      ? { models: [{ name: 'local:8b' }, { name: 'remote:cloud' }, { name: 'alias', remote_host: 'elsewhere' }] }
      : { message: { content: '本地回答' } };
    return { ok: true, json: async () => body };
  });
  assert.deepEqual(await tutor.models(), ['local:8b']);
  await assert.rejects(tutor.generate('explain', ctx, 'alias'), /不使用云端/);
  await assert.rejects(tutor.generate('explain', ctx, 'bogus'), /不使用云端/);
  assert.ok(calls.every(c => !c.opts.body));
  assert.equal(await tutor.generate('explain', { ...ctx, events: [{ title: '其他日程' }] }, 'local:8b'), '本地回答');
  const { url, opts } = calls.at(-1);
  assert.equal(url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(opts.redirect, 'error');
  assert.equal(opts.credentials, 'omit');
  assert.match(opts.body, /入门.*类比.*标准/);
  assert.match(opts.body, /00:26/);
  assert.doesNotMatch(opts.body, /其他日程/);
});
test('AgentAtlas export keeps parent links for siblings and emits parseable JSONL', () => {
  const entries = tutor.atlas(ctx.history, ctx.course).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(entries[0].type, 'session_meta');
  const asks = entries.filter(e => e.payload.type === 'user_message');
  assert.equal(asks.length, 3);
  assert.match(asks[2].payload.message, /#3 ← #1/);
  assert.equal(entries.filter(e => e.payload.phase === 'final_answer').length, 3);
  assert.throws(() => tutor.atlas([], '数据库'), /没有可导出/);
});
