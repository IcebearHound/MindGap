import { z } from 'zod';
import {
  parsePackage,
  storedWorkspace,
  type FileSet,
  type Workspace,
  type Attachment,
} from '../core/model.ts';
import type { Session } from './account.ts';
import { request, ServiceError } from './api.ts';
import { type Bytes, encode, fresh, join, open, seal, stringOf, utf8 } from './codec.ts';
import { attachments, same } from './reconcile.ts';

const unit = 524288 - 28;
const maxDirectory = 48 * 1024 * 1024;
const chunk = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
const ordered = z.array(chunk).max(2048);
const headSchema = z.object({
  revision: z.number().int().nonnegative(),
  blocks: ordered,
  size: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
});
export type Head = z.infer<typeof headSchema>;
const format = 'cn.mindgap.sync/1';
const manifest = z.object({
  format: z.literal(format),
  workspace: z.unknown(),
  stamp: z.number().int().nonnegative(),
  device: z.string().max(90),
  parts: z.array(z.object({ id: z.string().max(160), ids: ordered })),
});
type Journal = z.infer<typeof manifest> & { workspace: Workspace };
export type Remote = { head: Head; doc?: Journal };
type Meter = (n: number, s: string) => void;
export type Portal = {
  head: () => Promise<Head>;
  get: (id: string) => Promise<Bytes>;
  put: (id: string, data: Bytes) => Promise<unknown>;
  commit: (revision: number, blocks: string[]) => Promise<Head>;
};
export function portal(s: Session, signal: AbortSignal): Portal {
  const auth = { token: s.token, signal };
  const fetchHead = async (method: 'GET' | 'POST', body?: object) => {
    const raw = await request<unknown>(method === 'POST' ? '/commit' : '/head', { ...auth, method, body });
    const r = headSchema.safeParse(raw);
    if (!r.success || new Set(r.data.blocks).size !== r.data.blocks.length)
      throw Error('无法读取云端版本信息，请更新知隙后重试。');
    return r.data;
  };
  return {
    head: () => fetchHead('GET'),
    get: (id) => request('/blocks/' + id, { ...auth, binary: true, timeout: 45000 }),
    put: (id, data) => request('/blocks/' + id, { ...auth, method: 'PUT', body: data, timeout: 60000 }),
    commit: (revision, blocks) => fetchHead('POST', { revision, blocks }),
  };
}
const fileDomain = (id: string) => format + '/file/' + id;
const headerDomain = (revision: number, index: number, id: string) =>
  format + '/doc/' + revision + '/' + index + '/' + id;
