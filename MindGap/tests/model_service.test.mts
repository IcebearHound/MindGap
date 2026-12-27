import test from 'node:test';
import assert from 'node:assert/strict';
import { askService, configure, type Service, type Post } from '../studio/src/study/service.ts';

const api: Service = { kind: 'API', url: 'http://127.0.0.1:11434/v1/', name: 'local:test', token: '' };
const mcp: Service = {
  kind: 'MCP',
  url: 'https://school.example/mcp',
  name: 'explain',
  token: 'example-only',
};
const prompt = { system: '只返回定稿', question: '测试问题' };
const signal = new AbortController().signal;
const ok = (data: unknown) => ({ status: 200, body: JSON.stringify(data) });
const result = (id: number, data: unknown) => ok({ jsonrpc: '2.0', id, result: data });
const hello = {
  ...result(1, { protocolVersion: '2025-11-25', capabilities: { tools: {} } }),
  session: 'test-session',
};
const ready = { status: 202, body: '' };
const tool = {
  name: 'explain',
  inputSchema: { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] },
};

test('Only explicit HTTPS or device loopback. No secrets in URLs or extra headers.', () => {
  assert.equal(configure(api).url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.deepEqual(configure(configure(api)), configure(api));
  assert.equal(
    configure({ ...api, url: 'http://127.0.0.1:8080' }).url,
    'http://127.0.0.1:8080/chat/completions',
  );
  assert.equal(
    configure({ ...api, url: 'https://api.deepseek.com', token: 'demo' }).url,
    'https://api.deepseek.com/chat/completions',
  );
  assert.equal(configure(mcp).url, mcp.url);
  for (const url of [
    'file:///api',
    'http://192.168.1.4:8000/v1',
    'http://127.0.0.1.example:4000/',
    'https://foo@private.example/',
    'http://127.0.0.1:4@remote.example/',
    'https://api.example/?key=abc',
    'https://api.example/#cred',
    'https://api.openai.com/v1',
  ])
    assert.throws(() => configure({ ...api, url }));
  assert.throws(() => configure({ ...api, token: 'a\nb' }));
  assert.throws(() => configure({ ...mcp, name: 'foo/bar' }));
});

test('Chat Completions sends only the selected model and messages; keeps the final text', async () => {
  const answer = await askService(
    api,
    prompt,
    async (req) => {
      assert.deepEqual(req.body, {
        model: 'local:test',
        stream: false,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.question },
        ],
      });
      return ok({
        choices: [
          {
            finish_reason: 'stop',
            message: { reasoning_content: 'hidden', content: '<think>draft</think>本题结论 [E1]' },
          },
        ],
      });
    },
    signal,
  );
  assert.equal(answer, '本题结论 [E1]');
  for (const res of [
    { status: 307, body: 'private' },
    { status: 403, body: 'private' },
    { status: 200, body: 'private' },
    ok({ choices: [{ finish_reason: 'length', message: { content: 'truncated' } }] }),
    ok({ choices: [{ finish_reason: 'stop', message: { content: '<think>draft' } }] }),
    ok({ choices: [{ finish_reason: 'stop', message: { content: 'example-only' } }] }),
  ])
    await assert.rejects(
      askService({ ...api, token: mcp.token }, prompt, async () => res, signal),
      (e) => e instanceof Error && !/private|example-only|draft/.test(e.message),
    );
});

test('MCP negotiates once, lists pages without classroom text, accepts finite SSE and calls only the selected tool', async () => {
  const methods: string[] = [];
  const post: Post = async (req) => {
    assert.equal(req.url, mcp.url);
    assert.equal(req.token, mcp.token);
    const { method, params, id } = req.body as { method: string; params: unknown; id: number };
    methods.push(method);
    if (method !== 'tools/call') assert.ok(!JSON.stringify(req.body).includes(prompt.question));
    if (method === 'initialize') return hello;
    assert.equal(req.session, hello.session);
    assert.equal(req.version, '2025-11-25');
    if (method === 'notifications/initialized') return ready;
    if (method === 'tools/list') {
      if (id === 2) return result(id, { tools: [{ ...tool, name: 'other' }], nextCursor: 'more' });
      assert.deepEqual(params, { cursor: 'more' });
      return result(id, { tools: [tool] });
    }
    assert.deepEqual(params, { name: 'explain', arguments: { prompt: '只返回定稿\n\n测试问题' } });
    const line = result(id, {
      content: [
        { type: 'text', text: '结论' },
        { type: 'text', text: '说明' },
      ],
    });
    return {
      ...line,
      sse: true,
      body:
        ': ping\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/message"}\r\n\r\nevent: message\r\ndata: ' +
        line.body +
        '\r\n\r\n',
    };
  };
  assert.equal(await askService(mcp, prompt, post, signal), '结论\n说明');
  assert.deepEqual(methods, [
    'initialize',
    'notifications/initialized',
    'tools/list',
    'tools/list',
    'tools/call',
  ]);
});

test('MCP does not send student text on unsupported schemas, invalid sessions or cancellation', async () => {
  for (const sequence of [
    [hello, ready, result(2, { tools: [] })],
    [
      hello,
      ready,
      result(2, { tools: [{ ...tool, inputSchema: { ...tool.inputSchema, required: ['other'] } }] }),
    ],
    [{ ...hello, session: 'bad\nvalue' }],
    [hello, ready, result(99, { tools: [tool] })],
  ]) {
    let calls = 0;
    await assert.rejects(askService(mcp, prompt, async () => sequence[calls++], signal));
    assert.equal(calls, sequence.length);
  }
  const ctl = new AbortController();
  let n = 0;
  await assert.rejects(
    askService(
      mcp,
      prompt,
      async () => {
        n++;
        ctl.abort();
        return hello;
      },
      ctl.signal,
    ),
    { name: 'AbortError' },
  );
  assert.equal(n, 1);
});
