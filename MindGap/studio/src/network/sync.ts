import { create } from 'zustand';
import { openDB } from 'idb';
import { useSpace, flush, readFile, data, replaceWorkspace } from '../core/vault.ts';
import { isBusy, pause, player, clearPlayer } from '../core/media.ts';
import { ui } from '../core/navigation.ts';
import { examples } from '../core/seed.ts';
import { parsePackage, type Workspace } from '../core/model.ts';
import { label } from '../core/native.ts';
import { type Session, invalidate } from './account.ts';
import { endpoint, ServiceError } from './api.ts';
import { open, seal, stringOf, utf8, type Bytes } from './codec.ts';
import { readCloud, applySync, portal, type Remote } from './remote.ts';
import { onDevice, portable, same, reconcile } from './reconcile.ts';

type Receipt = { at: number; revision: number; size: number; limit: number };
type LoginState = {
  session?: Session;
  remember: boolean;
  auto: boolean;
  receipt?: Receipt;
  busy: boolean;
  notice: string;
  problem: string;
};
type Cached = { auto: boolean; site: string; session: Session };
type SealedBase = { box: Bytes; receipt: Receipt };
type Base = { state: Workspace; receipt: Receipt };
let baseline: Base | undefined,
  controller: AbortController | undefined,
  loaded = false;
const memory = () =>
  openDB('MindGap.Link', 1, {
    upgrade(db) {
      db.createObjectStore('link');
    },
  });
const db = memory();
void db.catch(() => {});
export const useCloud = create<LoginState>(() => ({
  remember: false,
  auto: false,
  busy: false,
  notice: '',
  problem: '',
}));
const set = useCloud.setState;
const state = useCloud.getState;
let lastPull = 0,
  lastEdit = 0,
  nextRetry = 0,
  retries = 0;