const bad = () => Error('云端目录与附件不一致。已停止同步，保留本机原件。');
async function idFor(s: Session, piece: Bytes) {
  // Content identity is scoped to this account. It detects same-size replacements
  // and permits reuse of unchanged chunks without publishing raw file fingerprints.
  return encode(new Uint8Array(await crypto.subtle.sign('HMAC', s.index, piece)));
}
function filesIn(dir: Journal) {
  return [...new Set(dir.parts.flatMap((f) => f.ids))];
}
export async function readCloud(
  s: Session,
  api: Portal,
  signal: AbortSignal,
  progress: Meter = () => {},
  latest?: Head,
): Promise<Remote> {
  signal.throwIfAborted();
  const head = latest ?? (await api.head());
  if (!head.blocks.length) return { head };
  const parts: Bytes[] = [];
  let count = 1,
    size = 0;
  for (let i = 0; i < count; i++) {
    signal.throwIfAborted();
    progress((i + 0.25) / count, '解密云端目录');
    const id = head.blocks[i];
    const raw = await open(s.key, await api.get(id), headerDomain(head.revision, i, id));
    if (!i) {
      if (raw.length < 5) throw bad();
      count = new DataView(raw.buffer).getUint32(0);
      if (!count || count > head.blocks.length || count > Math.ceil((maxDirectory + 4) / unit)) throw bad();
    }
    parts.push(i ? raw : raw.subarray(4));
    size += parts.at(-1)!.length;
    if (size > maxDirectory) throw bad();
  }
  const value = manifest.safeParse(JSON.parse(stringOf(join(...parts))));
  if (!value.success) throw bad();
  const doc = { ...value.data, workspace: parsePackage(value.data.workspace) };
  const files = attachments(doc.workspace);
  if (
    !same(filesIn(doc), head.blocks.slice(count)) ||
    files.length !== doc.parts.length ||
    files.some((f, i) => f.id !== doc.parts[i].id || Math.ceil(f.size / unit) !== doc.parts[i].ids.length)
  )
    throw bad();
  return { head, doc };
}
function header(s: Journal) {
  const bytes = utf8(JSON.stringify({ ...s, workspace: storedWorkspace(s.workspace) }));
  if (bytes.length > maxDirectory) throw Error('学习记录超过云端目录限制，请按节导出学习包。');
  const list: Bytes[] = [];
  const raw = join(new Uint8Array(4), bytes);
  new DataView(raw.buffer).setUint32(0, Math.ceil(raw.length / unit));
  for (let offset = 0; offset < raw.length; offset += unit) list.push(raw.subarray(offset, offset + unit));
  return list;
}
async function batches<T>(items: T[], job: (a: T, i: number) => Promise<void>, limit = 3) {
  let failed: unknown;
  let next = 0;
  async function runner() {
    while (next < items.length && !failed) {
      const i = next++;
      try {
        await job(items[i], i);
      } catch (e) {
        failed = e || bad();
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => runner()));
  if (failed) throw failed;
}
export type SyncPlan = {
  expected: Workspace;
  desired: Workspace;
  // Paused lessons stay different on the two devices. Keep the authenticated
  // remote block references; never open, transfer or remove their local files.
  paused?: ReadonlySet<string>;
  remote: Remote;
  session: Session;
  api: Portal;
  signal: AbortSignal;
  device: string;
  getLocal: (id: string) => Promise<Blob>;
  beforeCommit: () => Promise<void>;
  progress: Meter;
};
export async function applySync(p: SyncPlan) {
  const { expected, remote, progress, session: s, signal, api } = p;
  const desired = parsePackage(p.desired);
  const paused = p.paused ?? new Set<string>();
  const kept = desired.lessons.filter((l) => paused.has(l.id));
  if (!same(kept, remote.doc?.workspace.lessons.filter((l) => paused.has(l.id)) ?? [])) throw bad();
  const retained = new Set(kept.flatMap((l) => l.files.map((f) => f.id)));
  const local = new Map(
    expected.lessons
      .filter((l) => !paused.has(l.id))
      .flatMap((l) => l.files)
      .map((f) => [f.id, f]),
  );
  if ([...retained].some((id) => local.has(id))) throw bad();
  const remoteItems = new Map(remote.doc?.parts.map((t) => [t.id, t.ids]) || []);
  const known = new Map(
    attachments(remote.doc?.workspace ?? { ...desired, lessons: [] }).map((f) => [f.id, f]),
  );
  const all = attachments(desired);
  const downloads = new Map<string, Attachment>();
  const removed = new Set(local.keys());
  const uploads = new Map<string, Blob>();
  const existing = new Set(remote.head.blocks);
  const journal: Journal = { format, workspace: desired, device: p.device, parts: [], stamp: Date.now() };
  let total = 0,
    visited = 0;
  for (const f of all) total += f.size;
  if (total > remote.head.limit) throw Error('附件总量超过云端容量。点「选择课堂」暂停大课，或用同网直传。');
  const byteSizes = new Map<string, number>();
  for (const f of all) {
    signal.throwIfAborted();
    const remoteIds = remoteItems.get(f.id);
    let blob: Blob | undefined;
    if (local.has(f.id))
      try {
        blob = await p.getLocal(f.id);
      } catch (e) {
        if (!remoteIds) throw e;
      }
    let ids: string[] = [];
    if (retained.has(f.id)) {
      if (!remoteIds) throw bad();
      ids = remoteIds;
    } else if (blob && blob.size === f.size) {
      for (let offset = 0; offset < f.size; offset += unit) {
        signal.throwIfAborted();
        progress((0.2 * (visited + offset)) / Math.max(1, total), '核对原件 · ' + f.name);
        const part = blob.slice(offset, offset + unit);
        const id = await idFor(s, new Uint8Array(await part.arrayBuffer()));
        if (!existing.has(id) && !uploads.has(id)) uploads.set(id, part);
        ids.push(id);
      }
      if (remoteIds && !same(ids, remoteIds)) {
        throw Error('「' + f.name + '」在两台设备上内容不同，无法直接替换。请先将两份原件分别存入课堂文件。');
      }
    } else {
      if (!remoteIds || known.get(f.id)?.size !== f.size)
        throw Error('未找到完整的「' + f.name + '」，请先重新关联原件。');
      ids = remoteIds;
      downloads.set(f.id, f);
    }
    ids.forEach((id, i) => byteSizes.set(id, Math.min(unit, f.size - unit * i) + 28));
    journal.parts.push({ id: f.id, ids });
    removed.delete(f.id);
    visited += f.size;
  }
  const chunks = filesIn(journal);
  const directory = header(journal);
  const projected =
    directory.reduce((a, b) => a + b.length + 28, 0) + [...byteSizes.values()].reduce((a, b) => a + b, 0);
  if (projected > remote.head.limit || chunks.length + directory.length > 2048)
    throw Error('加密后超出云端容量或附件数量上限。点「选择课堂」暂停大课，或用同网直传。');
  let done = 0;
  const steps = Math.max(
    1,
    [...downloads.keys()].reduce((n, f) => n + remoteItems.get(f)!.length, 0) +
      uploads.size +
      directory.length,
  );
  const report = (msg: string) => progress(0.2 + (0.72 * ++done) / steps, msg);
  const files: FileSet = new Map();
  for (const f of downloads.values()) {
    const parts: Blob[] = [];
    await batches(remoteItems.get(f.id)!, async (id, i) => {
      signal.throwIfAborted();
      const bytes = await open(s.key, await api.get(id), fileDomain(id));
      if (bytes.length !== Math.min(f.size - unit * i, unit) || (await idFor(s, bytes)) !== id) throw bad();
      parts[i] = new Blob([bytes]);
      report('接收并校验 · ' + f.name);
    });
    files.set(f.id, new Blob(parts, { type: f.type }));
  }
  const changed = !same(remote.doc?.workspace, desired);
  if (changed) {
    await batches([...uploads], async ([id, piece]) => {
      signal.throwIfAborted();
      const clear = new Uint8Array(await piece.arrayBuffer());
      const box = await seal(s.key, clear, fileDomain(id));
      try {
        await api.put(id, box);
      } catch (e) {
        // A previous interrupted upload may have staged this same content with a different IV.
        if (!(e instanceof ServiceError) || e.status !== 409) throw e;
        const orphan = await open(s.key, await api.get(id), fileDomain(id));
        if ((await idFor(s, orphan)) !== id) throw bad();
      }
      report('上传新附件 · ' + done + ' / ' + steps);
    });
  }
  const headerIds: string[] = [];
  if (changed)
    await batches(directory, async (piece, i) => {
      signal.throwIfAborted();
      const id = encode(fresh());
      await api.put(id, await seal(s.key, piece, headerDomain(remote.head.revision + 1, i, id)));
      headerIds[i] = id;
      report('保存加密目录');
    });
  signal.throwIfAborted();
  progress(0.95, '确认版本并写入本机');
  await p.beforeCommit();
  signal.throwIfAborted();
  const head = changed ? await api.commit(remote.head.revision, [...headerIds, ...chunks]) : await api.head();
  if (
    head.revision !== remote.head.revision + Number(changed) ||
    !same(head.blocks, changed ? [...headerIds, ...chunks] : remote.head.blocks)
  )
    throw Error('另一端刚刚完成同步，请重新核对。');
  return {
    files,
    remove: [...removed],
    workspace: desired,
    head,
    uploaded: uploads.size,
    downloaded: downloads.size,
  };
}
