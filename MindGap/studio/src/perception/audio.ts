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
  type AudioSample,
} from 'mediabunny';
import { PerceptionError, type Progress, type Waveform } from './api.ts';

export type ClipDecoder = () => Promise<Float32Array>;
interface Packet {
  mono: Float32Array;
  rate: number;
  time: number;
}
interface Track {
  duration: number;
  packets: AsyncIterable<Packet>;
}

function readChannels(sample: AudioSample) {
  const { numberOfFrames: n, numberOfChannels: channels } = sample;
  if (
    !Number.isFinite(sample.timestamp) ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 1024 * 1024 ||
    !Number.isSafeInteger(channels) ||
    channels < 1 ||
    channels > 8 ||
    !Number.isSafeInteger(sample.sampleRate) ||
    sample.sampleRate < 1000 ||
    sample.sampleRate > 384000
  )
    throw new PerceptionError('录音采样格式异常。');
  const mono = new Float32Array(n);
  sample.copyTo(mono, { planeIndex: 0, format: 'f32-planar' });
  if (channels > 1) {
    const other = new Float32Array(n);
    for (let i = 1; i < channels; i++) {
      sample.copyTo(other, { planeIndex: i, format: 'f32-planar' });
      for (let j = 0; j < n; j++) mono[j] += other[j];
    }
    for (let j = 0; j < n; j++) mono[j] /= channels;
  }
  return mono;
}

// Only self-contained formats. No HLS playlists or external URL sources.
async function open(file: Blob, decodeClip: ClipDecoder, maximum = 7 * 86400): Promise<Track> {
  const input = new Input({
    source: new BlobSource(file, { maxCacheSize: 2 * 1024 * 1024 }),
    formats: [WAVE, MP4, WEBM, MP3, OGG, ADTS, FLAC, QTFF, MATROSKA],
  });
  const track = await input.getPrimaryAudioTrack().catch(() => null);
  if (!track) {
    input.dispose();
    throw new PerceptionError('未找到音轨，请选择有效的录音文件。');
  }
  const ready = await (async () => {
    try {
      // MediaRecorder WebM may have no duration header.
      const duration = await track.computeDuration();
      if (!Number.isFinite(duration) || duration <= 0 || duration > 7 * 86400)
        throw new PerceptionError('录音时长无效，请重新导出录音。');
      if (duration > maximum)
        throw new PerceptionError(
          maximum < 60 ? '请选择 3 到 26 秒的声音片段。' : '请使用 3 小时以内的课堂录音。',
        );
      return { duration, supported: await track.canDecode() };
    } catch (error) {
      input.dispose();
      throw error;
    }
  })();
  const { duration } = ready;
  if (!ready.supported) {
    input.dispose();
    if (duration > 600 || file.size > 32 * 1024 * 1024)
      throw new PerceptionError('设备缺少此音频解码器，请转为 WAV 或 MP3 再导入。');
    const mono = await decodeClip();
    return {
      duration: mono.length / 16000,
      packets: (async function* () {
        yield { mono, rate: 16000, time: 0 };
      })(),
    };
  }
  const sink = new AudioSampleSink(track);
  async function* packets() {
    try {
      let frames = 0;
      for await (const sample of sink.samples()) {
        try {
          const rate = sample.sampleRate;
          const mono = readChannels(sample);
          const skip = Math.max(0, Math.round(-sample.timestamp * rate));
          if (skip >= mono.length) continue;
          frames += mono.length - skip;
          yield { mono: mono.subarray(skip), rate, time: Math.max(0, sample.timestamp) };
        } finally {
          sample.close();
        }
      }
      if (!frames) throw new PerceptionError('录音没有可读取的音频采样。');
    } finally {
      input.dispose();
    }
  }
  return { duration, packets: packets() };
}

export async function probe(file: Blob, decodeClip: ClipDecoder, progress: Progress): Promise<Waveform> {
  const { duration, packets } = await open(file, decodeClip);
  const peaks = Array<number>(300).fill(0);
  let last = -1;
  for await (const { mono, time, rate } of packets) {
    const scale = peaks.length / duration;
    const start = time * scale,
      stride = scale / rate;
    for (let i = 0; i < mono.length; i++) {
      const bin = Math.min(peaks.length - 1, Math.floor(start + i * stride));
      const value = Math.abs(mono[i]);
      if (Number.isFinite(value) && value > peaks[bin]) peaks[bin] = value;
    }
    const pct = Math.min(99, Math.floor((time * 100) / duration));
    if (pct > last) {
      progress(pct / 100, '正在读取录音波形');
      last = pct;
    }
  }
  const max = Math.max(...peaks) || 1;
  return { duration, peaks: peaks.map((x) => Math.round((100 * x) / max)) };
}