function resetRetry() {
  nextRetry = 0;
  retries = 0;
}
const context = (s: Session) => 'MG/cloud memory/1/' + endpoint + '/' + s.tag;
export async function restoreAccount() {
  if (loaded) return;
  loaded = true;
  try {
    const box = await db;
    const saved: Cached | undefined = await box.get('link', 'login');
    if (state().session || !saved || saved.site !== endpoint) return;
    if (saved.session.expires <= Date.now()) {
      await box.delete('link', 'login');
      set({ problem: '上次登录已过期，请使用账号密钥登录。' });
      return;
    }
    let auto = saved.auto;
    const base = await loadBase(saved.session);
    if (!base) auto = false;
    if (!state().session) {
      baseline = base;
      set({ session: saved.session, remember: true, auto, receipt: base?.receipt });
    }
  } catch {
    set({ problem: '未能读取设备登录信息。你仍可重新登录。' });
  }
}
async function loadBase(s: Session): Promise<Base | undefined> {
  try {
    const stored: SealedBase | undefined = await (await db).get('link', 'base');
    if (!stored) return;
    const clear = await open(s.key, stored.box, context(s) + '/' + stored.receipt.revision);
    return { state: parsePackage(JSON.parse(stringOf(clear))), receipt: stored.receipt };
  } catch {
    return;
  }
}
async function persistLogin() {
  const { session, remember, auto } = state();
  const store = await db;
  if (!remember || !session) {
    await store.delete('link', 'login');
    return;
  }
  await store.put('link', { auto, site: endpoint, session } satisfies Cached, 'login');
}
export async function setAccount(s: Session, remember: boolean) {
  if (state().session) throw Error('请先退出当前账号。');
  baseline = await loadBase(s);
  resetRetry();
  set({ session: s, auto: false, receipt: baseline?.receipt, remember, notice: '', problem: '' });
  try {
    await persistLogin();
  } catch {
    set({ remember: false, problem: '此设备无法保留登录，本次仅在打开期间有效。' });
  }
}
export async function disconnectAccount(mode: 'logout' | 'revoke' | 'delete' | 'forget', key?: string) {
  const { session, busy } = state();
  if (busy) throw Error('请等同步结束。');
  if (!session) return;
  if (mode !== 'forget') await invalidate(session, mode, key);
  const storage = await db;
  const tx = storage.transaction('link', 'readwrite');
  await Promise.all([tx.store.delete('login'), tx.store.delete('base'), tx.done]);
  baseline = undefined;
  set({ session: undefined, auto: false, remember: false, receipt: undefined, notice: '', problem: '' });
}
export async function automate(value: boolean) {
  if (value && (!state().session || !baseline)) throw Error('请先手动完成一次同步。');
  resetRetry();
  set({ auto: value, problem: '' });
  lastPull = Date.now();
  try {
    await persistLogin();
  } catch {
    set({ auto: false });
    throw Error('未能保存自动同步设置。');
  }
}
function check() {
  if (isBusy() || data().pending) throw Error('请先结束并保存课堂录音。');
  if (useSpace.getState().save !== 'idle') throw Error('请等本机保存完成再试。');
}
class NoLongerIdle extends Error {}
type Progress = (fraction: number, title: string) => void;
export type Preview = {
  original: Workspace;
  local: Workspace;
  remote: Remote;
  base?: Workspace;
  session: Session;
  received: number;
  pristine?: boolean;
};
async function protect<T>(signal: AbortSignal, job: (signal: AbortSignal) => Promise<T>) {
  if (state().busy) throw Error('已有同步任务在进行。');
  const ctrl = new AbortController();
  controller = ctrl;
  const stop = () => ctrl.abort();
  signal.throwIfAborted();
  signal.addEventListener('abort', stop, { once: true });
  set({ busy: true, notice: '', problem: '' });
  try {
    const result = await job(ctrl.signal);
    return result;
  } catch (error) {
    if (error instanceof ServiceError && error.status === 401) {
      await db.then((store) => store.delete('link', 'login')).catch(() => {});
      baseline = undefined;
      set({ auto: false, session: undefined, remember: false, receipt: undefined });
    }
    if (!ctrl.signal.aborted && !(error instanceof NoLongerIdle))
      set({ problem: error instanceof Error ? error.message : '未完成同步。' });
    throw error;
  } finally {
    signal.removeEventListener('abort', stop);
    controller = undefined;
    set({ busy: false });
  }
}
export const cancelSync = () => controller?.abort();
export function pristine(w: Workspace) {
  const sql = w.lessons.find((l) => l.id === 'demo-sql');
  return (
    !!sql &&
    w.lessons.length === 3 &&
    w.events.length === 6 &&
    !w.journals.length &&
    same(w, portable(examples(sql.date)))
  );
}
export function peek(progress: Progress, signal: AbortSignal, automatic = false) {
  return protect(signal, async (current) => {
    const { session } = state();
    if (!session) throw Error('请先登录。');
    if (!automatic) {
      resetRetry();
      pause();
    }
    await flush();
    check();
    const original = data();
    const local = portable(original);
    const api = portal(session, current);
    const head = await api.head();
    const unchanged =
      automatic && baseline && head.revision === baseline.receipt.revision && same(local, baseline.state);
    const remote: Remote = unchanged ? { head } : await readCloud(session, api, current, progress, head);
    if (baseline && remote.head.revision < baseline.receipt.revision)
      throw Error('云端版本早于已同步的记录。请检查当前账号。');
    lastPull = Date.now();
    const untouched = !baseline && !!remote.doc && pristine(local);
    return {
      original,
      local,
      remote,
      base: baseline?.state ?? (untouched ? local : undefined),
      pristine: untouched,
      session,
      received: Date.now(),
    } as Preview;
  });
}
export function perform(
  view: Preview,
  desired: Workspace,
  progress: Progress,
  signal: AbortSignal,
  automatic = false,
) {
  return protect(signal, async (current) => {
    const s = view.session;
    async function stable() {
      if (automatic && (!state().auto || !canRun() || view.original !== data())) throw new NoLongerIdle();
      if (state().session !== s) throw Error('使用环境已变化，请在资料接力页核对。');
      await flush();
      check();
      if (view.original !== data()) throw Error('本机资料刚刚改变。请再同步一次，新的记录不会丢失。');
    }
    await stable();
    const chosen = portable(desired);
    const result = await applySync({
      expected: view.local,
      desired: chosen,
      remote: view.remote,
      session: s,
      api: portal(s, current),
      signal: current,
      device: label,
      progress,
      beforeCommit: stable,
      getLocal: readFile,
    });
    await stable();
    const { files, remove, head } = result;
    const changed = !same(view.local, chosen);
    if (changed || files.size || remove.length) {
      await replaceWorkspace(view.original, onDevice(chosen, view.original), files, remove);
      clearPlayer();
    }
    const receipt = { at: Date.now(), revision: head.revision, size: head.size, limit: head.limit };
    baseline = { state: chosen, receipt };
    const message =
      !changed && head.revision === view.remote.head.revision && !files.size
        ? '两端资料已一致'
        : '同步完成 · 版本 ' + receipt.revision;
    resetRetry();
    set({ receipt, notice: message });
    try {
      const box = await seal(s.key, utf8(JSON.stringify(chosen)), context(s) + '/' + receipt.revision);
      await (await db).put('link', { receipt, box } satisfies SealedBase, 'base');
    } catch {
      set({ problem: '同步已完成，但无法留存版本记录。下次需手动核对。', auto: false });
    }
    lastPull = Date.now();
    return message;
  });
}
function canRun() {
  return (
    !data().pending &&
    !isBusy() &&
    !player().playing &&
    useSpace.getState().save === 'idle' &&
    document.visibilityState === 'visible' &&
    navigator.onLine &&
    !ui().layers.length &&
    ['today', 'library', 'transfer', 'prefs'].includes(ui().route.screen)
  );
}
let stalled = false;
async function refresh() {
  const { auto, busy, session, problem } = state();
  if (stalled || !auto || busy || !session || !baseline || !canRun()) return;
  const now = Date.now();
  if (problem && (!nextRetry || now < nextRetry)) return;
  if (!nextRetry && now - lastPull < 90000 && !(lastEdit > lastPull && now - lastEdit >= 10000)) return;
  stalled = true;
  const signal = new AbortController().signal;
  try {
    const preview = await peek(() => {}, signal, true);
    const { local, remote, base } = preview;
    if (!canRun() || preview.original !== data() || baseline?.state !== base) return;
    if (remote.head.revision === baseline.receipt.revision && same(base, local)) {
      resetRetry();
      return;
    }
    if (!remote.doc) throw Error('云端目录为空。请手动核对后继续。');
    const planned = reconcile(base, local, remote.doc.workspace);
    if (planned.pending || !planned.result) throw Error('两端改到了同一处。请先手动核对。');
    await perform(preview, planned.result, () => {}, signal, true);
  } catch (e) {
    if (!state().auto || state().session !== session) return;
    if (e instanceof NoLongerIdle) {
      lastPull = 0;
      return;
    }
    if (e instanceof ServiceError && [0, 408, 429, 500, 502, 503, 504].includes(e.status)) {
      const delay = Math.min(900, 30 * 2 ** Math.min(5, retries++));
      nextRetry = Date.now() + 1000 * delay;
      set({ problem: '网络或服务暂不可用。将于 ' + delay + ' 秒后空闲时重试。' });
    } else {
      resetRetry();
      set({ problem: e instanceof Error ? e.message : '未完成自动同步，请手动核对。' });
    }
  } finally {
    stalled = false;
  }
}
export function cloudEvents() {
  const listen = useSpace.subscribe((v, old) => {
    if (v.data !== old.data) lastEdit = Date.now();
  });
  const handle = () => void refresh();
  const timer = setInterval(handle, 12000);
  document.addEventListener('visibilitychange', handle);
  window.addEventListener('online', handle);
  void restoreAccount().then(handle);
  return () => {
    listen();
    clearInterval(timer);
    document.removeEventListener('visibilitychange', handle);
    window.removeEventListener('online', handle);
  };
}
