import type { FileEntry } from '@zip.js/zip.js';
import {
  blank,
  defaults,
  isDemoAudio,
  parsePackage,
  storedWorkspace,
  uid,
  type Workspace,
  type FileSet,
  type Lesson,
  type Source,
} from './model.ts';
import { blocked, maxMasks } from '../occlusion/geometry.ts';
const archive = () => import('@zip.js/zip.js');

export type Progress = (value: number, title: string) => void;
const MAX = 1536 * 1024 * 1024;
const INDEX = 48 * 1024 * 1024;
const headers = 'notebook.json';
const storageKey = (key: string) => 'data/' + key;
const format = 'cn.mindgap.study';
export function snapshot(w: Workspace, lesson?: string): Workspace {
  if (w.pending) throw Error('请先结束并保存当前课堂录音。');
  if (!lesson) return { ...w, prefs: { ...w.prefs, model: '', alert: false } };
  const found = w.lessons.find((x) => x.id === lesson);
  if (!found) throw Error('找不到待分享的课堂。');
  return {
    ...blank(),
    active: found.id,
    lessons: [found],
    events: w.events.filter((e) => e.lesson === found.id),
  };
}
export async function pack(
  w: Workspace,
  getFile: (key: string) => Promise<Blob>,
  password: string,
  onProgress: Progress,
  signal?: AbortSignal,
  scope: 'all' | 'lesson' = 'all',
) {
  parsePackage(w);
  const files = w.lessons.flatMap((x) => x.files);
  const bytes = files.reduce((a, b) => a + b.size, 0);
  if (bytes > MAX) throw Error('学习包超过 1.5 GB，请按单节课堂导出。');
  const body = JSON.stringify({ format, scope, workspace: storedWorkspace(w) });
  if (new Blob([body]).size > INDEX) throw Error('记录过多，请按单节课堂导出。');
  const options = password ? { password, encryptionStrength: 3 as const } : {};
  const { ZipWriter, BlobWriter, TextReader, BlobReader } = await archive();
  const zip = new ZipWriter(new BlobWriter('application/octet-stream'), {
    useWebWorkers: false,
    level: 0,
    ...options,
  });
  onProgress(0.02, '写入课件目录与学习进度');
  await zip.add(headers, new TextReader(body), { signal });
  let written = 0;
  for (const f of files) {
    signal?.throwIfAborted();
    const file = await getFile(f.id);
    if (file.size !== f.size) throw Error(f.name + ' 大小不符，请重新关联原件。');
    await zip.add(storageKey(f.id), new BlobReader(file), {
      signal,
      onprogress: (n) => onProgress(0.05 + (0.94 * (written + n)) / Math.max(1, bytes), '整理 ' + f.name),
    });
    written += f.size;
  }
  onProgress(1, '正在完成导出');
  return await zip.close();
}
export async function locked(file: File) {
  const { ZipReader, BlobReader } = await archive();
  const source = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  try {
    const first = (await source.getEntries()).find((e) => e.filename === headers);
    if (!first) throw Error('不是知隙学习包。');
    return !!first.encrypted;
  } catch {
    throw Error('无法读取学习包。请选择知隙导出的 .mgpack 文件。');
  } finally {
    await source.close();
  }
}
export async function unpack(file: File, password: string, onProgress: Progress, signal?: AbortSignal) {
  if (file.size > MAX + INDEX + 1024 * 1024) throw Error('此学习包过大，请在原设备按课堂导出。');
  const { ZipReader, BlobReader, TextWriter, BlobWriter } = await archive();
  const zip = new ZipReader(new BlobReader(file), {
    useWebWorkers: false,
    checkSignature: true,
    password: password || undefined,
  });
  try {
    const entries = await zip.getEntries({ signal });
    const items = new Map<string, FileEntry>();
    let total = 0;
    for (const entry of entries) {
      if (
        entry.directory ||
        items.has(entry.filename) ||
        (entry.filename !== headers && !/^data\/[-_a-zA-Z0-9]{1,160}$/.test(entry.filename))
      )
        throw Error('无效的学习包目录。');
      if (entry.compressionMethod !== 0) throw Error('不支持外部重新压缩的学习包。');
      total += entry.uncompressedSize;
      if (!Number.isSafeInteger(total) || total > MAX + INDEX) throw Error('学习包内容超过支持的大小。');
      items.set(entry.filename, entry);
    }
    const root = items.get(headers);
    if (!root || root.uncompressedSize > INDEX) throw Error('缺少学习包目录或目录过大。');
    const info = await root.getData(new TextWriter(), { signal }).catch(() => {
      throw Error(root.encrypted ? '口令不正确或学习包损坏。' : '无法读取学习记录。');
    });
    let value;
    try {
      value = JSON.parse(info);
    } catch {
      throw Error('无法读取学习记录。');
    }
    if (value.format !== format) throw Error('不是受支持的知隙学习包。');
    const incoming = parsePackage(value.workspace);
    const files: FileSet = new Map();
    let read = root.uncompressedSize;
    for (const desc of incoming.lessons.flatMap((x) => x.files)) {
      signal?.throwIfAborted();
      const item = items.get(storageKey(desc.id));
      if (!item || item.uncompressedSize !== desc.size || item.encrypted !== root.encrypted)
        throw Error('学习包中的文件缺失或大小不匹配。');
      const part = await item.getData(new BlobWriter(desc.type), {
        signal,
        onprogress: (bytes) => onProgress((read + bytes) / total, '读取 ' + desc.name),
      });
      if (part.size !== desc.size) throw Error('附件未能完整读取。');
      files.set(desc.id, part);
      read += desc.size;
    }
    if (items.size !== files.size + 1) throw Error('学习包存在未登记的附件。');
    return { incoming, files, scope: value.scope === 'all' ? ('all' as const) : ('lesson' as const) };
  } finally {
    await zip.close();
  }
}
export type Transfer = { incoming: Workspace; files: FileSet; scope?: 'all' | 'lesson' };
export type MergeMode = 'append' | 'copy' | 'restore';
export function remapCopy(pack: Transfer): Transfer {
  const incoming = structuredClone(pack.incoming);
  const files: FileSet = new Map();
  const ids = new Map<string, string>();
  function remap(id: string) {
    if (!ids.has(id)) ids.set(id, uid());
    return ids.get(id)!;
  }
  // A local copy can share a Source object between an excerpt, a turn
  // and a card. structuredClone preserves that alias, unlike a ZIP round-trip.
  const visited = new WeakSet<Source>();
  function reference(s: Source) {
    if (visited.has(s)) return;
    visited.add(s);
    s.lesson = remap(s.lesson);
    if (s.note) s.note = remap(s.note);
  }
  if (incoming.active) incoming.active = remap(incoming.active);
  for (const l of incoming.lessons) {
    l.id = remap(l.id);
    l.title = l.title.slice(0, 1950) + ' · 副本';
    if (l.deck) l.deck = remap(l.deck);
    for (const masks of Object.values(l.masks ?? {})) for (const m of masks) m.id = remap(m.id);
    if (l.audio && !isDemoAudio(l)) l.audio = remap(l.audio);
    for (const f of l.files) {
      const old = f.id;
      f.id = remap(old);
      files.set(f.id, pack.files.get(old)!);
    }
    for (const n of l.notes) {
      n.id = remap(n.id);
      if (n.file) n.file = remap(n.file);
      if (n.response) n.response.turn = remap(n.response.turn);
      n.refs?.forEach(reference);
    }
    for (const h of l.history) {
      h.id = remap(h.id);
      if (h.note) h.note = remap(h.note);
      if (h.parentId) h.parentId = remap(h.parentId);
      h.refs.forEach(reference);
    }
    for (const c of l.cards) {
      c.id = remap(c.id);
      if (c.note) c.note = remap(c.note);
      if (c.voice?.audio && !isDemoAudio({ ...l, audio: c.voice.audio }))
        c.voice = { ...c.voice, audio: remap(c.voice.audio) };
      c.basis?.refs.forEach(reference);
    }
    for (const a of l.attempts) {
      a.id = remap(a.id);
      a.card = remap(a.card);
    }
  }
  for (const e of incoming.events) {
    e.id = remap(e.id);
    if (e.lesson) e.lesson = remap(e.lesson);
    if (e.card) e.card = remap(e.card);
    if (e.series) e.series = remap(e.series);
  }
  return { incoming, files };
}
function appendOnly<T extends { id: string }>(local: T[], other: T[]) {
  const ids = new Set(local.map((x) => x.id));
  return local.concat(other.filter((x) => !ids.has(x.id)));
}
export function clashes(a: Lesson, b: Lesson) {
  if (a.audio && b.audio && (a.projection || b.projection)) {
    if (
      !a.projection ||
      !b.projection ||
      a.projection.length !== b.projection.length ||
      a.projection.some((r, i) => r.page !== b.projection![i].page || r.start !== b.projection![i].start)
    )
      return true;
  }
  return (
    a.slides.length !== b.slides.length ||
    a.deck !== b.deck ||
    !!(a.audio && b.audio && a.audio !== b.audio) ||
    a.slides.some((x, i) => x.title !== b.slides[i].title || x.text !== b.slides[i].text)
  );
}
export function combine(a: Lesson, b: Lesson): Lesson {
  if (clashes(a, b)) throw Error('两端课件或录音有变化，请改选“另存副本”。');
  const base =
    b.audio && !a.audio
      ? {
          ...a,
          audio: b.audio,
          peaks: b.peaks,
          duration: b.duration,
          anchors: b.anchors,
          projection: b.projection,
          cues: b.cues,
        }
      : a;
  const recent = b.updated > a.updated;
  const masks = { ...a.masks };
  for (const [page, items] of Object.entries(b.masks ?? {})) {
    const combined = appendOnly(masks[page] ?? [], items);
    if (combined.length > maxMasks || combined.some((m) => blocked(combined, m, m.id)))
      throw Error('第 ' + (+page + 1) + ' 页挖空区域有冲突，请选择“另存副本”。');
    masks[page] = combined;
  }
  const notes = appendOnly(base.notes, b.notes);
  if (notes.some((n) => n.time > base.duration)) throw Error('记录超出本地录音，请改选“另存副本”。');
  const attempts = appendOnly(base.attempts, b.attempts).sort((x, y) => x.answerAt - y.answerAt);
  const latestAttempt = new Map(attempts.map((a) => [a.card, a.id]));
  const remoteAttempts = new Set(b.attempts.map((a) => a.id));
  const localAttempts = new Set(a.attempts.map((a) => a.id));
  const remoteCards = new Map(b.cards.map((c) => [c.id, c]));
  const cards = appendOnly(base.cards, b.cards).map((c) => {
    const latest = latestAttempt.get(c.id);
    const remote = remoteCards.get(c.id);
    if (!remote || (latest && !remoteAttempts.has(latest))) return c;
    // Never let a return trip erase a peek made after the same last attempt.
    if (!latest || localAttempts.has(latest)) {
      const support =
        c.support === 'solution' || remote.support === 'solution'
          ? ('solution' as const)
          : c.support || remote.support;
      return support ? { ...c, support } : c;
    }
    return { ...c, due: remote.due, step: remote.step, support: remote.support };
  });
  const existingTerms = new Set(base.terms.map((t) => t.term));
  return {
    ...base,
    notes,
    attempts,
    cards,
    ...(Object.keys(masks).length ? { masks } : {}),
    page: recent ? b.page : a.page,
    pos: recent ? Math.min(base.duration, b.pos) : Math.min(base.duration, a.pos),
    files: appendOnly(base.files, b.files),
    history: appendOnly(base.history, b.history),
    terms: base.terms.concat(b.terms.filter((t) => !existingTerms.has(t.term))),
    cues: base.cues.length ? base.cues : b.cues,
    updated: Math.max(a.updated, b.updated),
  };
}
export function mergeWorkspace(w: Workspace, packet: Transfer, mode: MergeMode) {
  if (w.pending) throw Error('请先保存课堂录音，再接收资料。');
  const { incoming, files } = mode === 'copy' ? remapCopy(packet) : packet;
  const oldFiles = w.lessons.flatMap((l) => l.files.map((f) => f.id));
  const existing = new Set(oldFiles);
  if (mode === 'restore') {
    if (packet.scope !== 'all') throw Error('只可从完整备份恢复。');
    const newWorkspace = { ...incoming, prefs: { ...defaults, ...incoming.prefs, model: '', alert: false } };
    return { workspace: newWorkspace, files, remove: oldFiles.filter((id) => !files.has(id)) };
  }
  const target = appendOnly(w.lessons, incoming.lessons);
  const lessons = target.map((l) => {
    const other = incoming.lessons.find((x) => x.id === l.id);
    return other && other !== l ? combine(l, other) : l;
  });
  const incomingFiles: FileSet = new Map();
  for (const [k, blob] of files) if (!existing.has(k)) incomingFiles.set(k, blob);
  const workspace = {
    ...w,
    lessons,
    active: incoming.active || w.active,
    events: appendOnly(w.events, incoming.events),
  };
  parsePackage(workspace);
  return { workspace, files: incomingFiles, remove: [] as string[] };
}
