import { Wllama } from '@wllama/wllama';
import base from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import compat from '@wllama/wllama-compat/wasm/wllama.wasm?url';
import { stopIndex } from './retrieval.ts';
import { eraseModel, readModel, saveModel } from './modelStore.ts';
export { exists, optionalModel } from './modelStore.ts';

let instance: Wllama | null = null;
let busy = false;
let release = 0;
export async function unload() {
  clearTimeout(release);
  const old = instance;
  instance = null;
  if (old) await old.exit();
}
export async function removeEngine() {
  if (busy) throw Error('还有讲解正在生成，请稍后再移除。');
  busy = true;
  try {
    await unload();
    await eraseModel();
  } finally {
    busy = false;
  }
}
export async function install(file: File, report: (fraction: number) => void = () => {}) {
  if (busy) throw Error('请等待上一项任务完成。');
  busy = true;
  try {
    await unload();
    await saveModel(file, report);
  } finally {
    busy = false;
  }
}
async function load() {
  if (instance) return instance;
  const file = await readModel();
  if (!file) throw Error('本机还没有生成模型，请至学习画像导入模型包。');
  const runtime = new Wllama(
    { default: base },
    {
      allowOffline: true,
      suppressNativeLog: true,
      logger: { debug: () => {}, log: () => {}, warn: () => {}, error: () => {} },
    },
  );
  runtime.setCompat({ wasm: compat });
  try {
    await runtime.loadModel([file], {
      n_ctx: 2048,
      n_batch: 256,
      n_ubatch: 128,
      n_gpu_layers: 0,
      n_threads: 1,
      seed: 2313,
      rpc_workers: 0,
    });
  } catch (e) {
    await runtime.exit().catch(() => {});
    throw e;
  }
  instance = runtime;
  return instance;
}
export async function generate(
  system: string,
  question: string,
  limit: number,
  onText?: (text: string) => void,
  signal?: AbortSignal,
) {
  if (busy) throw Error('还有一个本机任务正在运行。');
  busy = true;
  stopIndex();
  clearTimeout(release);
  let text = '';
  try {
    const engine = await load();
    signal?.throwIfAborted();
    await engine.createChatCompletion({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: question + '\n/no_think' },
      ],
      max_tokens: limit,
      temperature: 0.3,
      top_p: 0.85,
      chat_template_kwargs: { enable_thinking: false },
      cache_prompt: true,
      stream: true,
      abortSignal: signal,
      onData: (c) => {
        const token = c.choices?.[0]?.delta?.content;
        if (token) {
          text += token;
          onText?.(text.trimStart());
        }
      },
    });
    signal?.throwIfAborted();
    if (!text.trim()) throw Error('模型没有给出可显示的回答。');
    return text.trim();
  } finally {
    busy = false;
    release = window.setTimeout(() => {
      void unload();
    }, 75000);
  }
}
