import { speechWindows, type ClipDecoder } from './audio.ts';
import { Tensor, localModels } from './engine.ts';
import { features } from './fbank.ts';
import { courseContext } from './context.ts';
import type { Cue, Progress } from './api.ts';

interface Token {
  at: number;
  char: string;
}

function subtitles(tokens: Token[], duration: number): Cue[] {
  const cues: Cue[] = [];
  for (let i = 0; i < tokens.length;) {
    let j = i + 1;
    while (
      j < tokens.length &&
      tokens[j].at - tokens[j - 1].at < 0.72 &&
      tokens[j].at - tokens[i].at < 8.5 &&
      j - i < 30
    )
      j++;
    const start = Math.max(cues.at(-1)?.end ?? 0, tokens[i].at - 0.12);
    const end = Math.min(duration, tokens[j - 1].at + 0.36, (tokens[j]?.at ?? Infinity) - 0.12);
    const text = tokens
      .slice(i, j)
      .map((t) => t.char)
      .join('');
    if (start < end && text) cues.push({ start, end, text });
    i = j;
  }
  return cues;
}

function argmax(scores: Float32Array) {
  let best = 0;
  for (let v = 1; v < scores.length; v++) if (scores[v] > scores[best]) best = v;
  return best;
}

export async function speech(
  file: Blob,
  base: string,
  decode: ClipDecoder,
  progress: Progress,
  hints?: string[],
) {
  const { read, open } = localModels(base);
  progress(0.01, '正在加载离线语音模型');
  const vocab = (await (await read('tokens.txt')).text()).split(/\r?\n/).map((line) => line.split(' ')[0]);
  const suggest = hints?.length
    ? courseContext(hints, await (await read('readings.json')).json(), vocab)
    : null;
  const encoder = await open('encoder-epoch-12-avg-2.int8.onnx');
  const decoder = await open('decoder-epoch-12-avg-2.onnx');
  const joiner = await open('joiner-epoch-12-avg-2.int8.onnx');
  const tokens: Token[] = [];
  let total = 0;
  const predict = async (a: number, b: number) => {
    const y = new Tensor('int64', new BigInt64Array([BigInt(a), BigInt(b)]), [1, 2]);
    return (await decoder.run({ y })).decoder_out;
  };
  const score = async (frame: Float32Array, context: Tensor) => {
    const { logit } = await joiner.run({
      encoder_out: new Tensor('float32', frame, [1, 512]),
      decoder_out: context,
    });
    return logit.data as Float32Array;
  };
  const report = (t: number) => progress(0.05 + 0.93 * Math.min(1, t / total), '正在转写普通话');
  progress(0.05, '正在读取录音');
  for await (const { pcm, start, duration } of speechWindows(file, decode)) {
    total = duration;
    if (pcm.length < 1600 || !pcm.some((x) => Math.abs(x) > 0.0001)) continue;
    const input = features(pcm);
    const frames = input.length / 80;
    const { encoder_out, encoder_out_lens } = await encoder.run({
      x: new Tensor('float32', input, [1, frames, 80]),
      x_lens: new Tensor('int64', BigInt64Array.of(BigInt(frames)), [1]),
    });
    const vectors = encoder_out.data as Float32Array;
    let prev = 0,
      before = 0,
      context = await predict(0, 0);
    let prior: Float32Array | undefined;
    // Greedy transducer with one transition per (subsampled) 40 ms frame.
    // The decoder's two-token history changes only on actual emissions.
    for (let i = 0; i < Number(encoder_out_lens.data[0]); i++) {
      const at = start + i * 0.04;
      if (i % 25 === 0) report(at);
      // Suppress spurious emissions in digital silence or recording gaps.
      if (!pcm.subarray(Math.max(0, i * 640 - 1600), i * 640 + 2880).some((x) => Math.abs(x) > 0.0001))
        continue;
      const frame = vectors.subarray(i * 512, i * 512 + 512);
      let scores = await score(frame, context);
      let best = argmax(scores);
      if (best > 2) {
        const last = tokens.at(-1);
        const pair = last && at - last.at < 0.5 && suggest?.(prev, best);
        if (prior && last && pair && prior[prev] - prior[pair.first] <= pair.margin) {
          // If the previous token changes, recompute this prediction with
          // the revised decoder history before accepting either change.
          const next = prev === pair.first ? scores : await score(frame, await predict(before, pair.first));
          if (next[argmax(next)] - next[pair.second] <= Math.min(2, pair.margin)) {
            last.char = vocab[pair.first];
            prev = pair.first;
            best = pair.second;
            scores = next;
          }
        }
        tokens.push({ at, char: vocab[best] });
        context = await predict(prev, best);
        prior = scores;
        before = prev;
        prev = best;
      }
    }
    report(start + pcm.length / 16000);
  }
  return subtitles(tokens, total);
}
