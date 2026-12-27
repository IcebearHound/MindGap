import type { Request, Reply } from './decode.ts';
import type { Quad } from './geometry.ts';

export type BoardPhoto = { state: 'ready' | 'candidate'; file: File; points: Quad };
export type Inspection = BoardPhoto | { state: 'unclear' | 'several' };

// On receipt from a paired phone, reuse the already decoded image. The
// receiver still gets the original at the exact invited position if this
// optional step is unsupported, fails, or would hold up the acknowledgement.
export async function incomingBoard(image: ImageBitmap): Promise<Quad | undefined> {
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const probe = (worker = new Worker(new URL('./crop.worker.ts', import.meta.url), { type: 'module' }));
    return await new Promise<Quad | undefined>((resolve) => {
      const skip = () => resolve(undefined);
      timer = setTimeout(skip, 2200);
      probe.onerror = probe.onmessageerror = skip;
      probe.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.kind === 'detected' && Array.isArray(data.suggestion)) resolve(data.suggestion);
        else skip();
      };
      probe.postMessage({ kind: 'detect', image } satisfies Request, [image]);
    });
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    worker?.terminate();
  }
}

// Automatic and manual corrections use the same EXIF-aware decoder, full
// resolution perspective warp and memory limits. No pixels cross the network.
export function prepareBoard(file: Blob, signal: AbortSignal, points?: Quad, verify = false) {
  return new Promise<Inspection>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL('./crop.worker.ts', import.meta.url), { type: 'module' });
    const timer = setTimeout(fail, 30000);
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      worker.terminate();
    }
    function cancel() {
      finish();
      reject(new DOMException('已停止取景。', 'AbortError'));
    }
    function fail() {
      finish();
      reject(Error('这张照片暂时无法校正。'));
    }
    signal.addEventListener('abort', cancel, { once: true });
    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      finish();
      if (data.kind === 'unchanged') return resolve({ state: data.reason });
      if (data.kind === 'error') return reject(Error(data.message));
      if (data.kind !== 'result' || !data.points) return reject(Error('未能生成板面。'));
      const name = data.photo.type === 'image/png' ? '板面.png' : '板面.jpg';
      resolve({
        state: data.candidate ? 'candidate' : 'ready',
        file: new File([data.photo], name, { type: data.photo.type }),
        points: data.points,
      });
    };
    try {
      worker.postMessage({ kind: 'prepare', file, points, verify } satisfies Request);
    } catch {
      fail();
    }
  });
}

// Scrolling through a notebook must not simultaneously decode a whole
// class of full-size phone images. A user editing one does not wait here.
let pending = Promise.resolve();
export function readBoard(file: Blob, points: Quad, signal: AbortSignal) {
  const item = pending.then(async () => {
    const result = await prepareBoard(file, signal, points);
    if (result.state !== 'ready') throw Error('无法按已保存的四角读取照片。');
    return result.file;
  });
  pending = item.then(
    () => {},
    () => {},
  );
  return item;
}
