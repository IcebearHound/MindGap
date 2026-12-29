import type { ReactNode } from 'react';
import { create } from 'zustand';
import { uid, type Source, type Turn } from './model.ts';
export type Screen =
  'today' | 'brief' | 'library' | 'lesson' | 'review' | 'schedule' | 'digest' | 'map' | 'prefs' | 'transfer';
export type Tab = 'notes' | 'audio' | 'chat' | 'links';
export type QuestionOrigin = { lesson: string } & (
  { turn: string; response?: never; lookup?: Turn } | { response: string; turn?: never; lookup?: never }
);
export type Route = {
  screen: Screen;
  id?: string;
  page?: number;
  time?: number;
  tab?: Tab;
  node?: string;
  noteSource?: Source;
  day?: string;
  study?: boolean;
  fromQuestion?: QuestionOrigin & { source: Source };
  key?: string;
};
type Layer = {
  id: string;
  title: string;
  children: ReactNode;
  width: 's' | 'm' | 'l' | 'xl';
  guard?: () => boolean;
  dirty?: () => boolean;
};
type Notice = {
  id: string;
  message: string;
  kind: 'ok' | 'info' | 'error';
  action?: { label: string; fn: () => void };
};
type UI = { route: Route; trail: Route[]; layers: Layer[]; toast?: Notice; focus: boolean };
export const useUI = create<UI>(() => ({ route: { screen: 'today' }, trail: [], layers: [], focus: false }));
export const ui = () => useUI.getState();
export function go(to: Screen | Route, replace = false) {
  const route = typeof to === 'string' ? { screen: to } : to;
  const old = ui();
  const next = { ...route, key: uid() };
  const trail = old.trail.slice(-25);
  if (!replace && old.route.screen !== route.screen) {
    // A time jump, highlighted note or autoplay command is a one-shot action.
    // When returning from another screen, use the saved playhead instead.
    const prev = old.route;
    trail.push(
      prev.screen === 'lesson' ? { screen: 'lesson', id: prev.id, tab: prev.tab, study: prev.study } : prev,
    );
  }
  useUI.setState({
    route: next,
    trail: route.screen === 'today' ? [] : trail,
    layers: [],
    focus: false,
    toast: undefined,
  });
}
export function back() {
  const { layers, trail, focus } = ui();
  if (layers.length) {
    requestClose();
    return true;
  }
  if (focus) {
    useUI.setState({ focus: false });
    return true;
  }
  if (ui().route.screen === 'lesson' && ui().route.study) {
    useUI.setState((s) => ({ route: { ...s.route, study: false } }));
    return true;
  }
  if (!trail.length) {
    if (ui().route.screen === 'today') return false;
    go('today');
    return true;
  }
  useUI.setState({
    trail: trail.slice(0, -1),
    route: { ...trail.at(-1)!, key: uid() },
    focus: false,
    toast: undefined,
  });
  return true;
}
export function sheet(title: string, children: ReactNode, width: Layer['width'] = 'm') {
  const id = uid();
  useUI.setState((s) => ({ layers: [...s.layers, { title, children, id, width }], toast: undefined }));
  return id;
}
export function close(id?: string) {
  if (id) useUI.setState((s) => ({ layers: s.layers.filter((l) => l.id !== id) }));
  else useUI.setState((s) => ({ layers: s.layers.slice(0, -1) }));
}
export function requestClose() {
  const top = ui().layers.at(-1);
  if (top && (!top.guard || top.guard())) close(top.id);
}
export function dismiss() {
  useUI.setState({ layers: [] });
}
export const focusMode = (focus: boolean) => useUI.setState({ focus });
let toastTimer: number;
export function toast(message: string, kind: Notice['kind'] = 'ok', action?: Notice['action']) {
  const id = uid();
  useUI.setState({ toast: { id, message, kind, action } });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => useUI.setState({ toast: undefined }),
    kind === 'error' ? 6000 : action ? 4200 : 2600,
  );
}
export function fail(err: unknown) {
  if (err instanceof DOMException && err.name === 'AbortError') return;
  const reason = err instanceof Error ? err.message : '操作没有完成，请重试。';
  toast(reason.length > 186 ? '操作没有完成，请检查输入与存储空间。' : reason, 'error');
}
export function work(task: () => unknown) {
  try {
    void Promise.resolve(task()).catch(fail);
  } catch (e) {
    fail(e);
  }
}
export const pick = (accept: string, onFile: (f: File) => unknown, camera = false) => {
  const field = document.createElement('input');
  field.type = 'file';
  field.accept = accept;
  field.hidden = true;
  if (camera) field.setAttribute('capture', 'environment');
  document.body.append(field);
  field.onchange = () => {
    const file = field.files?.[0];
    field.remove();
    if (file) work(() => onFile(file));
  };
  field.oncancel = () => field.remove();
  field.click();
};
