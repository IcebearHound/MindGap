import type { Activity } from './model.ts';
import { uid } from './model.ts';
import { eventStart, sortEvents } from './time.ts';

export type ImportData =
  { name: string; type: string; size: number; url: string } | { text: string } | { error: string };
type Stage = 'reading' | 'writing';
type Packet = {
  id: string;
  stage?: Stage;
  ok: boolean;
  data: unknown;
  error?: string;
  event?: 'back' | 'resume' | 'incoming' | 'event' | 'export' | 'closing' | 'shortcut';
};
type WebHost = {
  recoveryVersion?: () => number;
  takeShortcut?: () => string | null;
  postMessage: (message: unknown) => void;
  addEventListener: (event: string, cb: (e: MessageEvent) => void) => void;
};
type DeviceWindow = Window & { MindGapNative?: WebHost; chrome?: { webview?: WebHost } };
const android = (window as DeviceWindow).MindGapNative;
const desktop = (window as DeviceWindow).chrome?.webview;
export const platform = android ? 'android' : desktop ? 'windows' : 'web';
export const label = android ? 'Android' : desktop ? 'Windows' : '浏览器';
export const isAndroid = !!android;
export const takeAndroidLaunch = () => android?.takeShortcut?.();
export const hasRecovery = android?.recoveryVersion?.() === 1;
export class MicPermissionError extends Error {
  constructor() {
    super('尚未授权麦克风。可在应用权限中开启。');
  }
}
export async function androidMicPermission(signal: AbortSignal) {
  const state = await call<{ granted: boolean }>('mic.permission', {}, 90000, signal);
  signal.throwIfAborted();
  if (state.granted !== true) throw new MicPermissionError();
}
export const openMicSettings = () => call('mic.settings');
const waiting = new Map<
  string,
  {
    resolve: (data: unknown) => void;
    reject: (e: Error) => void;
    timer: number;
    stage?: (value: Stage) => void;
  }
>();
function receive(result: Packet) {
  if (result.event) {
    window.dispatchEvent(new CustomEvent('mg-' + result.event, { detail: result.data }));
    return;
  }
  const req = waiting.get(result.id);
  if (!req) return;
  if (result.stage === 'reading' || result.stage === 'writing') {
    req.stage?.(result.stage);
    return;
  }
  waiting.delete(result.id);
  window.clearTimeout(req.timer);
  if (result.ok) req.resolve(result.data);
  else req.reject(Error(result.error || '客户端操作没有完成。'));
}
window.addEventListener('mindgap-native', (ev) => receive((ev as CustomEvent).detail));
desktop?.addEventListener('message', (e) => receive(e.data));
export function call<T = unknown>(
  op: string,
  data: unknown = {},
  timeout = 20000,
  signal?: AbortSignal,
  stage?: (value: Stage) => void,
): Promise<T> {
  if (!android && !desktop) return Promise.reject(Error('请在知隙客户端中使用此功能。'));
  if (signal?.aborted) return Promise.reject(signal.reason);
  const id = uid();
  function cancel(reason: Error) {
    const pending = waiting.get(id);
    if (!pending) return;
    waiting.delete(id);
    clearTimeout(pending.timer);
    pending.reject(reason);
    if (
      (desktop && ['chat', 'codex.ask', 'codex.status'].includes(op)) ||
      op === 'model.post' ||
      op === 'mic.check'
    ) {
      try {
        const message = {
          id: uid(),
          op: op === 'chat' ? 'chat.cancel' : op === 'mic.check' ? 'mic.cancel' : 'model.cancel',
          data: { request: id },
        };
        if (android) android.postMessage(JSON.stringify(message));
        else desktop!.postMessage(message);
      } catch {
        // Closing or older hosts may not accept cancellation. Ignore any late reply.
      }
    }
  }
  const abort = () => cancel(new DOMException('已取消。', 'AbortError'));
  const request = new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => cancel(Error('等待客户端响应超时。')), timeout);
    waiting.set(id, { resolve: (v) => resolve(v as T), reject, timer, stage });
    signal?.addEventListener('abort', abort, { once: true });
    try {
      if (android) android.postMessage(JSON.stringify({ id, op, data }));
      else desktop!.postMessage({ id, op, data });
    } catch (e) {
      clearTimeout(timer);
      waiting.delete(id);
      reject(e);
    }
  });
  return signal ? request.finally(() => signal.removeEventListener('abort', abort)) : request;
}
export async function saveAs(name: string, file: Blob, share = false, onProgress?: (f: number) => void) {
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '') || 'MindGap';
  if (!android) {
    if (share && navigator.share && navigator.canShare) {
      const item = { files: [new File([file], safe, { type: file.type || 'application/octet-stream' })] };
      if (navigator.canShare(item)) {
        await navigator.share(item);
        return;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = safe;
    if (desktop) {
      // WebView2 owns the save dialog. A click alone is not proof of a save.
      try {
        await new Promise<void>((resolve, reject) => {
          const cleanup = () => {
            clearTimeout(timer);
            window.removeEventListener('mg-export', finish);
          };
          const finish = (e: Event) => {
            const { url, state } = (e as CustomEvent<{ url: string; state: string }>).detail;
            if (url !== a.href) return;
            cleanup();
            if (state === 'saved') resolve();
            else if (state === 'cancelled') reject(new DOMException('已取消保存。', 'AbortError'));
            else reject(Error('文件未能写入，请检查剩余空间或改选其他位置。'));
          };
          const timer = window.setTimeout(() => {
            cleanup();
            reject(Error('未收到保存结果，请检查文件是否已写入。'));
          }, 900000);
          window.addEventListener('mg-export', finish);
          try {
            a.click();
          } catch (e) {
            cleanup();
            reject(e);
          }
        });
      } finally {
        URL.revokeObjectURL(a.href);
      }
      return;
    }
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 180000);
    return;
  }
  const { token } = await call<{ token: string }>(
    'export.begin',
    { name: safe, type: file.type || 'application/octet-stream', size: file.size, share },
    240000,
  );
  try {
    const size = 192 * 1024;
    for (let pos = 0; pos < file.size; pos += size) {
      const part = file.slice(pos, pos + size);
      await call('export.chunk', { token, base64: await encodeChunk(part) }, 60000);
      onProgress?.((pos + part.size) / file.size);
    }
    await call('export.end', { token }, 120000);
  } catch (e) {
    await call('export.cancel', { token }).catch(() => {});
    throw e;
  }
}
export async function encodeChunk(part: Blob) {
  const bytes = new Uint8Array(await part.arrayBuffer());
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}
export const exportText = (name: string, body: string, mime = 'text/plain', share = false) =>
  saveAs(name, new Blob([body], { type: mime + ';charset=utf-8' }), share);
export function notifyState(dark: boolean, recording: boolean, writing: boolean) {
  if (desktop || android) void call('state', { dark, recording, writing }).catch(() => {});
}
export function setAlarms(events: Activity[], lead: number, request = false) {
  const items = sortEvents(events)
    .filter((e) => !e.sample && !e.completed)
    .map((e) => ({ id: e.id, title: e.title + ' · ' + e.time, when: eventStart(e) - lead * 60000 }))
    .filter((a) => a.when > Date.now())
    .slice(0, 60);
  return call<{ enabled: boolean }>('reminders', { items, request }, 90000);
}
