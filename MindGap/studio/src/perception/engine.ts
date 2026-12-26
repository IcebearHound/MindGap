import * as ort from 'onnxruntime-web/wasm';
import { PerceptionError } from './api.ts';

export { Tensor } from 'onnxruntime-web/wasm';
export type { InferenceSession } from 'onnxruntime-web/wasm';

export function localModels(base: string) {
  ort.env.wasm.wasmPaths = new URL('ort/', base).href;
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  async function read(name: string) {
    try {
      const response = await fetch(new URL('models/perception/' + name, base), { mode: 'same-origin' });
      if (response.ok) return response;
    } catch {}
    throw new PerceptionError('无法读取本地模型，请重新安装完整客户端。');
  }
  async function open(name: string) {
    const model = await (await read(name)).arrayBuffer();
    try {
      return await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
    } catch {
      throw new PerceptionError('无法加载本机识别模型，请检查可用内存并更新系统 WebView。');
    }
  }
  return { read, open };
}
