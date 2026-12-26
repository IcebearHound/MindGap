import type { Lesson } from '../core/model.ts';
import { isDemoAudio } from '../core/model.ts';
import { readFile } from '../core/vault.ts';
import { sampleAudio } from '../core/engines.ts';
import { limit, tooLarge, type Plan } from './plan.ts';
import type { Task } from './worker.ts';
import { publish, type Media } from './publish.ts';

type Progress = (fraction: number, message: string) => void;
function check(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('已取消生成。', 'AbortError');
}
function encode(task: Task, signal: AbortSignal, progress: (f: number) => void) {
  return new Promise<Blob>((resolve, reject) => {
    check(signal);
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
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

async function dataUrl(b: Blob, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    check(signal);
    const reader = new FileReader();
    function cancel() {
      reader.abort();
    }
    signal.addEventListener('abort', cancel, { once: true });
    reader.onloadend = () => {
      signal.removeEventListener('abort', cancel);
      if (signal.aborted) reject(new DOMException('已取消生成。', 'AbortError'));
      else if (typeof reader.result === 'string') resolve(reader.result);
      else reject(Error('媒体写入失败，请使用较小的文件重试。'));
    };
    reader.readAsDataURL(b);
  });
}

async function recording(l: Lesson, signal: AbortSignal) {
  if (!l.audio) throw Error('这节课没有录音。');
  if (!isDemoAudio(l)) return readFile(l.audio);
  // The built-in demonstration is packaged with the application.
  const response = await fetch(sampleAudio, { signal });
  if (!response.ok) throw Error('未能读取示例录音。');
  return response.blob();
}

export async function prepare(l: Lesson, plan: Plan, signal: AbortSignal, progress: Progress) {
  const media: Media = { photos: new Map() };
  const jobs = plan.images.size + (plan.clips.length ? 1 : 0) + 1;
  let done = 0,
    bytes = 0;
  async function add(task: Task, label: string) {
    progress(done / jobs, label);
    const encoded = await encode(task, signal, (f) => progress((done + f) / jobs, label));
    check(signal);
    bytes += 4 * Math.ceil(encoded.size / 3);
    if (bytes > limit.result) throw Error(tooLarge);
    const url = await dataUrl(encoded, signal);
    done++;
    return url;
  }
  let action = '';
  try {
    check(signal);
    for (const [key, ink] of plan.images) {
      check(signal);
      action = '第 ' + (done + 1) + ' 张图片';
      const file = await readFile(key);
      const url = await add(
        { kind: 'image', file, ink },
        '重绘图片 ' + (done + 1) + ' / ' + plan.images.size,
      );
      media.photos.set(key, url);
    }
    if (plan.clips.length) {
      check(signal);
      action = '原声片段';
      const file = await recording(l, signal);
      media.audio = await add(
        { kind: 'audio', file, clips: plan.clips, duration: plan.duration },
        '截取所选原声',
      );
    }
    progress(done / jobs, '整理讲义');
    check(signal);
    const paper = publish(plan, media);
    if (paper.file.size > limit.result) throw Error(tooLarge);
    return paper;
  } catch (error) {
    check(signal);
    if (error instanceof Error && error.message === tooLarge) throw error;
    const message =
      error instanceof Error && /^[\p{Script=Han}]/u.test(error.message) ? error.message : '未能生成讲义。';
    if (!action) throw Error(message);
    throw Error(
      action + '：' + message + '也可以关闭' + (action === '原声片段' ? '原声' : '配图') + '后重试。',
    );
  }
}