const RATE = 16000;
const MAX = 16 * RATE;

// Polyphase low-pass filter before resampling: preserving only frequencies
// represented at 16 kHz avoids folding cymbals or room noise into speech.
function downsampler(rate: number) {
  if (rate === RATE) return (mono: Float32Array) => mono;
  const radius = 16,
    phases = 128;
  const cutoff = Math.min(1, RATE / rate) * 0.95;
  const kernels = Array.from({ length: phases }, (_, phase) => {
    const weights = new Float32Array(2 * radius);
    let sum = 0;
    for (let b = 0; b < weights.length; b++) {
      const x = b - radius + 1 - phase / phases;
      const sinc = x ? Math.sin(Math.PI * cutoff * x) / (Math.PI * x) : cutoff;
      sum += weights[b] = sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / radius));
    }
    return weights.map((v) => v / sum);
  });
  return (mono: Float32Array) => {
    const out = new Float32Array(Math.round((mono.length * RATE) / rate));
    for (let i = 0; i < out.length; i++) {
      const at = (i * rate) / RATE;
      const weights = kernels[Math.floor((at - Math.floor(at)) * phases)];
      const start = Math.floor(at) - radius + 1;
      let v = 0;
      for (let j = 0; j < weights.length; j++) {
        const src = Math.max(0, Math.min(start + j, mono.length - 1));
        v += weights[j] * mono[src];
      }
      out[i] = v;
    }
    return out;
  };
}

// Combine packets first: rounding each AAC packet individually causes drift
// over long recordings. Keep the original timeline across genuine gaps.
async function* seconds(track: Track) {
  let n = 0,
    t = 0;
  let block: { buf: Float32Array; convert: ReturnType<typeof downsampler> } | undefined;
  for await (const { mono, rate: hz, time } of track.packets) {
    if (!block || block.buf.length !== hz || Math.abs(t + n / hz - time) > 0.06) {
      if (block && n) yield { pcm: block.convert(block.buf.subarray(0, n)), time: t };
      if (block?.buf.length !== hz) block = { buf: new Float32Array(hz), convert: downsampler(hz) };
      n = 0;
      t = time;
    }
    for (let i = 0; i < mono.length;) {
      const take = Math.min(mono.length - i, hz - n);
      block.buf.set(mono.subarray(i, i + take), n);
      n += take;
      i += take;
      if (n === hz) {
        yield { pcm: block.convert(block.buf), time: t };
        n = 0;
        t++;
      }
    }
  }
  if (block && n) yield { pcm: block.convert(block.buf.subarray(0, n)), time: t };
}

// Decode only local media, in one-second blocks. Unlike speech recognition,
// clip search never needs to decode an entire file on the main thread.
export async function localAudio(file: Blob, maximum: number) {
  const track = await open(
    file,
    async () => {
      throw new PerceptionError('设备无法解码这份录音，请换用 WAV 或 MP3。');
    },
    maximum,
  );
  return { duration: track.duration, samples: seconds(track) };
}

// Lowest-energy 220 ms interval in the last half; prefer a later cut when
// several stretches of silence are equally suitable.
function split(pcm: Float32Array) {
  const half = 1760;
  let best = Infinity,
    index = 0,
    energy = 0;
  for (let i = pcm.length / 2; i < pcm.length; i++) {
    energy += pcm[i] ** 2;
    if (i >= pcm.length / 2 + 2 * half) {
      energy -= pcm[i - 2 * half] ** 2;
      if (energy <= best) {
        best = energy;
        index = i - half + 1;
      }
    }
  }
  return index || pcm.length - half;
}

export async function* speechWindows(file: Blob, decode: ClipDecoder) {
  const track = await open(file, decode);
  const { duration } = track;
  const buf = new Float32Array(MAX);
  let n = 0,
    start = 0;
  for await (const { pcm, time } of seconds(track)) {
    if (n && Math.abs(start + n / RATE - time) > 0.06) {
      yield { pcm: buf.subarray(0, n), start, duration };
      n = 0;
    }
    if (!n) start = time;
    for (let i = 0; i < pcm.length;) {
      const take = Math.min(pcm.length - i, MAX - n);
      buf.set(pcm.subarray(i, i + take), n);
      n += take;
      i += take;
      if (n === MAX) {
        const cut = split(buf);
        yield { pcm: buf.subarray(0, cut), start, duration };
        buf.copyWithin(0, cut);
        start += cut / RATE;
        n -= cut;
      }
    }
  }
  if (n) yield { pcm: buf.subarray(0, n), start, duration };
}
