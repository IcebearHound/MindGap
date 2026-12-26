import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { produce } from 'immer';
import { create } from 'zustand';
import {
  blank,
  findLesson,
  openStored,
  storedWorkspace,
  type StoredWorkspace,
  type Workspace,
  type Lesson,
  type FileSet,
} from './model.ts';
import { examples } from './seed.ts';
import { durableBlob } from './durable.ts';

interface StudyDB extends DBSchema {
  meta: { key: string; value: { revision: number; workspace: StoredWorkspace } };
  files: { key: string; value: Blob };
  take: { key: [string, number]; value: Blob };
}
type Save = 'opening' | 'idle' | 'saving' | 'failed' | 'conflict' | 'broken';
type State = { data: Workspace; save: Save; problem: string };
export const useSpace = create<State>(() => ({ data: blank(), save: 'opening', problem: '' }));
export const data = () => useSpace.getState().data;
export const useData = () => useSpace((s) => s.data);
export const getLesson = (id: string) => findLesson(data(), id);
const report = (save: Save, problem = '') => useSpace.setState({ save, problem });
let db: IDBPDatabase<StudyDB>;
let revision = 0;
let serial = 0;
let committed = 0;
let writer: Promise<void> | null = null;
// Consolidate writes while a large audio file is being saved. Deleted files and
// new metadata commit in a single IDB transaction, never in alternating steps.
const changes = new Map<string, Blob | null>();
export async function startVault() {
  try {
    db = await openDB<StudyDB>('MindGap.Studio', 1, {
      upgrade(d) {
        for (const s of ['meta', 'files', 'take'] as const)
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
      },
    });
    const stored = await db.get('meta', 'active');
    revision = stored?.revision ?? 0;
    useSpace.setState({ data: stored ? openStored(stored.workspace) : examples(), save: 'idle' });
    if (!stored) {
      serial++;
      await flush();
    }
  } catch (e) {
    report('broken', e instanceof Error ? e.message : '请检查本地数据库权限。');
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
    const tx = db.transaction(['meta', 'files'], 'readwrite', {
      durability: batch.size ? 'strict' : 'default',
    });
    const old = await tx.objectStore('meta').get('active');
    if ((old?.revision ?? 0) !== revision) {
      await tx.done;
      report('conflict', '另一个窗口已保存新内容。请先导出本窗口的资料，再重新打开知隙。');
      return;
    }
    const files = tx.objectStore('files');
    const requests = stored.map(([id, value]) => (value ? files.put(value, id) : files.delete(id)));
    await Promise.all([
      ...requests,
      tx.objectStore('meta').put({ revision: revision + 1, workspace: storedWorkspace(snapshot) }, 'active'),
      tx.done,
    ]);
    committed = until;
    revision++;
    for (const [id, value] of batch) if (changes.get(id) === value) changes.delete(id);
  }
}
function saveSoon() {
  if (writer || useSpace.getState().save === 'conflict') return;
  report('saving');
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
export async function confirmCurrentWorkspace(expected: Workspace) {
  await flush();
  const stored = await db.get('meta', 'active');
  if ((stored?.revision ?? 0) !== revision)
    throw Error('另一个窗口已保存新的学习资料。请先刷新，再核对同步内容。');
  if (expected !== data() || useSpace.getState().save !== 'idle')
    throw Error('本机资料刚刚改变，请重新核对同步内容。');
}
export function update(recipe: (value: Workspace) => void, put: FileSet = new Map(), remove: string[] = []) {
  const view = useSpace.getState();
  if (replacing) throw Error('正在接收学习包，请稍等。');
  if (['conflict', 'broken', 'opening'].includes(view.save)) throw Error(view.problem || '资料库尚未打开。');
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
    const tx = db.transaction(['meta', 'files'], 'readwrite', { durability: 'strict' });
    const old = await tx.objectStore('meta').get('active');
    if ((old?.revision ?? 0) !== revision || data() !== expected) {
      await tx.done;
      throw Error('本地资料有其他更改，已取消接收。');
    }
    const store = tx.objectStore('files');
    const requests = stored.map(([id, blob]) => store.put(blob, id));
    await Promise.all([
      ...requests,
      ...remove.map((id) => store.delete(id)),
      tx.objectStore('meta').put({ revision: revision + 1, workspace: storedWorkspace(next) }, 'active'),
      tx.done,
    ]);
    revision++;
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
