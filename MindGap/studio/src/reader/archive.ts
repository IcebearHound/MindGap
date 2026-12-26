import { BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js/index-native.js';
import { check, MiB, ReaderError } from './common';

export async function archive(file: File, signal?: AbortSignal) {
  const zip = new ZipReader(new BlobReader(file), {
    checkCrc32: true,
    useWebWorkers: false,
    strictness: 'strict',
  });
  const files = new Map<string, FileEntry>();
  try {
    let count = 0;
    for await (const item of zip.getEntriesGenerator({ signal })) {
      signal?.throwIfAborted();
      check(++count <= 16000, '课件内文件过多，请按章节拆分。');
      const name = item.filename;
      check(
        !item.symlink && !item.encrypted && !/^(\/|[A-Za-z]:)|[\\\0]|(?:^|\/)\.\.?(?:\/|$)/.test(name),
        '无法读取含有加密或异常路径的课件。',
      );
      if (item.directory) continue;
      check(
        !files.has(name) &&
          [0, 8].includes(item.compressionMethod) &&
          Number.isSafeInteger(item.uncompressedSize) &&
          item.uncompressedSize >= 0 &&
          item.compressedSize <= file.size,
      );
      files.set(name, item);
    }
  } finally {
    // BlobReader retains direct slice references in each entry; no file handles.
    await zip.close();
  }
  async function bytes(path: string, max: number, stop = signal) {
    stop?.throwIfAborted();
    const entry = files.get(path);
    check(entry);
    check(entry.uncompressedSize <= max, '课件内的文档过大，请按章节拆分后导入。');
    try {
      return new Uint8Array(await entry.arrayBuffer({ signal: stop }));
    } catch (cause) {
      stop?.throwIfAborted();
      throw new ReaderError('课件解压或完整性校验失败，请重新导出。', { cause });
    }
  }
  async function text(path: string, max = 8 * MiB) {
    return new TextDecoder('utf-8', { fatal: true }).decode(await bytes(path, max));
  }
  return { files, bytes, text };
}
export type Archive = Awaited<ReturnType<typeof archive>>;
