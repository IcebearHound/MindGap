import { acquireCapture, releaseCapture } from './captureLock.ts';
import { androidMicPermission, call, isAndroid } from './native.ts';
import { samplePeaks } from './samplePeaks.ts';
import { requestInput, stopInput, voiceInput } from './voiceInput.ts';

export const checkSeconds = 5;
const missing = '试音中断，未取得完整声音。请检查麦克风后再试。';

function capture(audio: MediaStream, signal: AbortSignal, started: () => void) {
  return new Promise<Blob>((resolve, reject) => {
    const recorder = voiceInput(audio);
    const parts: Blob[] = [];
    let timer: number,
      timeout: number,
      finished = false;
    function clear() {
      clearTimeout(timer);
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      recorder.onstop = recorder.onerror = recorder.ondataavailable = null;
    }
    function cancel() {
      clear();
      if (recorder.state !== 'inactive') recorder.stop();
      stopInput(audio);
      reject(signal.aborted ? signal.reason : Error(missing));
    }
    recorder.ondataavailable = ({ data }) => {
      if (data.size) parts.push(data);
    };
    recorder.onerror = cancel;
    recorder.onstop = () => {
      clear();
      const sample = new Blob(parts, { type: recorder.mimeType });
      if (!finished || !sample.size || sample.size > 512 * 1024) reject(Error(missing));
      else resolve(sample);
    };
    recorder.start();
    signal.addEventListener('abort', cancel, { once: true });
    timer = window.setTimeout(() => {
      if (recorder.state !== 'recording') return cancel();
      finished = true;
      recorder.stop();
      stopInput(audio);
    }, checkSeconds * 1000);
    timeout = window.setTimeout(cancel, checkSeconds * 1000 + 3000);
    started();
  });
}

export async function checkMic(signal: AbortSignal, started: () => void) {
  signal.throwIfAborted();
  if (isAndroid) {
    await androidMicPermission(signal);
    if (document.hidden) throw Error('请回到前台后再试音。');
    const clip = call<{ audio: string }>('mic.check', {}, 10000, signal);
    started();
    const { audio } = await clip;
    signal.throwIfAborted();
    if (!audio || audio.length > 180000) throw Error(missing);
    return new Blob([Uint8Array.from(atob(audio), (s) => s.charCodeAt(0))], { type: 'audio/mp4' });
  }
  const lock = await acquireCapture();
  if (lock === 'busy') throw Error('另一窗口正在使用麦克风，请稍后再试。');
  let stream: MediaStream | undefined;
  try {
    signal.throwIfAborted();
    stream = await requestInput(signal);
    signal.throwIfAborted();
    if (document.hidden) throw Error('请回到前台后再试音。');
    return await capture(stream, signal, started);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotAllowedError')
      throw Error('没有麦克风权限。请检查系统和应用的麦克风设置，再试一次。');
    if (error instanceof DOMException && error.name === 'NotFoundError')
      throw Error('没有找到麦克风。连接输入设备后再试。');
    if (error instanceof DOMException && error.name !== 'AbortError')
      throw Error('麦克风暂不可用。请检查是否被其他应用占用。');
    throw error;
  } finally {
    if (stream) stopInput(stream);
    if (lock === 'acquired') releaseCapture();
  }
}

export async function inspectSample(sample: Blob) {
  // Metering must never prevent playback. Some WebViews play AAC via the
  // media element but cannot decode the same file with Web Audio.
  try {
    const context = new OfflineAudioContext(1, 1, 24000);
    const audio = await context.decodeAudioData(await sample.arrayBuffer());
    if (audio.duration > 0 && audio.duration < 7) return samplePeaks(audio.getChannelData(0));
  } catch {
    return;
  }
}
