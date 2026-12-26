import { dimensions, checkSize } from '../photo/limits.ts';
import { fit } from '../photo/geometry.ts';
import { limit, type Interval } from './plan.ts';
import { append, hz, wave } from './pcm.ts';

export type Task =
  | { kind: 'image'; file: Blob; ink: boolean }
  | { kind: 'audio'; file: Blob; clips: Interval[]; duration: number };

async function pixels(file: Blob, ink: boolean) {
  if (!file.size || file.size > limit.photo) throw Error('图片为空或超过 32 MB。');
  checkSize(dimensions(await file.slice(0, 1024 * 1024).arrayBuffer()));
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    checkSize(bitmap);
    const { width, height } = fit(bitmap.width, bitmap.height, 1900, 2400000);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw Error('此设备无法处理图片。');
    // Rebuild the visible pixels against paper, including for a transparent
    // drawing. Never forward the original, hidden RGB, EXIF or other metadata.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: ink ? 'image/png' : 'image/jpeg', quality: 0.92 });
    if (!blob.size || !['image/jpeg', 'image/png'].includes(blob.type)) throw Error('图片转换失败。');
    return blob;
  } finally {
    bitmap.close();
  }
}

async function cut(file: Blob, clips: Interval[], duration: number) {
  if (!file.size || file.size > limit.audio) throw Error('原录音为空或超过 300 MB。');
  // Local containers only; no URL or playlist source.
  const { ADTS, FLAC, MATROSKA, MP3, MP4, OGG, QTFF, WAVE, WEBM, AudioSampleSink, BlobSource, Input } =
    await import('mediabunny');
  const input = new Input({
    source: new BlobSource(file, { maxCacheSize: 2 * 1024 * 1024 }),
    formats: [WAVE, MP4, WEBM, MP3, OGG, ADTS, FLAC, QTFF, MATROSKA],
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) throw Error('设备无法解码这份录音。');
    const pcm = wave(duration);
    const sink = new AudioSampleSink(track);
    for (const [i, c] of clips.entries()) {
      let coverage = 0;
      for await (const packet of sink.samples(Math.max(0, c.from - 0.25), c.to)) {
        try {
          const { timestamp, sampleRate, numberOfChannels, numberOfFrames } = packet;
          if (
            !Number.isFinite(timestamp) ||
            sampleRate < 1000 ||
            sampleRate > 384000 ||
            numberOfChannels > 8 ||
            numberOfFrames > 1024 * 1024
          )
            throw Error('录音采样格式异常。');
          if (timestamp + numberOfFrames / sampleRate <= c.from) continue;
          const mono = new Float32Array(numberOfFrames);
          packet.copyTo(mono, { planeIndex: 0, format: 'f32-planar' });
          if (numberOfChannels > 1) {
            const next = new Float32Array(numberOfFrames);
            for (let ch = 1; ch < numberOfChannels; ch++) {
              packet.copyTo(next, { planeIndex: ch, format: 'f32-planar' });
              for (let j = 0; j < mono.length; j++) mono[j] += next[j];
            }
            for (let j = 0; j < mono.length; j++) mono[j] /= numberOfChannels;
          }
          coverage += append(pcm, c, timestamp, sampleRate, mono);
        } finally {
          packet.close();
        }
      }
      if (!coverage || coverage < 0.9 * (c.to - c.from) * hz) throw Error('片段不全，请核对记录时间和录音。');
      self.postMessage({ fraction: (i + 1) / clips.length });
    }
    return new Blob([pcm], { type: 'audio/wav' });
  } finally {
    input.dispose();
  }
}

self.onmessage = async ({ data: task }: MessageEvent<Task>) => {
  try {
    const result =
      task.kind === 'image'
        ? await pixels(task.file, task.ink)
        : await cut(task.file, task.clips, task.duration);
    self.postMessage({ result });
  } catch (e) {
    const message = e instanceof Error && /^[\p{Script=Han}]/u.test(e.message) ? e.message : '';
    self.postMessage({
      message:
        message ||
        (task.kind === 'image' ? '无法读取图片，请改用 JPG 或 PNG。' : '无法解码所选片段，请检查录音格式。'),
    });
  }
};
