import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { produce } from 'immer';
import { create } from 'zustand';
import {
  blank,
  findLesson,
  openStored,
  storedWorkspace,
  type Workspace,
  type Lesson,
  type FileSet,
} from './model.ts';
import { examples } from './seed.ts';
import { durableBlob } from './durable.ts';
import { hasRecovery, isAndroid } from './native.ts';
import { acquireCapture, releaseCapture } from './captureLock.ts';
import { useProtection, type Active } from '../recovery/state.ts';

interface StudyDB extends DBSchema {
  meta: { key: string; value: Active };
  files: { key: string; value: Blob };
  take: { key: [string, number]; value: Blob };
}
type Save =
  | 'opening'
  | 'elsewhere'
  | 'confirmCapture'
  | 'idle'
  | 'saving'
  | 'failed'
  | 'conflict'
  | 'broken'
  | 'recover';
type State = { data: Workspace; save: Save; problem: string };
export const useSpace = create<State>(() => ({ data: blank(), save: 'opening', problem: '' }));
export const data = () => useSpace.getState().data;
export const useData = () => useSpace((s) => s.data);
export const getLesson = (id: string) => findLesson(data(), id);
const report = (save: Save, problem = '') => useSpace.setState({ save, problem });
let db: IDBPDatabase<StudyDB>;
let revision = 0;
let phone: typeof import('../recovery/phone.ts') | undefined;
let current: Active | undefined;
let serial = 0;
let committed = 0;
let writer: Promise<void> | null = null;
// Consolidate writes while a large audio file is being saved. Deleted files and
// new metadata commit in a single IDB transaction, never in alternating steps.
const changes = new Map<string, Blob | null>();
function rowFor(snapshot: Workspace, changed: Iterable<string>, number = revision + 1) {
  const workspace = storedWorkspace(snapshot);
  const row: Active = { revision: number, workspace };
  if (phone?.enabled()) row.receipt = phone.receipt(workspace, current?.receipt, new Set(changed));
  return row;
}
async function copyFiles(row: Active, ids: string[]): Promise<FileSet> {
  const tx = db.transaction(['meta', 'files']);
  const [stored, blobs] = await Promise.all([
    tx.objectStore('meta').get('active'),
    Promise.all(ids.map((id) => tx.objectStore('files').get(id))),
    tx.done,
  ]);
  if (stored?.receipt?.id !== row.receipt?.id || blobs.some((b) => !b)) throw Error('附件已变更。');
  return new Map(ids.map((id, i) => [id, blobs[i]!]));
}
function saved(row: Active) {
  current = row;
  revision = row.revision;
  phone?.queue(row, copyFiles);
}
let confirmClosed: (() => void) | undefined;
export function confirmCaptureClosed() {
  confirmClosed?.();
  confirmClosed = undefined;
}
async function readAtStartup() {
  const read = () => db.get('meta', 'active');
  const first = await read();
  if (isAndroid || first?.workspace.pending?.platform !== 'web') return first;
  let owner = await acquireCapture();
  if (owner === 'busy') {
    report('elsewhere');
    owner = await acquireCapture(true);
  }
  // Never recover from the snapshot that led us here. A live owner may
  // have saved, discarded, or been replaced while we waited for the lock.
  let row = await read();
  while (row?.workspace.pending?.platform === 'web') {
    if (owner === 'acquired' && row.workspace.pending.guarded) return row;
    const id = row.workspace.pending.id;
    await new Promise<void>((resolve) => {
      confirmClosed = resolve;
      report('confirmCapture');
    });
    row = await read();
    if (row?.workspace.pending?.id === id) return row;
  }
  releaseCapture();
  return row;
}
export async function startVault() {
  try {
    db = await openDB<StudyDB>('MindGap.Studio', 1, {
      upgrade(d) {
        for (const s of ['meta', 'files', 'take'] as const)
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
      },
    });
    const stored = await readAtStartup();
    current = stored;
    revision = stored?.revision ?? 0;
    if (hasRecovery) {
      phone = await import('../recovery/phone.ts');
      if (await phone.inspect(stored)) {
        report('recover');
        return;
      }
    }
    useSpace.setState({ data: stored ? openStored(stored.workspace) : examples(), save: 'idle' });
    if (!stored || (phone?.enabled() && !stored.receipt)) {
      serial++;
      await flush();
    } else phone?.queue(stored, copyFiles);
  } catch (e) {
    releaseCapture();
    if (hasRecovery && !phone) {
      // IDB itself may not open. Keep the independent copy accessible for
      // encrypted export and avoid issuing any writes to the damaged store.
      await import('../recovery/phone.ts').then((module) => module.inspect()).catch(() => {});
    }
    report('broken', e instanceof Error ? e.message : '请检查本地数据库权限。');
  }
}
const sameRevision = (prior?: Active) =>
  (prior?.revision ?? 0) === revision && prior?.receipt?.id === current?.receipt?.id;

