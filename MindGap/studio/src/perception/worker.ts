import { PerceptionError, type Progress, type Reply, type Request } from './api.ts';
import { probe } from './audio.ts';
import { speech } from './speech.ts';
import { photo } from './photo.ts';

const send = (message: Reply) => self.postMessage(message);
const progress: Progress = (fraction, message) => send({ type: 'progress', fraction, message });
const decode = () =>
  new Promise<Float32Array>((resolve) => {
    self.onmessage = ({ data }: MessageEvent<Float32Array>) => resolve(data);
    send({ type: 'decode' });
  });
self.onmessage = async ({ data: { kind, base, file, hints } }: MessageEvent<Request>) => {
  try {
    const value =
      kind === 'probe'
        ? await probe(file, decode, progress)
        : kind === 'speech'
          ? await speech(file, base, decode, progress, hints)
          : await photo(file, base, progress);
    progress(1, '完成');
    send({ type: 'result', value });
  } catch (e) {
    const message =
      kind === 'photo'
        ? '照片识别失败，请换一张清晰的正面照片。'
        : kind === 'probe'
          ? '无法读取这段录音，请导出为 WAV 或 MP3 后重试。'
          : '无法完成转写，请检查录音格式与设备可用内存。';
    send({ type: 'error', message: e instanceof PerceptionError ? e.message : message });
  }
};
