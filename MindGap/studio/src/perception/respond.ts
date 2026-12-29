import { PerceptionError, type Progress, type Reply, type Request } from './api.ts';
import type { ClipDecoder } from './audio.ts';

const send = (message: Reply) => self.postMessage(message);
const progress: Progress = (fraction, message) => send({ type: 'progress', fraction, message });
const decode: ClipDecoder = () =>
  new Promise<Float32Array>((resolve) => {
    self.onmessage = ({ data }: MessageEvent<Float32Array>) => resolve(data);
    send({ type: 'decode' });
  });
const failure = {
  photo: '照片识别失败，请换一张清晰的正面照片。',
  probe: '无法读取这段录音，请导出为 WAV 或 MP3 后重试。',
  speech: '无法完成转写，请检查录音格式与设备可用内存。',
};

// One job per worker. A decoder fallback can receive one PCM buffer from
// the parent without retaining a second queue of files or jobs.
export async function respond(
  kind: Request['kind'],
  run: (decode: ClipDecoder, progress: Progress) => Promise<Extract<Reply, { type: 'result' }>['value']>,
) {
  try {
    const value = await run(decode, progress);
    progress(1, '完成');
    send({ type: 'result', value });
  } catch (e) {
    send({ type: 'error', message: e instanceof PerceptionError ? e.message : failure[kind] });
  }
}