// Check the revision and enqueue the entire update in one transaction.
// A synchronous error in a later put() does NOT cancel earlier requests.
// Abort before yielding, then drain all outstanding requests (including
// tx.done) so the UI can safely offer a retry against the unchanged DB.
async function commitLibrary(batch: {
  check: (prior?: Active) => boolean;
  row?: Active;
  files?: Iterable<readonly [string, Blob | null]>;
  remove?: string[];
  clear?: boolean;
  durability?: IDBTransactionDurability;
}) {
  const tx = db.transaction(['meta', 'files'], 'readwrite', { durability: batch.durability ?? 'strict' });
  const pending: Promise<unknown>[] = [tx.done];
  try {
    const meta = tx.objectStore('meta');
    const prior = await meta.get('active');
    if (!batch.check(prior)) {
      await tx.done;
      return false;
    }
    const files = tx.objectStore('files');
    if (batch.clear) pending.push(files.clear());
    for (const [id, blob] of batch.files ?? []) {
      pending.push(blob ? files.put(blob, id) : files.delete(id));
    }
    for (const id of batch.remove ?? []) pending.push(files.delete(id));
    if (batch.row) pending.push(meta.put(batch.row, 'active'));
    await Promise.all(pending);
    return true;
  } catch (e) {
    try {
      tx.abort();
    } catch {
      /* already aborted */
    }
    await Promise.allSettled(pending);
    throw e;
  }
}
async function writeQueue() {
  while (committed < serial) {
    const until = serial,
      snapshot = data(),
      batch = new Map(changes);
    const stored = await Promise.all(
      [...batch].map(async ([id, file]) => [id, file ? await durableBlob(file) : null] as const),
    );
    const next = rowFor(snapshot, batch.keys());
    const written = await commitLibrary({
      check: sameRevision,
      row: next,
      files: stored,
      durability: batch.size || phone ? 'strict' : 'default',
    });
    if (!written) {
      report('conflict', '另一个窗口已保存新内容。请先导出本窗口的资料，再重新打开知隙。');
      return;
    }
    committed = until;
    saved(next);
    for (const [id, value] of batch) if (changes.get(id) === value) changes.delete(id);
  }
}
function saveSoon() {
  if (writer || useSpace.getState().save === 'conflict') return;
  report('saving', useSpace.getState().save === 'failed' ? '正在重试保存…' : '');
  writer = Promise.resolve()
    .then(writeQueue)
    .then(() => {
      if (useSpace.getState().save === 'saving') report('idle');
    })
    .catch((e) => {
      const reason =
        e?.name === 'QuotaExceededError'
          ? '剩余存储不足。请导出资料并释放空间。'
          : '请检查存储权限和剩余空间。';
      report('failed', '尚未保存。' + reason);
    })
    .finally(() => {
      writer = null;
      if (committed < serial && useSpace.getState().save === 'idle') saveSoon();
    });
}
export async function flush() {
  if (committed < serial && !writer) saveSoon();
  while (writer) await writer;
  if (committed < serial) throw Error(useSpace.getState().problem);
}
// A second window can finish a write while this window still has a clean
// in-memory view. Detect it before publishing that view to another device.
export async function confirmCurrentWorkspace(expected: Workspace, purpose = '同步内容') {
  await flush();
  const stored = await db.get('meta', 'active');
  if (!sameRevision(stored)) throw Error('另一个窗口已保存新的学习资料。请先刷新，再核对' + purpose + '。');
  if (expected !== data() || useSpace.getState().save !== 'idle')
    throw Error('本机资料刚刚改变，请重新核对' + purpose + '。');
}
export function update(recipe: (value: Workspace) => void, put: FileSet = new Map(), remove: string[] = []) {
  const view = useSpace.getState();
  if (replacing) throw Error('正在接收学习包，请稍等。');
  if (['conflict', 'broken', 'opening', 'elsewhere', 'confirmCapture', 'recover'].includes(view.save))
    throw Error(view.problem || '资料库尚未打开。');
  const next = produce(view.data, (d) => {
    recipe(d);
  });
  if (next === view.data && !put.size && !remove.length) return;
  for (const id of remove) changes.set(id, null);
  for (const [id, blob] of put) changes.set(id, blob);
  serial++;
  useSpace.setState({ data: next });
  saveSoon();
}
// Imports are staged separately: a failed restore must never replace the
// visible workspace or strand a half merged version in the next write.
export async function replaceWorkspace(
  expected: Workspace,
  next: Workspace,
  files: FileSet,
  remove: string[],
) {
  await flush();
  if (data() !== expected || useSpace.getState().save !== 'idle')
    throw Error('资料在预览期间有更新，请重新选择学习包。');
  replacing = true;
  report('saving');
  try {
    const stored = await Promise.all(
      [...files].map(async ([id, file]) => [id, await durableBlob(file)] as const),
    );
    const row = rowFor(next, files.keys());
    const written = await commitLibrary({
      check: (prior) => sameRevision(prior) && data() === expected,
      row,
      files: stored,
      remove,
    });
    if (!written) throw Error('本地资料有其他更改，已取消接收。');
    saved(row);
    useSpace.setState({ data: next, save: 'idle' });
  } catch (e) {
    report('idle');
    if (e instanceof DOMException) throw Error('写入失败，请确认本机剩余空间。原资料已保留。');
    throw e;
  } finally {
    replacing = false;
  }
}
let replacing = false;
export async function manageCopy(action: 'enable' | 'disable' | 'retry') {
  if (!phone) return;
  if (action === 'disable') return phone.switchCopy(false);
  await flush();
  if (useSpace.getState().save !== 'idle') throw Error('请先保存课堂资料。');
  if (action === 'enable') await phone.switchCopy(true);
  else if (await phone.inspect(current)) {
    report('recover');
    return;
  }
  if (!phone.enabled()) return;
  if (current?.receipt) phone.queue(current, copyFiles);
  else {
    serial++;
    await flush();
  }
}
export const priorLessons = () => current?.workspace.lessons.length;
export function previousWorkspace() {
  if (!current || useSpace.getState().save !== 'recover') throw Error('没有可导出的原资料库。');
  return openStored(current.workspace);
}
// An empty patch just checks that a review is still current. A repair never
// writes metadata, increments progress or replaces other files.
export async function matchCopy(checked: Active, patch?: FileSet) {
  await flush();
  const { copy, phase } = useProtection.getState();
  const changed = '课堂资料已改变，请重新核验。';
  if (
    !copy ||
    phase !== 'ready' ||
    checked.receipt?.id !== copy.id ||
    current?.receipt?.id !== copy.id ||
    useSpace.getState().save !== 'idle'
  )
    throw Error(changed);
  if (!patch) {
    if (JSON.stringify(await db.get('meta', 'active')) !== JSON.stringify(checked)) throw Error(changed);
    return;
  }
  try {
    const written = await commitLibrary({
      check: (prior) =>
        JSON.stringify(prior) === JSON.stringify(checked) && useSpace.getState().save === 'idle',
      files: patch,
    });
    if (!written) throw Error(changed);
  } catch (e) {
    if (e instanceof DOMException) throw Error('未能写入附件，原文件未更改。请检查手机空间后重试。');
    throw e;
  }
}
export type RecoveryChoice = 'local' | 'keep' | 'new' | { workspace: Workspace; files: FileSet };
// Only the isolated recovery screen can commit here. Never overwrite a row
// that appeared during preview, or expose partially decoded files to React.
export async function resolveRecovery(
  choice: RecoveryChoice,
  progress: (n: number) => void,
  signal: AbortSignal,
) {
  if (!phone || replacing || useSpace.getState().save !== 'recover') throw Error('请重新打开资料库。');
  replacing = true;
  try {
    const copy = useProtection.getState().copy;
    let row: Active, next: Workspace, files: FileSet | undefined;
    if (choice === 'local') {
      if (!copy) throw Error('没有可用的本机副本。');
      const loaded = await phone.recoverCopy(copy, progress, signal);
      next = loaded.workspace;
      files = loaded.files;
      row = loaded.row;
    } else {
      if (choice === 'keep' && current) next = openStored(current.workspace);
      else if (choice === 'new' && !current) {
        next = blank();
        files = new Map();
      } else if (typeof choice === 'object') {
        next = choice.workspace;
        files = choice.files;
      } else throw Error('请重新核对要保留的课堂。');
      row = rowFor(next, files?.keys() || [], Math.max(revision, copy?.revision || 0) + 1);
    }
    signal.throwIfAborted();
    const restored = await commitLibrary({
      check: (prior) => {
        signal.throwIfAborted();
        return prior?.revision === current?.revision && sameRevision(prior);
      },
      row,
      files,
      clear: !!files,
    });
    if (!restored) throw Error('资料库有了变化，请重新打开后核对。');
    saved(row);
    useSpace.setState({ data: next, save: 'idle', problem: '' });
  } finally {
    replacing = false;
  }
}
export function change(id: string, fn: (value: Lesson) => void, files?: FileSet, remove?: string[]) {
  update(
    (s) => {
      const l = findLesson(s, id);
      fn(l);
      l.updated = Date.now();
    },
    files,
    remove,
  );
}
export function position(id: string, page: number, time: number) {
  update((s) => {
    const l = s.lessons.find((l) => l.id === id);
    if (!l) return;
    if (l.pos !== time || l.page !== page) {
      l.pos = time;
      l.page = page;
      l.updated = Date.now();
    }
  });
}
export async function readFile(id: string): Promise<Blob> {
  const b = changes.has(id) ? changes.get(id) : await db.get('files', id);
  if (!b) throw Error('未找到本机文件，原件可能已移除。请重新导入。');
  return b;
}
export async function originalFile(l: Lesson, id: string) {
  const desc = l.files.find((f) => f.id === id);
  if (!desc) throw Error('课件原件不存在。');
  const source = await readFile(id);
  if (source.size !== desc.size) throw Error('原件未能完整打开，请在「课堂文件」中重新关联。');
  return source instanceof File && source.name === desc.name
    ? source
    : new File([source], desc.name, { type: desc.type || source.type });
}
const chunkRange = (id: string) => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);
export const writeChunk = (id: string, n: number, b: Blob) => db.put('take', b, [id, n]);
export const eraseChunks = (id: string) => db.delete('take', chunkRange(id));
export const readChunks = (id: string) => db.getAll('take', chunkRange(id));
export async function indexedChunks(id: string) {
  const tx = db.transaction('take');
  const keys = chunkRange(id);
  const [indices, blobs] = await Promise.all([tx.store.getAllKeys(keys), tx.store.getAll(keys), tx.done]);
  return new Map(indices.map(([, index], i) => [index, blobs[i]]));
}
export async function storage() {
  const files = data().lessons.flatMap((x) => x.files);
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  return {
    count: files.length,
    total: files.reduce((a, b) => a + b.size, 0),
    quota: estimate?.quota,
    used: estimate?.usage,
  };
}
