import { create } from 'zustand';
import { isDemoAudio, type Lesson } from '../core/model.ts';
import { platform } from '../core/native.ts';
import { sizeOf } from '../core/time.ts';
import type { Progress } from '../ui/common.tsx';

export type Prompt = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};
export type PackageInfo = {
  total: number;
  saved: number;
  optional: number;
  readingMissing: number;
  sampleMissing: number;
  complete: boolean;
  downloading: boolean;
};
type Status = {
  prompt?: Prompt;
  installed: boolean;
  sampleOpen?: boolean;
  info?: PackageInfo;
  busy: boolean;
  offline: boolean;
  waiting: boolean;
  checking: boolean;
  problem: string;
};
export const useStatus = create<Status>(() => ({
  installed: false,
  busy: false,
  offline: false,
  waiting: false,
  checking: false,
  problem: '',
}));
export const update = useStatus.setState;
export let registration: ServiceWorkerRegistration | undefined;
export function setRegistration(reg: ServiceWorkerRegistration) {
  registration = reg;
}
const release = () => document.querySelector<HTMLMetaElement>('meta[name="mindgap-release"]')?.content;
export const base = () => new URL('./', document.baseURI);
export function packaged() {
  return (
    platform === 'web' &&
    import.meta.env.PROD &&
    location.hostname !== 'appassets.androidplatform.net' &&
    base().pathname === '/MindGap/' &&
    base().origin === location.origin &&
    !!release()
  );
}
export const workerUrl = () => new URL('mindgap-sw.js', base()).href;
// A camera capture alone is not consent to download the OCR runtime and
// models. Native installations already contain them; a web install need not.
export function modelsOnDevice() {
  return platform !== 'web' || (!!useStatus.getState().info?.complete && !!controller());
}
export function controller() {
  const active = registration?.active ?? navigator.serviceWorker?.controller;
  return active?.scriptURL === workerUrl() && active.state === 'activated' ? active : undefined;
}
export type Download = 'reading' | 'sample' | 'fill';
export function request(
  op: 'start' | 'status' | Download | 'clear',
  progress?: Progress,
  signal?: AbortSignal,
) {
  return new Promise<PackageInfo>((resolve, reject) => {
    const worker = controller();
    if (!worker) throw Error('离线服务还没就绪，请稍后再试。');
    const channel = new MessageChannel();
    const port = channel.port1;
    let timer: number;
    function cancel() {
      port.postMessage('cancel');
    }
    function finish() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      window.removeEventListener('pagehide', cancel);
      port.close();
    }
    function reset() {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        cancel();
        finish();
        reject(Error('离线服务未响应，请联网后重试。'));
      }, 60000);
    }
    port.onmessage = ({ data }) => {
      if (data?.type === 'progress') {
        reset();
        progress?.(
          Math.min(0.999, data.loaded / data.total),
          sizeOf(data.loaded) + ' / ' + sizeOf(data.total),
        );
        return;
      }
      finish();
      if (data?.type === 'done') resolve(data.info);
      else reject(Error(data?.message || '离线操作没有完成。'));
    };
    // Only send relative hashed bundle names from this release's directory.
    // Never send URLs for API calls, incoming photos or user activity.
    const root = base().href;
    const loaded =
      op === 'start'
        ? performance
            .getEntriesByType('resource')
            .filter((e) => e.name.startsWith(root))
            .map((e) => e.name.slice(root.length))
            .filter((name) => /^assets\/[\w.-]+-[\w-]{8}\.(?:woff2?|js)$/.test(name))
        : [];
    try {
      reset();
      worker.postMessage({ kind: 'mindgap-web', version: release(), op, loaded }, [channel.port2]);
      if (signal) {
        signal.addEventListener('abort', cancel, { once: true });
        window.addEventListener('pagehide', cancel, { once: true });
        if (signal.aborted) cancel();
      }
    } catch (error) {
      finish();
      reject(error);
    }
  });
}
export async function refresh() {
  if (!controller()) return;
  try {
    update({ info: await request('status'), problem: '' });
  } catch (e) {
    update({ problem: e instanceof Error ? e.message : '无法检查离线资源。' });
  }
}

// The public recording is optional even on a fully usable text-only
// install. Check the worker's verified inventory before an offline read,
// including when a second tab has just cached or removed the recording.
export function textExample(s: Status = useStatus.getState()) {
  return s.offline && !s.sampleOpen && s.info?.sampleMissing !== 0;
}
export function useTextExample() {
  return useStatus(textExample);
}
// Only the public sample is optional. A student's local audio must remain
// available with no network, including a replacement track in the demo.
export function canListen(l?: Lesson, s?: Status) {
  return !!l?.audio && (!isDemoAudio(l) || !textExample(s));
}
export function useLessonAudio(l?: Lesson) {
  return useStatus((s) => canListen(l, s));
}

export async function missingExample() {
  if (!packaged() || navigator.onLine !== false) return false;
  await refresh();
  const { info } = useStatus.getState();
  return info?.sampleMissing !== 0;
}
