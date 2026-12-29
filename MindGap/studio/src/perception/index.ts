import type { Cue, Reply, Request, Waveform } from './api.ts';

export interface RecognitionOptions {
  onProgress?: (fraction: number, message?: string) => void;
  signal?: AbortSignal;
  hints?: string[];
}

export const transcribe = (file: Blob, options?: RecognitionOptions) => run<Cue[]>('speech', file, options);
export const recognizePhoto = (file: Blob, options?: RecognitionOptions) =>
  run<string>('photo', file, options);
export const probeAudio = (file: Blob, options?: RecognitionOptions) => run<Waveform>('probe', file, options);

// Avoid cloning an entire textbook into the worker. Pass course terms first.
function context(hints?: string[]) {
  if (!hints) return;
  const result: string[] = [];
  let budget = 60000;
  for (const hint of hints) {
    if (!hint) continue;
    result.push(hint.slice(0, budget));
    budget -= hint.length;
    if (budget <= 0) break;
  }
  return result;
}

// Only for short clips on devices lacking a WebCodecs decoder. OfflineAudioContext
// doesn't play sound, request microphone access, or need an autoplay gesture.
async function decodeClip(file: Blob) {
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const audio = await ctx.decodeAudioData(await file.arrayBuffer());
  const mono = new Float32Array(audio.length);
  for (let ch = 0; ch < audio.numberOfChannels; ch++) {
    const data = audio.getChannelData(ch);
    for (let i = 0; i < data.length; i++) mono[i] += data[i] / audio.numberOfChannels;
  }
  return mono;
}

// A fresh worker per job bounds the lifetime of all WebAssembly and decoder
// buffers. Termination also cancels work in the middle of an inference call.
function run<T>(
  kind: Request['kind'],
  file: Blob,
  { signal, onProgress, hints }: RecognitionOptions = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const aborted = () => new DOMException('已取消', 'AbortError');
    if (signal?.aborted) return reject(aborted());
    if (!file.size) return reject(new Error('文件为空，请重新选择。'));
    // Waveform inspection only needs the same local decoder used for clips.
    // Do not load the optional recognition engine when attaching a recording.
    const worker =
      kind === 'probe'
        ? new Worker(new URL('../handout/audio.worker.ts', import.meta.url), { type: 'module' })
        : new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    function done() {
      signal?.removeEventListener('abort', cancel);
      worker.terminate();
    }
    function fail(message: string) {
      done();
      reject(new Error(message));
    }
    function cancel() {
      done();
      reject(aborted());
    }
    signal?.addEventListener('abort', cancel, { once: true });
    worker.onerror = () => fail('无法启动本机识别，请更新系统 WebView 或重启应用。');
    worker.onmessageerror = () => fail('无法读取本机识别结果，请重试。');
    worker.onmessage = async ({ data }: MessageEvent<Reply>) => {
      switch (data.type) {
        case 'result':
          done();
          resolve(data.value as T);
          return;
        case 'progress':
          onProgress?.(data.fraction, data.message);
          return;
        case 'error':
          fail(data.message);
          return;
        case 'decode': {
          try {
            const pcm = await decodeClip(file);
            if (!signal?.aborted) worker.postMessage(pcm, [pcm.buffer]);
          } catch {
            fail('无法解码这段录音，请导出为 WAV 或 MP3 后重试。');
          }
        }
      }
    };
    worker.postMessage({
      kind,
      file,
      hints: kind === 'speech' ? context(hints) : undefined,
      base: new URL('./', document.baseURI).href,
    } satisfies Request);
  });
}
