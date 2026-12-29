import { call, encodeChunk } from '../core/native.ts';
import type { FileSet } from '../core/model.ts';
import { parsePhoneSnapshot } from '../core/model.ts';
import { entries, needsChoice, parseIndex } from './index.ts';
import { useProtection, type Active, type Copy, type Inspection } from './state.ts';
export { receipt } from './index.ts';

const chunk = 192 * 1024;
const phase = () => useProtection.getState().phase;
export const enabled = () => phase() === 'updating' || phase() === 'ready';
let latest: Active | undefined;
let writing: Promise<void> | undefined;
type GetFiles = (row: Active, ids: string[]) => Promise<FileSet>;

export async function inspect(row?: Active) {
  try {
    const status = await call<Inspection>('copy.status', { present: !!row });
    const { damaged, disabled, copy } = status;
    useProtection.setState({
      phase: disabled ? 'off' : damaged ? 'damaged' : 'ready',
      copy,
      progress: undefined,
    });
    return needsChoice(row, status);
  } catch {
    useProtection.setState({ phase: 'failed' });
    // A working library can still save to IDB. An empty one must not be
    // populated until the phone has had a chance to look for an older copy.
    return !row;
  }
}

function checkActive() {
  if (!enabled()) throw Error('副本更新已停止。');
}

// Resolve all missing blobs against a single IDB revision. A different file
// can keep the same attachment id and size after a full package restore.
async function publish(row: Active, read: GetFiles) {
  // A malformed update should never displace the last restorable snapshot.
  parsePhoneSnapshot(row.workspace);
  const refs = entries(row);
  const id = row.receipt!.id,
    base = useProtection.getState().copy?.id || '';
  const meta = new Blob([JSON.stringify(row)]);
  try {
    await call('copy.begin', {
      id,
      base,
      revision: row.revision,
      lessons: row.workspace.lessons.length,
      count: refs.length,
    });
    const missing = new Set<string>();
    for (let start = 0; start < refs.length; start += 512) {
      checkActive();
      const items = refs.slice(start, start + 512).map(({ slot, desc }) => ({ slot, size: desc.size }));
      const result = await call<{ missing: string[] }>('copy.keep', { id, items });
      for (const slot of result.missing) missing.add(slot);
    }
    const added = refs.filter(({ slot }) => missing.has(slot));
    const blobs = added.length
      ? await read(
          row,
          added.map(({ desc }) => desc.id),
        )
      : new Map<string, Blob>();
    let done = 0;
    const total = added.reduce((n, { desc }) => n + desc.size, meta.size);
    async function send(slot: string, blob: Blob) {
      let offset = 0;
      do {
        checkActive();
        const part = blob.slice(offset, offset + chunk);
        const bytes = await encodeChunk(part);
        await call('copy.write', { id, slot, offset, size: blob.size, bytes }, 60000);
        done += part.size;
        offset += part.size;
        if (total > chunk && enabled()) useProtection.setState({ progress: done / total });
      } while (offset < blob.size);
    }
    await send(id, meta);
    for (const { slot, desc } of added) {
      const blob = blobs.get(desc.id);
      if (!blob || blob.size !== desc.size) throw Error('附件与课堂记录不一致。');
      await send(slot, blob);
    }
    checkActive();
    const copy = await call<Copy>('copy.publish', { id }, 60000);
    if (copy.id !== id || copy.revision !== row.revision) throw Error('副本未能完整保存。');
    useProtection.setState({ copy, progress: undefined });
  } catch (e) {
    await call('copy.cancel', { id }).catch(() => {});
    throw e;
  }
}

async function drain(get: GetFiles) {
  while (latest && enabled()) {
    const row = latest;
    latest = undefined;
    try {
      await publish(row, get);
    } catch {
      // A newer revision may have replaced the requested blobs while
      // opening the read transaction. Only retry against that newer row.
      if (!latest && enabled()) useProtection.setState({ phase: 'failed', progress: undefined });
    }
  }
}
export function queue(row: Active, get: GetFiles) {
  if (!enabled() || !row.receipt || row.receipt.id === useProtection.getState().copy?.id) return;
  latest = row;
  if (writing) return;
  useProtection.setState({ phase: 'updating', progress: undefined });
  writing = drain(get).finally(() => {
    writing = undefined;
    if (enabled() && latest) queue(latest, get);
    else if (enabled()) useProtection.setState({ phase: 'ready', progress: undefined });
  });
}

export async function switchCopy(on: boolean) {
  if (phase() === 'changing') throw Error('正在切换本机副本，请稍等。');
  useProtection.setState({ phase: 'changing', progress: undefined });
  latest = undefined;
  await writing;
  try {
    await call(on ? 'copy.enable' : 'copy.disable', {}, 60000);
    useProtection.setState({ phase: on ? 'ready' : 'off', copy: undefined });
  } catch {
    useProtection.setState({ phase: 'failed' });
    throw Error('操作未完成，请重新检查本机副本。');
  }
}

export async function recoverCopy(
  copy: Copy,
  progress: (n: number) => void,
  signal: AbortSignal,
  compare?: (id: string, blob: Blob) => Promise<boolean>,
) {
  let done = 0;
  async function read(slot: string, size: number, type = '') {
    let offset = 0;
    const parts: Blob[] = [];
    do {
      signal.throwIfAborted();
      const packet = await call<{ bytes: string }>(
        'copy.read',
        { id: copy.id, slot, size, offset },
        60000,
        signal,
      );
      const raw = atob(packet.bytes);
      if (raw.length !== Math.min(size - offset, chunk)) throw Error('副本内容不完整。');
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      parts.push(new Blob([bytes]));
      offset += raw.length;
      done += raw.length;
      progress(done / copy.bytes);
    } while (offset < size);
    return new Blob(parts, { type });
  }
  try {
    const index = await read(copy.id, copy.index);
    const { row, workspace, refs } = parseIndex(await index.text(), copy);
    const files: FileSet = new Map();
    for (const { slot, desc } of refs) {
      const blob = await read(slot, desc.size, desc.type);
      if (!compare || !(await compare(desc.id, blob))) files.set(desc.id, blob);
    }
    signal.throwIfAborted();
    return { row, workspace, files };
  } catch (error) {
    await call('copy.cancel', { id: copy.id }).catch(() => {});
    throw error;
  }
}
