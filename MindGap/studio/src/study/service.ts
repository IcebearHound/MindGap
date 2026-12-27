import { z } from 'zod';

export type Service = { kind: 'API' | 'MCP'; url: string; name: string; token: string };
export type Post = (
  request: Pick<Service, 'url' | 'token'> & {
    body: object;
    version?: string;
    session?: string;
  },
  signal: AbortSignal,
) => Promise<{ status: number; body: string; session?: string; sse?: boolean }>;

export function configure(input: Service): Service {
  const { kind } = input;
  const raw = input.url.trim(),
    name = input.name.trim(),
    token = input.token.trim();
  const badUrl = '请填写完整服务地址，不含账号、密码、查询参数或锚点。';
  if (raw.length > 512 || /[\s\\?#@]/u.test(raw) || !/^https?:\/\//i.test(raw)) throw Error(badUrl);
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    throw Error(badUrl);
  }
  if (target.protocol !== 'https:' && !/^http:\/\/127\.0\.0\.1(?::\d+)?(?:\/|$)/i.test(raw))
    throw Error('请使用 HTTPS。本机服务可用 http://127.0.0.1:端口/路径。');
  if (!/^[\x21-\x7e]{0,4096}$/.test(token)) throw Error('请只填密钥，不要加 Bearer 或空格。');
  if (kind === 'MCP') {
    if (!/^[\w.-]{1,128}$/.test(name)) throw Error('请填写 MCP 讲解工具名，例如 explain。');
  } else {
    if (!name || name.length > 160 || /[\s\p{C}]/u.test(name)) throw Error('请填写服务提供的模型 ID。');
    const path = target.pathname.replace(/\/+$/, '');
    target.pathname = path.endsWith('/chat/completions') ? path : path + '/chat/completions';
    if (['api.openai.com', 'api.deepseek.com'].includes(target.hostname) && !token)
      throw Error('该服务需要 API Key。');
  }
  if (target.href.length > 512 || target.port === '0') throw Error(badUrl);
  return { kind, url: target.href, name, token };
}

const invalid = '没有收到完整的模型答复，请检查接口格式或缩小问题后重试。';
const apiAnswer = z.object({
  choices: z
    .array(z.object({ finish_reason: z.literal('stop'), message: z.object({ content: z.string() }) }))
    .min(1),
});
const rpc = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.number(),
  result: z.unknown(),
  error: z.unknown().optional(),
});
const hello = z.object({
  protocolVersion: z.enum(['2025-11-25', '2025-06-18']),
  capabilities: z.object({ tools: z.object({}) }),
});
const toolList = z.object({
  tools: z.array(z.object({ name: z.string(), inputSchema: z.unknown() })),
  nextCursor: z.string().optional(),
});
const promptSchema = z.object({
  type: z.literal('object'),
  properties: z.object({ prompt: z.object({ type: z.literal('string') }) }),
  required: z.array(z.literal('prompt')).optional(),
});
const reply = z.object({
  isError: z.literal(false).optional(),
  content: z.array(z.object({ type: z.literal('text'), text: z.string() })).min(1),
});

function parse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw Error(invalid);
  }
}

function rpcResult(id: number, { body, sse }: Awaited<ReturnType<Post>>) {
  // Some Streamable HTTP servers send notifications or keep-alives before
  // closing the POST stream. Never dispatch instructions from the server.
  const frames = sse
    ? body
        .replace(/\r\n?/g, '\n')
        .split('\n\n')
        .map((block) =>
          block
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart())
            .join('\n'),
        )
    : [body];
  for (const frame of frames) {
    if (!frame.trim()) continue;
    const row = rpc.safeParse(parse(frame));
    if (!row.success || row.data.id !== id) continue;
    if (row.data.error !== undefined) throw Error('MCP 请求未完成，请检查协议版本和工具配置。');
    return row.data.result;
  }
  throw Error(invalid);
}

function check(status: number) {
  if (status >= 200 && status < 300) return;
  if (status === 401 || status === 403) throw Error('服务拒绝访问，请核对密钥和使用权限。');
  if (status === 429) throw Error('请求过于频繁或额度不足，请检查用量后再试。');
  if (status >= 300 && status < 400) throw Error('未跟随重定向，请直接填写最终服务地址。');
  throw Error('模型服务返回 HTTP ' + status + '，请核对地址、模型或工具名。');
}

export async function askService(
  input: Service,
  prompt: { system: string; question: string },
  post: Post,
  signal: AbortSignal,
) {
  const { kind, url, name, token } = configure(input);
  let version: string | undefined, session: string | undefined;
  const send = async (body: object) => {
    signal.throwIfAborted();
    const res = await post({ url, token, body, version, session }, signal);
    signal.throwIfAborted();
    check(res.status);
    return res;
  };
  const { system, question } = prompt;
  let text: string;
  if (kind === 'API') {
    const res = await send({
      model: name,
      stream: false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: question },
      ],
    });
    const parsed = apiAnswer.safeParse(parse(res.body));
    if (!parsed.success) throw Error(invalid);
    text = parsed.data.choices[0].message.content;
  } else {
    const start = await send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'mindgap-reader', version: '1.0.0' },
      },
    });
    const agreed = hello.safeParse(rpcResult(1, start));
    if (!agreed.success) throw Error('需要支持工具调用的 MCP 2025-11-25 或 2025-06-18 服务。');
    version = agreed.data.protocolVersion;
    session = start.session ?? undefined;
    if (session !== undefined && !/^[\x21-\x7e]{1,512}$/.test(session)) throw Error('MCP 会话标识无效。');
    const ready = await send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    if (ready.status !== 202) throw Error('MCP 服务未确认初始化。');
    let id = 1;
    const request = async (method: string, params: object) => {
      ++id;
      return rpcResult(id, await send({ jsonrpc: '2.0', id, method, params }));
    };
    // Validate the selected tool before sending any classroom text. A tool
    // name or instructions returned by the server can never select a tool.
    let cursor: string | undefined;
    for (let page = 0; ; page++) {
      const list = toolList.safeParse(await request('tools/list', cursor ? { cursor } : {}));
      if (!list.success) throw Error('无法读取 MCP 工具列表。');
      const tool = list.data.tools.find((t) => t.name === name);
      if (tool) {
        if (!promptSchema.safeParse(tool.inputSchema).success)
          throw Error('这个工具需要接受单个 prompt 文本参数。');
        break;
      }
      cursor = list.data.nextCursor;
      if (!cursor || cursor.length > 1024 || page >= 7) throw Error('没有找到指定的讲解工具，请检查名称。');
    }
    const result = reply.safeParse(
      await request('tools/call', { name, arguments: { prompt: system + '\n\n' + question } }),
    );
    if (!result.success) throw Error('MCP 工具未返回可用的文本讲解。');
    text = result.data.content.map((item) => item.text).join('\n');
  }
  // Only the final answer belongs in a lesson, never reasoning fields,
  // diagnostics or a credential echoed by a misconfigured gateway.
  text = text.replace(/^[\s\S]*<\/think>/i, '').trim();
  if (!text || text.length > 24000 || /<think>/i.test(text) || (token && text.includes(token)))
    throw Error(invalid);
  return text;
}
