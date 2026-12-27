import { create } from 'zustand';
import { openDB } from 'idb';
import { useSpace, readFile, data, replaceWorkspace, confirmCurrentWorkspace } from '../core/vault.ts';
import { isBusy, pause, player, clearPlayer } from '../core/media.ts';
import { ui } from '../core/navigation.ts';
import { examples } from '../core/seed.ts';
import { parsePackage, storedWorkspace, type Workspace } from '../core/model.ts';
import { label } from '../core/native.ts';
import { type Session, invalidate } from './account.ts';
import { endpoint, ServiceError } from './api.ts';
import { open, seal, stringOf, utf8, type Bytes } from './codec.ts';
import { readCloud, applySync, portal, type Remote } from './remote.ts';
import { onDevice, portable, same, reconcile } from './reconcile.ts';
import { classroomScope } from './scope.ts';
import {
  allLessons,
  selectionKey,
  readSelection,
  writeSelection,
  type Selection,
  type SelectionBox,
} from './scopePrefs.ts';

type Receipt = { at: number; revision: number; size: number; limit: number };
type LoginState = {
  session?: Session;
  remember: boolean;
  auto: boolean;
  receipt?: Receipt;
  selection: Selection;
  busy: boolean;
  notice: string;
  problem: string;
};
type Cached = { auto: boolean; site: string; session: Session };
type SealedBase = { box: Bytes; receipt: Receipt; stamp?: string; review?: boolean };
type Base = { state: Workspace; receipt: Receipt; review?: boolean; observed?: Workspace };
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
  selection: allLessons,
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
const loadSelection = async (s: Session) =>
  readSelection(endpoint, s, await (await db).get('link', selectionKey(endpoint, s)));
const changedScope = () => Error('另一个窗口已更改同步范围。请刷新后再核对，避免传错课堂。');
function checkStamp(stored: SelectionBox | undefined, selection: Selection) {
  if ((stored === undefined ? '' : stored?.stamp) !== selection.stamp) throw changedScope();
}
async function verifySelection(s: Session, selection: Selection) {
  if (state().session !== s || state().selection !== selection) throw changedScope();
  checkStamp(await (await db).get('link', selectionKey(endpoint, s)), selection);
}
export async function restoreAccount() {
  if (loaded) return;
  loaded = true;
  try {
    const box = await db;
    const saved: Cached | undefined = await box.get('link', 'login');
    if (state().session || !saved || saved.site !== endpoint) return;
    if (saved.session.expires <= Date.now()) {
      await box.delete('link', 'login');
      set({ problem: '上次登录已过期，请重新登录。' });
      return;
    }
    let auto = saved.auto;
    const selection = await loadSelection(saved.session);
    const base = await loadBase(saved.session, selection);
    if (!base || base.review) auto = false;
    if (!state().session) {
      baseline = base;
      set({
        session: saved.session,
        remember: true,
        auto,
        selection,
        receipt: base?.review ? undefined : base?.receipt,
      });
    }
  } catch {
    set({ problem: '未能读取设备登录信息。你仍可重新登录。' });
  }
}
const baseContext = (s: Session, receipt: Receipt, stamp: string) =>
  context(s) + '/' + receipt.revision + (stamp ? '/' + stamp : '');

