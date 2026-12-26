export class Problem extends Error {
  constructor(status, message, retry = 0) {
    super(message);
    this.status = status;
    this.retry = retry;
  }
}
export function requireThat(ok, status, message) {
  if (!ok) throw new Problem(status, message);
}

// The last four data bits must be followed by two zero bits, with no padding.
export const keyPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
export const key = (value) => typeof value === 'string' && keyPattern.test(value);
export const json = (body, headers) => Response.json(body, { headers });
export const ok = () => json({ ok: true });
export const missingSession = '登录已失效，请重新登录。';
export const tooLarge = '请求内容过大，请分块后再上传。';

// Content-Length is only an early rejection. A streaming upload cannot evade
// the per-endpoint cap or force a full 100 MB Workers body allocation.
export async function read(request, max) {
  const n = Number(request.headers.get('content-length'));
  requireThat(n <= max, 413, tooLarge);
  const reader = request.body?.getReader();
  requireThat(reader, 400, '请求内容不能为空。');
  const result = new Uint8Array(n > 0 ? n : max);
  let offset = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (offset + value.length > result.length) {
      await reader.cancel().catch(() => {});
      throw new Problem(413, tooLarge);
    }
    result.set(value, offset);
    offset += value.length;
  }
  requireThat(offset > 0, 400, '请求内容不能为空。');
  return result.subarray(0, offset);
}

export async function object(request, max = 2048) {
  requireThat(
    /^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || ''),
    415,
    '请使用 JSON 格式。',
  );
  const data = await read(request, max);
  try {
    const item = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    if (item && typeof item === 'object' && !Array.isArray(item)) return item;
  } catch {}
  throw new Problem(400, '无法解析 JSON 对象。');
}

const production = [
  'https://icebearhound.github.io',
  'https://studio.mindgap.invalid',
  'https://appassets.androidplatform.net',
];
const local = ['http://localhost:4177', 'http://127.0.0.1:4177', 'http://127.0.0.1:4176'];

export async function respond(request, env, run) {
  const h = new Headers({
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  const origin = request.headers.get('origin');
  let response;
  try {
    if (origin !== null) {
      const allow =
        env.CORS_ORIGINS?.split(',')
          .map((s) => s.trim())
          .filter(Boolean) ?? production;
      requireThat(
        allow.includes(origin) || (env.DEV_CORS === 'true' && local.includes(origin)),
        403,
        '当前来源不允许访问此服务。',
      );
      h.set('Access-Control-Allow-Origin', origin);
      h.set('Access-Control-Expose-Headers', 'ETag, Retry-After');
    }
    if (request.method === 'OPTIONS') {
      h.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      h.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, If-Match');
      h.set('Access-Control-Max-Age', '86400');
      response = new Response(null, { status: 204 });
    } else response = await run();
  } catch (err) {
    // Worker, D1 and JSON diagnostics can contain supplied values. Never echo
    // internal exceptions or log the request, URL, headers or raw payload.
    const error =
      err instanceof Problem ? err : new Problem(503, '云端暂不可用，已保留本机数据，请稍后重试。');
    if (error.retry) h.set('Retry-After', String(error.retry));
    response = Response.json({ error: error.message }, { status: error.status });
  }
  for (const [k, v] of h) response.headers.set(k, v);
  return response;
}
