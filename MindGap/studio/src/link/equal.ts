import type { Workspace, FileSet } from '../core/model.ts';
import type { Progress } from '../core/handoff.ts';
import { attachments } from '../network/reconcile.ts';

// Local attachments have immutable IDs. When the same ID is received over a
// second channel, compare the bytes before reusing the local copy.
export async function compareFiles(
  original: Workspace,
  other: Workspace,
  received: FileSet,
  read: (id: string) => Promise<Blob>,
  progress: Progress,
  signal: AbortSignal,
) {
  const existing = new Map(attachments(original).map((f) => [f.id, f]));
  const put: FileSet = new Map();
  const rows = attachments(other);
  for (const [i, f] of rows.entries()) {
    signal.throwIfAborted();
    const incoming = received.get(f.id);
    if (!incoming || incoming.size !== f.size) throw Error('接收的文件不完整，请重新传送。');
    if (!existing.has(f.id)) {
      put.set(f.id, incoming);
      continue;
    }
    const old = await read(f.id);
    const conflict = () =>
      Error('「' + f.name + '」与本机同一附件的内容不同。请用「查看学习包并合并 → 另存副本」保留两份。');
    if (old.size !== incoming.size) throw conflict();
    const range = 512 * 1024;
    for (let offset = 0; offset < old.size; offset += range) {
      signal.throwIfAborted();
      progress((i + offset / old.size) / rows.length, '核对已有附件 · ' + f.name);
      const [a, b] = await Promise.all(
        [old, incoming].map(
          async (blob) => new Uint8Array(await blob.slice(offset, offset + range).arrayBuffer()),
        ),
      );
      if (a.length !== b.length || a.some((n, j) => n !== b[j])) throw conflict();
    }
  }
  return put;
}