async function storeBase(s: Session, base: Base, selection: Selection): Promise<SealedBase> {
  const { receipt, state, review } = base;
  const box = await seal(
    s.key,
    utf8(JSON.stringify(storedWorkspace(state))),
    baseContext(s, receipt, selection.stamp),
  );
  return { receipt, box, stamp: selection.stamp, review };
}
async function loadBase(s: Session, selection: Selection): Promise<Base | undefined> {
  try {
    const stored: SealedBase | undefined = await (await db).get('link', 'base');
    if (!stored || (stored.stamp ?? '') !== selection.stamp) return;
    const clear = await open(s.key, stored.box, baseContext(s, stored.receipt, selection.stamp));
    return {
      state: parsePackage(JSON.parse(stringOf(clear))),
      receipt: stored.receipt,
      review: stored.review,
    };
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
  const selection = await loadSelection(s);
  baseline = await loadBase(s, selection);
  resetRetry();
  set({
    session: s,
    auto: false,
    selection,
    receipt: baseline?.review ? undefined : baseline?.receipt,
    remember,
    notice: '',
    problem: '',
  });
  try {
    await persistLogin();
  } catch {
    set({ remember: false, problem: '此设备无法保留登录，本次仅在打开期间有效。' });
  }
}
// A stale tab receiving a 401 after a password change must not clear the
// replacement session saved by the tab that changed the password.
async function clearLogin(s: Session, mode: 'expired' | 'logout' | 'revoke' | 'delete' | 'forget') {
  const tx = (await db).transaction('link', 'readwrite');
  const saved: Cached | undefined = await tx.store.get('login');
  if (mode === 'delete') await tx.store.delete(selectionKey(endpoint, s));
  if (!saved || (saved.site === endpoint && saved.session.token === s.token)) {
    await tx.store.delete('login');
    if (mode !== 'expired') await tx.store.delete('base');
  }
  await tx.done;
}
export async function renewAccount(s: Session, update: () => Promise<Session>) {
  if (state().busy || state().session !== s) throw Error('请等同步结束并核对当前账号。');
  set({ busy: true });
  try {
    const session = await update();
    if (session.tag !== s.tag) throw Error('账号已变化，请重新登录。');
    set({ session, problem: '' });
    try {
      await persistLogin();
    } catch {
      set({ remember: false, problem: '密码已更新，重新打开应用时请用新密码登录。' });
    }
  } finally {
    set({ busy: false });
  }
}
export async function disconnectAccount(mode: 'logout' | 'revoke' | 'delete' | 'forget', password?: string) {
  const { session, busy } = state();
  if (busy) throw Error('请等同步结束。');
  if (!session) return;
  if (mode !== 'forget') {
    try {
      await invalidate(session, mode, password);
    } catch (error) {
      if (mode !== 'logout' || !(error instanceof ServiceError && error.status === 401)) throw error;
    }
  }
  await clearLogin(session, mode);
  baseline = undefined;
  set({
    session: undefined,
    auto: false,
    remember: false,
    selection: allLessons,
    receipt: undefined,
    notice: '',
    problem: '',
  });
}
export async function automate(value: boolean) {
  if (value && (!state().session || !baseline || baseline.review)) throw Error('请先手动完成一次同步。');
  if (value) await verifySelection(state().session!, state().selection);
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
  selection: Selection;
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
    // Same-origin windows must not change the exclusion set while a packet is
    // in flight. The persisted stamp also catches a preview opened before a change.
    if (!navigator.locks) return await job(ctrl.signal);
    return await navigator.locks.request('MindGap.Link.operation', { ifAvailable: true }, async (lock) => {
      if (!lock) throw Error('另一个窗口正在同步，请稍后核对。');
      ctrl.signal.throwIfAborted();
      return job(ctrl.signal);
    });
  } catch (error) {
    if (error instanceof ServiceError && error.status === 401) {
      const session = state().session;
      if (session) await clearLogin(session, 'expired').catch(() => {});
      baseline = undefined;
      set({ auto: false, session: undefined, remember: false, selection: allLessons, receipt: undefined });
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
    const { session, selection } = state();
    if (!session) throw Error('请先登录。');
    await verifySelection(session, selection);
    if (!automatic) {
      resetRetry();
      pause();
    }
    const original = data();
    await confirmCurrentWorkspace(original);
    check();
    const local = portable(original);
    const api = portal(session, current);
    const head = await api.head();
    const unchanged =
      automatic &&
      baseline &&
      head.revision === baseline.receipt.revision &&
      (baseline.observed === original || (!selection.paused.length && same(local, baseline.state)));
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
      selection,
      received: Date.now(),
    } as Preview;
  });
}
export const scopeFor = (v: Preview) =>
  classroomScope(v.local, v.remote.doc?.workspace, v.base, v.selection.paused);
