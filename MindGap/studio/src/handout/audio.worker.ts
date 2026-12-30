import {
  ADTS,
  FLAC,
  MATROSKA,
  MP3,
  MP4,
  OGG,
  QTFF,
  WAVE,
  WEBM,
  AudioSampleSink,
  BlobSource,
  Input,
} from 'mediabunny';
import { limit } from './limits.ts';
import type { Interval } from './plan.ts';
import { append, hz, wave } from './pcm.ts';
import { render, type Task } from './worker.ts';
import type { Request } from '../perception/api.ts';
import { probe } from '../perception/audio.ts';
import { respond } from '../perception/respond.ts';
import { locateSnippet } from '../listen/locate.ts';
import type { Locate } from '../listen/query.ts';

async function cut(file: Blob, clips: Interval[], duration: number) {
  if (!file.size || file.size > limit.audio) throw Error('原录音为空或超过 300 MB。');
  // Local containers only; no URL or playlist source.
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

const encode = render('audio', (task) => cut(task.file, task.clips, task.duration));
type Job = Extract<Task, { kind: 'audio' }> | (Request & { kind: 'probe' }) | Locate;
self.onmessage = ({ data }: MessageEvent<Job>) =>
  data.kind === 'locate'
    ? locateSnippet(data)
    : data.kind === 'probe'
      ? respond('probe', (decode, progress) => probe(data.file, decode, progress))
      : encode(data);
