import type { Lesson } from './model.ts';
import { isDemoAudio } from './model.ts';
import { sampleAudio } from './engines.ts';
import { readFile } from './vault.ts';
import { missingExample, update as offlineStatus } from '../pwa/status.ts';

// Android's bundled asset handler streams a full 200 response. WebView may
// report a duration but ignore currentTime with that stream. Give each player
// its own seekable Blob URL, just as for a recording from the student's vault.
// Only the fixed demo is reusable across lessons; never retain personal audio.
let sample: Blob | undefined;
export class ExampleOffline extends Error {
  constructor() {
    super('示例录音未缓存。联网后可在「安装与离线使用」单独下载。');
  }
}

export async function recordingSource(l: Lesson, signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted();
  if (!l.audio) throw Error('这节课没有录音。');
  if (!isDemoAudio(l)) return readFile(l.audio);
  if (sample) return sample;
  if (await missingExample()) {
    signal?.throwIfAborted();
    throw new ExampleOffline();
  }
  try {
    const response = await fetch(sampleAudio, { signal });
    if (!response.ok) throw Error();
    const blob = await response.blob();
    signal?.throwIfAborted();
    if (!blob.size) throw Error();
    sample = blob;
    offlineStatus({ sampleOpen: true });
    return blob;
  } catch {
    signal?.throwIfAborted();
    throw Error('未能读取示例录音，请检查离线包或网络。');
  }
}
