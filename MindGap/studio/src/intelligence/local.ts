import { Wllama } from '@wllama/wllama';
import base from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import compat from '@wllama/wllama-compat/wasm/wllama.wasm?url';
import { openDB } from 'idb';
import { stopIndex } from './retrieval.ts';
import { durableBlob } from '../core/durable.ts';

export const optionalModel = 'Qwen3-0.6B-Q4_K_M.gguf';
const parts = () =>
  openDB('MindGap.DeviceModels', 1, {
    upgrade(db) {
      db.createObjectStore('models');
    },
  });
let instance: Wllama | null = null;
let busy = false;
let release = 0;
export async function exists() {
  const db = await parts();
  return !!(await db.getKey('models', 'qwen'));
}
export async function unload() {
  clearTimeout(release);
  const old = instance;
  instance = null;
  if (old) await old.exit();
}
export async function removeEngine() {
  if (busy) throw Error('还有讲解正在生成，请稍后再移除。');
  await unload();
  await (await parts()).delete('models', 'qwen');
}
export async function install(file: File) {
  if (busy) throw Error('请等待上一项任务完成。');
  if (file.size !== 396705472 || (await file.slice(0, 4).text()) !== 'GGUF') {
    throw Error('请选择与本版配套的 ' + optionalModel + '，其他量化版本暂不支持。');
  }
  await unload();
  const blob = await durableBlob(file);
  await (await parts()).put('models', blob, 'qwen');
}
async function load() {
  if (instance) return instance;
  const file = await (await parts()).get('models', 'qwen');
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
