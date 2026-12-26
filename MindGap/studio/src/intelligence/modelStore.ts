import { openDB } from 'idb';
import { durableBlob } from '../core/durable.ts';

export const optionalModel = 'Qwen3-0.6B-Q4_K_M.gguf';
const modelBytes = 396705472;
const chunk = 4 * 1024 * 1024;
const parts = () =>
  openDB('MindGap.DeviceModels', 1, {
    upgrade(db) {
      db.createObjectStore('models');
    },
  });

async function directory(create: boolean) {
  if (!navigator.storage?.getDirectory) return;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle('MindGap.LocalTutor', { create });
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'SecurityError' || e.name === 'NotFoundError')) return;
    throw e;
  }
}

async function savedFile() {
  const folder = await directory(false);
  if (!folder) return;
  try {
    const file = await (await folder.getFileHandle(optionalModel)).getFile();
    // An interrupted first import can leave an empty handle, not a model.
    if (file.size === modelBytes) return file;
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e;
  }
}

export async function exists() {
  return !!((await savedFile()) || (await (await parts()).getKey('models', 'qwen')));
}

export async function readModel(): Promise<Blob | undefined> {
  return (await savedFile()) ?? (await parts()).get('models', 'qwen');
}

export async function eraseModel() {
  const folder = await directory(false);
  if (folder) {
    try {
      await folder.removeEntry(optionalModel);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e;
    }
  }
  await (await parts()).delete('models', 'qwen');
}

// Android may supply a temporary content:// grant. Reading the entire GGUF
// through Response.blob() can exhaust WebView's blob storage. Keep one slice
// in flight and let the OPFS writer commit only after the complete copy.
export async function copyModel(
  input: Blob,
  writer: Pick<FileSystemWritableFileStream, 'write' | 'close' | 'abort'>,
  report: (fraction: number) => void,
) {
  try {
    for (let offset = 0; offset < input.size; offset += chunk) {
      const end = Math.min(offset + chunk, input.size);
      const part = await input.slice(offset, end).arrayBuffer();
      if (part.byteLength !== end - offset) throw Error('模型文件读取不完整，请重新选择原文件。');
      await writer.write(part);
      report(end / input.size);
    }
    await writer.close();
  } catch (e) {
    await writer.abort().catch(() => {});
    throw e;
  }
}

export async function saveModel(file: File, report: (fraction: number) => void) {
  try {
    if (file.size !== modelBytes || (await file.slice(0, 4).text()) !== 'GGUF') {
      throw Error('请选择与本版配套的 ' + optionalModel + '，其他量化版本暂不支持。');
    }
    const folder =
      typeof FileSystemFileHandle !== 'undefined' &&
      typeof FileSystemFileHandle.prototype.createWritable === 'function'
        ? await directory(true)
        : undefined;
    if (folder) {
      const handle = await folder.getFileHandle(optionalModel, { create: true });
      await copyModel(file, await handle.createWritable(), report);
      if ((await handle.getFile()).size !== file.size) throw Error('模型文件保存不完整，请重新导入。');
    } else {
      const blob = await durableBlob(file);
      await (await parts()).put('models', blob, 'qwen');
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'QuotaExceededError') {
      throw Error('设备可用存储不足，请清理空间后重新导入。');
    }
    if (e instanceof DOMException || e instanceof TypeError) {
      throw Error('无法完整保存模型。请先把文件下载到本机，确保空间充足，再重新选择。');
    }
    throw e;
  }
}
