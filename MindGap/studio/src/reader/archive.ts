import {
  BlobReader,
  Reader,
  Uint8ArrayWriter,
  ZipReader,
  type CreateReadableOptions,
  type FileEntry,
} from '@zip.js/zip.js/index-native.js';
import { check, MiB, ReaderError } from './common.ts';

// The local header, name and compressed XML would otherwise each open a
// separate slice of a picker-backed File. Cache at most 1 MiB per open ZIP;
// let zip.js stream large entries (media and embedded PDFs) as before.
const blockSize = 128 * 1024;
class PartReader extends Reader<Blob> {
  private readonly source: BlobReader;
  private readonly blocks = new Map<number, Promise<Uint8Array>>();

  constructor(file: File) {
    super(file);
    this.size = file.size;
    this.source = new BlobReader(file);
  }

  async readUint8Array(offset: number, length: number) {
    const base = Math.floor(offset / blockSize) * blockSize;
    const start = offset - base;
    if (offset < 0 || start + length > blockSize) return this.source.readUint8Array(offset, length);
    let pending = this.blocks.get(base);
    if (!pending) {
      // Several images on one slide can request neighbouring headers at once.
      pending = Promise.resolve(this.source.readUint8Array(base, blockSize));
      if (this.blocks.size >= 8) this.blocks.delete(this.blocks.keys().next().value!);
      this.blocks.set(base, pending);
      pending.catch(() => {
        if (this.blocks.get(base) === pending) this.blocks.delete(base);
      });
    }
    // The ZIP decoder owns its bytes. Never retain a view onto a cached block.
    return (await pending).slice(start, start + length);
  }

  createReadable(options?: CreateReadableOptions) {
    return options?.size !== undefined && options.size <= blockSize
      ? super.createReadable(options)
      : this.source.createReadable(options);
  }
}

export async function archive(file: File, signal?: AbortSignal) {
  const zip = new ZipReader(new PartReader(file), {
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
    // Each entry retains the reader, not an open file handle.
    await zip.close();
  }
  let lastBreak = performance.now();
  async function bytes(path: string, max: number, stop = signal) {
    stop?.throwIfAborted();
    const entry = files.get(path);
    check(entry);
    check(entry.uncompressedSize <= max, '课件内的文档过大，请按章节拆分后导入。');
    // A long run of cached parts can finish entirely in microtasks. Leave
    // room for a progress paint and a real click on Cancel.
    if (performance.now() - lastBreak >= 16) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      lastBreak = performance.now();
      stop?.throwIfAborted();
    }
    try {
      // Avoid the temporary Blob round-trip for small XML parts. Don't
      // preallocate large outputs (such as a PDF) from unverified metadata.
      if (entry.uncompressedSize <= MiB) return await entry.getData(new Uint8ArrayWriter(), { signal: stop });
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
