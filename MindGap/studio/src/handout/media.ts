import type { Task } from './worker.ts';

// The caller owns cancellation and the Blob. The worker only sees the
// selected file and intervals, never the workspace or another lesson.
export function encode(task: Task, signal: AbortSignal, progress: (f: number) => void) {
  return new Promise<Blob>((resolve, reject) => {
    signal.throwIfAborted();
    const worker =
      task.kind === 'audio'
        ? new Worker(new URL('./audio.worker.ts', import.meta.url), { type: 'module' })
        : new Worker(new URL('./picture.worker.ts', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => fail('处理时间过长，请减少内容后重试。'), 120000);
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      worker.terminate();
    }
    function cancel() {
      finish();
      reject(new DOMException('已取消生成。', 'AbortError'));
    }
    function fail(message: string) {
      finish();
      reject(Error(message));
    }
    signal.addEventListener('abort', cancel, { once: true });
    worker.onerror = worker.onmessageerror = () =>
      fail('无法处理媒体，请检查系统 WebView 或去掉媒体后重试。');
    worker.onmessage = ({ data }) => {
      if (data.message) fail(data.message);
      else if (data.result instanceof Blob) {
        finish();
        resolve(data.result);
      } else progress(data.fraction);
    };
    try {
      worker.postMessage(task);
    } catch {
      fail('附件无法读取，请重新选择。');
    }
  });
}
