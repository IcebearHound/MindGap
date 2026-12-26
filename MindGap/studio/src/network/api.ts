import { bridgeFor, serviceOrigin } from './site.ts';
import type { Bytes } from './codec.ts';
const env = import.meta.env?.VITE_MINDGAP_API;
export const endpoint: string = env || serviceOrigin;
const bridge = bridgeFor(endpoint);
export const bridgeURL = bridge ? bridge + '/v1/link' : '';
export class ServiceError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
export type RequestOptions = {
  method?: 'GET' | 'POST' | 'DELETE' | 'PUT';
  token?: string;
  body?: object | Bytes;
  signal?: AbortSignal;
  binary?: boolean;
  timeout?: number;
};
export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  if (!endpoint) throw Error('此版本尚未连接云端。仍可使用离线配对和学习包。');
  const { method = 'GET', token, body, signal, binary = false } = opts;
  signal?.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, opts.timeout ?? 30000);
  const bytes = body instanceof Uint8Array;
  try {
    const headers = new Headers();
    if (token) headers.set('Authorization', 'Bearer ' + token);
    if (body) headers.set('Content-Type', bytes ? 'application/octet-stream' : 'application/json');
    const r = await fetch(endpoint + '/v1' + path, {
      method,
      headers,
      body: body ? (bytes ? (body as Bytes) : JSON.stringify(body)) : undefined,
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    if (!r.ok) {
      const message = (await r.json().catch(() => ({})))?.error;
      const known: Record<number, string> = {
        401: '登录已失效，请重新登录。',
        409: '云端已变化，请重新同步。',
        413: '本次上传超出容量。',
        429: '操作过于频繁，请稍后再试。',
        507: '云端空间已满，请减小附件或使用直传。',
      };
      throw new ServiceError(
        typeof message === 'string' && message.length <= 150
          ? message
          : known[r.status] || '云端暂时不可用，请稍后再试。',
        r.status,
      );
    }
    if (binary) return new Uint8Array(await r.arrayBuffer()) as T;
    return (await r.json()) as T;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(
      controller.signal.aborted
        ? '连接云端超时。请检查网络，稍后再试。'
        : '无法连接云端。本机资料仍在，请检查网络后重试。',
      0,
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
