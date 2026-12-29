import type { Interval } from './plan.ts';

export type Task =
  | { kind: 'image'; file: Blob; ink: boolean }
  | { kind: 'audio'; file: Blob; clips: Interval[]; duration: number };

// Keep the decoder in a self-contained worker, available offline without
// pulling it into the initial page or starting it to process a photo.
export function render<K extends Task['kind']>(
  kind: K,
  encode: (task: Extract<Task, { kind: K }>) => Promise<Blob>,
) {
  self.onmessage = async ({ data: task }: MessageEvent<Extract<Task, { kind: K }>>) => {
    try {
      if (task.kind !== kind) throw Error('不支持这种素材。');
      self.postMessage({ result: await encode(task) });
    } catch (e) {
      const message = e instanceof Error && /^[\p{Script=Han}]/u.test(e.message) ? e.message : '';
      self.postMessage({
        message:
          message ||
          (kind === 'image' ? '无法读取图片，请改用 JPG 或 PNG。' : '无法解码所选片段，请检查录音格式。'),
      });
    }
  };
}
