import type { Answer, Locate, Matches } from './query.ts';

// Each dialogue gets its own worker. Reuse a single index only while it is
// open. Closing, cancelling or changing the recording always terminates it.
export function finder() {
  let thread: Worker | undefined;
  let ready = false;
  let abort: (() => void) | undefined;
  function dispose() {
    abort?.();
    thread?.terminate();
    thread = undefined;
    ready = false;
  }
  function locate(lesson: Blob | undefined, sample: Blob | string, progress: (n: number) => void) {
    if (abort) dispose();
    const worker = (thread ??= new Worker(new URL('../handout/audio.worker.ts', import.meta.url), {
      type: 'module',
    }));
    return new Promise<Matches>((resolve, reject) => {
      const timer = window.setTimeout(() => fail('分析用时过长，请换较短的录音再试。'), 180000);
      function finish() {
        clearTimeout(timer);
        abort = undefined;
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
      }
      function fail(reason: string) {
        finish();
        dispose();
        reject(Error(reason));
      }
      abort = () => {
        finish();
        reject(new DOMException('已停止定位。', 'AbortError'));
      };
      worker.onmessage = ({ data }: MessageEvent<Answer>) => {
        if ('message' in data) return fail(data.message);
        if ('matches' in data) {
          finish();
          ready = data.matches.indexed;
          resolve(data.matches);
        } else progress(data.percent);
      };
      worker.onerror = worker.onmessageerror = () =>
        fail('当前设备无法分析录音，请检查系统 WebView 或改用桌面端。');
      const task: Locate = { kind: 'locate', lesson: ready ? undefined : lesson, sample };
      try {
        worker.postMessage(task);
      } catch {
        fail('无法读取文件，请重新选择。');
      }
    });
  }
  return { locate, dispose };
}
