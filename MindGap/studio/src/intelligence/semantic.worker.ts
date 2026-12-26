import * as ort from 'onnxruntime-web/wasm';
import { wordpiece } from './wordpiece.ts';

ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

ort.env.logLevel = 'error';
let prefix = '';
async function fetchAsset(name: string) {
  const r = await fetch(prefix + name);
  if (!r.ok) throw Error('语义模型文件缺失。');
  return r;
}

async function boot() {
  const [model, vocabulary] = await Promise.all([
    fetchAsset('model_quantized.onnx'),
    fetchAsset('vocab.txt'),
  ]);
  const token = wordpiece(await vocabulary.text());
  const session = await ort.InferenceSession.create(await model.arrayBuffer(), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return { session, token };
}
let ready: ReturnType<typeof boot> | undefined;
const cache = new Map<string, Float32Array>();
type Encoded = { text: string; tokens: number[] };

async function encode(session: ort.InferenceSession, group: Encoded[]) {
  const width = group[group.length - 1].tokens.length,
    shape = [group.length, width];
  const ids = new BigInt64Array(width * group.length),
    mask = new BigInt64Array(ids.length);
  for (const [r, row] of group.entries())
    for (const [i, id] of row.tokens.entries()) {
      ids[r * width + i] = BigInt(id);
      mask[r * width + i] = 1n;
    }
  const inputs: Record<string, ort.Tensor> = {
    input_ids: new ort.Tensor('int64', ids, shape),
    attention_mask: new ort.Tensor('int64', mask, shape),
  };
  if (session.inputNames.includes('token_type_ids'))
    inputs.token_type_ids = new ort.Tensor('int64', new BigInt64Array(ids.length), shape);
  let out: Record<string, ort.Tensor> = {};
  try {
    out = await session.run(inputs);
    const hidden = out.last_hidden_state || out[session.outputNames[0]];
    const stride = hidden.data.length / group.length;
    const size = hidden.dims.at(-1)!;
    const data = hidden.data as Float32Array;
    for (const [i, { text }] of group.entries()) {
      const cls = data.slice(i * stride, i * stride + size);
      const norm = Math.hypot(...cls);
      if (!Number.isFinite(norm) || norm <= 0) throw Error('端侧语义向量无效。');
      for (let j = 0; j < cls.length; j++) cls[j] /= norm;
      cache.set(text, cls);
    }
  } finally {
    for (const t of Object.values(out)) t.dispose();
    for (const t of Object.values(inputs)) t.dispose();
  }
}

async function embeddings(texts: string[]) {
  const { session, token } = await (ready ??= boot());
  const missing: Encoded[] = [];
  for (const text of new Set(texts)) {
    const found = cache.get(text);
    if (found) {
      cache.delete(text);
      cache.set(text, found);
    } else missing.push({ text, tokens: token(text, 512) });
  }
  // Sort by length to avoid padding every short caption to slide width.
  // The model sees the whole passage, including title and tail. Long
  // questions run alone; no batch allocates more than 512 token slots.
  missing.sort((a, b) => a.tokens.length - b.tokens.length);
  for (let p = 0; p < missing.length;) {
    let end = p + 1;
    while (end < missing.length && end - p < 8 && (end + 1 - p) * missing[end].tokens.length <= 512) end++;
    await encode(session, missing.slice(p, end));
    p = end;
  }
  const all = texts.map((t) => cache.get(t)!);
  while (cache.size > 750) cache.delete(cache.keys().next().value!);
  return all;
}

type Request = { id: number; query: string; texts: string[]; base: string };
self.onmessage = async (e: MessageEvent<Request>) => {
  const { id, query, texts, base } = e.data;
  if (!ready) {
    ort.env.wasm.wasmPaths = new URL('ort/', base).href;
    prefix = new URL('models/bge/', base).href;
  }
  try {
    // The prefixed query targets article retrieval. Short classroom speech
    // also resembles another sentence. Score both views of the query with
    // the same on-device model and reuse each document embedding.
    const [question, plain, ...docs] = await embeddings([
      '为这个句子生成表示以用于检索相关文章：' + query,
      query,
      ...texts,
    ]);
    const scores = docs.map((vec) => vec.reduce((sum, v, i) => sum + v * (question[i] + plain[i]) * 0.5, 0));
    self.postMessage({ id, scores });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : '语义检索不可用。' });
  }
};