export function chooseClassrooms(view: Preview, ids: readonly string[], signal: AbortSignal) {
  return protect(signal, async (current) => {
    const s = view.session;
    await verifySelection(s, view.selection);
    const { selection, record } = await writeSelection(endpoint, s, ids);
    if (same(selection.paused, view.selection.paused)) return view;
    // Forget the comparison history only where the two sides will diverge.
    // When a lesson rejoins it is compared like a first merge, not a deletion.
    const before = scopeFor(view);
    const base = classroomScope(view.local, view.remote.doc?.workspace, before.base, selection.paused).base;
    const updated = base && baseline ? { state: base, receipt: baseline.receipt, review: true } : undefined;
    const sealed = updated && (await storeBase(s, updated, selection));
    const storage = await db;
    await confirmCurrentWorkspace(view.original);
    check();
    current.throwIfAborted();
    const tx = storage.transaction('link', 'readwrite', { durability: 'strict' });
    const key = selectionKey(endpoint, s);
    const [prior, login]: [SelectionBox | undefined, Cached | undefined] = await Promise.all([
      tx.store.get(key),
      tx.store.get('login'),
    ]);
    checkStamp(prior, view.selection);
    if (state().session !== s) throw changedScope();
    current.throwIfAborted();
    const updates = [tx.store.put(record, key)];
    if (sealed) updates.push(tx.store.put(sealed, 'base'));
    if (login?.site === endpoint && login.session.tag === s.tag && login.auto)
      updates.push(tx.store.put({ ...login, auto: false }, 'login'));
    await Promise.all([...updates, tx.done]);
    baseline = updated;
    resetRetry();
    set({
      selection,
      auto: false,
      receipt: undefined,
      notice: '已保存同步范围，请核对后手动同步一次。',
      problem: '',
    });
    return { ...view, base, selection };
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
      await verifySelection(s, view.selection);
      await confirmCurrentWorkspace(view.original);
      check();
    }
    await stable();
    const scope = scopeFor(view);
    const chosen = scope.assemble(portable(desired));
    const result = await applySync({
      expected: view.local,
      desired: chosen.cloud,
      paused: scope.held,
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
    const changed = !same(view.local, chosen.device);
    if (changed || files.size || remove.length) {
      await replaceWorkspace(view.original, onDevice(chosen.device, view.original), files, remove);
      clearPlayer();
    }
    const receipt = { at: Date.now(), revision: head.revision, size: head.size, limit: head.limit };
    baseline = { state: chosen.shared, receipt, observed: data() };
    const message =
      (!changed && head.revision === view.remote.head.revision && !files.size
        ? scope.held.size
          ? '所选资料已一致'
          : '两端资料已一致'
        : '同步完成 · 版本 ' + receipt.revision) +
      (scope.held.size ? ' · 已暂停 ' + scope.held.size + ' 节课' : '');
    resetRetry();
    set({ receipt, notice: message });
    try {
      await (await db).put('link', await storeBase(s, baseline, view.selection), 'base');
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
    const { remote, base } = preview;
    if (!canRun() || preview.original !== data() || baseline?.state !== base) return;
    if (remote.head.revision === baseline.receipt.revision && !remote.doc) {
      baseline.observed = preview.original;
      resetRetry();
      return;
    }
    if (!remote.doc) throw Error('云端目录为空。请手动核对后继续。');
    const scope = scopeFor(preview);
    if (
      remote.head.revision === baseline.receipt.revision &&
      same(scope.base, scope.local) &&
      same(scope.local, scope.other)
    ) {
      baseline.observed = preview.original;
      resetRetry();
      return;
    }
    const planned = reconcile(scope.base, scope.local, scope.other!);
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
