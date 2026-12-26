import { create } from 'zustand';
import { data, readFile } from '../core/vault.ts';
import { eligible, locationNow, watchClass, placePhoto, type Spot, type KeptPhoto } from './classroom.ts';
import { isBusy, pause } from '../core/media.ts';
import { pack, snapshot } from '../core/handoff.ts';
import { platform } from '../core/native.ts';
import { toast, ui } from '../core/navigation.ts';
import { clock, sizeOf } from '../core/time.ts';
import { createOffer, joinOffer } from './wifi/index.ts';
import { newCode, room } from './room.ts';
import { connectWebBle, advertiseBle } from './bluetooth/index.ts';
import { connectWindowsBle } from './windows/index.ts';
import { secureLink } from './private.ts';
import { mailbox, maxSize, type Mailbox, type FileState, type Offer } from './files.ts';
import type { Wire } from './wire.ts';

export type Inbox = {
  file: File;
  offer: Offer;
  pairId?: string;
  spot?: Spot;
  received: number;
  seen?: boolean;
};
type Mode = 'wifi' | 'offline' | 'bluetooth';
type Link = {
  stage: 'idle' | 'waiting' | 'display' | 'respond' | 'confirm' | 'ready' | 'error';
  mode: Mode;
  status: string;
  token?: string;
  checked?: boolean;
  expires?: number;
  from?: FileState;
  to?: FileState;
  asked?: boolean;
  inbox: Inbox[];
  cameraTarget?: string;
  saved?: KeptPhoto;
  pairId?: string;
};
const empty: Link = { stage: 'idle', mode: 'wifi', status: '', inbox: [] };
export const useLink = create<Link>(() => empty);
const set = useLink.setState;
const state = useLink.getState;
let currentOp: AbortController | undefined;
let acceptManual: ((answer: string) => Promise<Wire>) | undefined;
let confirmCode: (() => Promise<void>) | undefined;
let endPair: (() => void) | undefined;
let client: Mailbox | undefined;
let deadline: number | undefined;
let showPanel = () => {};
export function panelOpener(open: () => void) {
  showPanel = open;
}
let release: (() => void) | undefined;
export function setCameraTarget(id?: string) {
  release?.();
  release = undefined;
  if (id && state().stage === 'ready') release = watchClass(id, () => setCameraTarget());
  set({ cameraTarget: release ? id : undefined });
}
function notify(text: string, important = false) {
  if (!important && ui().layers.at(-1)?.title === '设备互联') return;
  toast(text, 'info', { label: '查看', fn: () => showPanel() });
}
export function disconnect(message = '') {
  setCameraTarget();
  const prev = currentOp;
  currentOp = undefined;
  clearTimeout(deadline);
  prev?.abort();
  client?.close();
  client = undefined;
  endPair?.();
  endPair = undefined;
  confirmCode = undefined;
  acceptManual = undefined;
  const { inbox } = state();
  set({ ...empty, stage: message ? 'error' : 'idle', status: message, inbox }, true);
}
function attach(wire: Wire, op: AbortController, host: boolean) {
  if (currentOp !== op) {
    wire.close();
    return;
  }
  clearTimeout(deadline);
  const ble = state().mode === 'bluetooth';
  let spot: Spot | undefined;
  let admitted = 0,
    auto: string | undefined;
  const stop = secureLink(wire, host, {
    verify(code, tap) {
      if (currentOp !== op) return;
      confirmCode = tap;
      set({ stage: 'confirm', status: '在两台设备核对这六位数', expires: Date.now() + 98000, token: code });
    },
    ready(send) {
      if (currentOp !== op) return;
      client = mailbox(ble, send, {
        change(lane, info) {
          if (currentOp !== op) return;
          if (lane === 'from') {
            set({ from: info });
            if (info.state === 'waiting') {
              const bytes = state().inbox.reduce((v, f) => v + f.file.size, 0);
              if (state().inbox.length >= 12 || info.file.size + bytes > 512 * 1024 * 1024) {
                void client?.stop('from', 'failed').catch(() => {});
                notify('收件箱空间不足，请先处理收到的内容。', true);
                return;
              }
              spot = locationNow();
              auto = undefined;
              if (spot && state().cameraTarget === spot.lesson && eligible(info.file, admitted)) {
                admitted += info.file.size;
                auto = info.file.id;
                void client?.accept(auto).catch(() => {
                  if (currentOp === op) disconnect('未能接收照片，请重新连接。');
                });
              } else notify('收到传送请求 · ' + info.file.name);
            }
          } else set({ to: info });
        },
        arrived(offer, file) {
          if (currentOp !== op) return;
          const entry = { offer, file, pairId: state().pairId, received: Date.now(), spot };
          spot = undefined;
          set((s) => ({ inbox: [entry, ...s.inbox] }));
          if (auto === offer.id && entry.spot) {
            auto = undefined;
            const valid = () =>
              currentOp === op &&
              state().cameraTarget === entry.spot?.lesson &&
              state().inbox.includes(entry);
            void placePhoto(file, offer.id, entry.spot, valid)
              .then((saved) => {
                set((s) => ({
                  inbox: s.inbox.filter((f) => f.offer.id !== offer.id),
                  saved: currentOp === op ? saved : s.saved,
                }));
                toast('照片已存入课堂 · P' + (saved.page + 1) + ' · ' + clock(saved.time));
              })
              .catch(() => {
                if (state().inbox.includes(entry)) notify('照片仍在收件箱。请检查后手动加入课堂。', true);
              });
          } else notify('已收到 · ' + file.name);
        },
        askPhoto() {
          set({ asked: true });
          notify('对方请你拍一张课堂照片。');
        },
      });
      set({
        stage: 'ready',
        pairId: crypto.randomUUID(),
        token: undefined,
        expires: undefined,
        status: ble ? '蓝牙已配对' : 'Wi-Fi 已直连',
      });
      if (ui().layers.at(-1)?.title !== '设备互联') notify('两台设备已连接，可以互传资料。');
    },
    message: (data) => client?.handle(data),
    closed(reason) {
      if (op !== currentOp) return;
      const online = state().stage === 'ready';
      disconnect(reason);
      if (online) notify('对方已断开。收到的内容仍在收件箱。');
    },
  });
  if (currentOp === op) endPair = stop;
  else stop();
}
function issue(e: unknown, op: AbortController) {
  if (op === currentOp)
    disconnect(
      e instanceof DOMException && e.name === 'NotFoundError'
        ? '未选择可用设备。'
        : e instanceof Error
          ? e.message
          : '未能配对。请重试。',
    );
}
export async function startPair(mode: Mode, input?: string) {
  if (state().stage === 'ready') return;
  disconnect();
  const op = (currentOp = new AbortController());
  const signal = op.signal;
  const status = (text: string) => {
    if (currentOp === op) set({ status: text });
  };
  const host = mode === 'bluetooth' ? platform === 'android' : !input;
  set({
    mode,
    stage: 'waiting',
    status: mode === 'bluetooth' ? '请在两端打开蓝牙' : '正在准备直连…',
    expires: Date.now() + 180000,
  });
  deadline = window.setTimeout(() => {
    if (currentOp === op) disconnect('配对超时，请重新连接。');
  }, 180000);
  try {
    let wire: Wire;
    if (mode === 'bluetooth') {
      wire = await (host ? advertiseBle : platform === 'windows' ? connectWindowsBle : connectWebBle)(
        signal,
        status,
      );
    } else if (!input) {
      const offer = await createOffer(signal, status);
      signal.throwIfAborted();
      if (mode === 'offline') {
        acceptManual = offer.accept;
        set({ stage: 'display', token: offer.code });
        return;
      }
      const pin = newCode();
      const relay = await room(pin, signal);
      await relay.put('offer', offer.code);
      signal.throwIfAborted();
      set({ stage: 'display', token: pin });
      wire = await offer.accept(await relay.get('answer', true));
    } else {
      const relay = mode === 'wifi' ? await room(input, signal) : null;
      const invitation = relay ? await relay.get('offer') : input;
      const guest = await joinOffer(invitation.trim(), signal, status);
      signal.throwIfAborted();
      if (relay) await relay.put('answer', guest.code);
      else set({ stage: 'respond', token: guest.code });
      wire = await guest.connected;
    }
    attach(wire, op, host);
  } catch (e) {
    issue(e, op);
  }
}
export async function manualResponse(answer: string) {
  const op = currentOp;
  if (!op || !acceptManual) return;
  const accept = acceptManual;
  acceptManual = undefined;
  try {
    set({ stage: 'waiting', token: undefined });
    attach(await accept(answer.trim()), op, true);
  } catch (e) {
    issue(e, op);
  }
}
export async function confirmPair() {
  const op = currentOp;
  if (!op || !confirmCode) return;
  set({ checked: true });
  try {
    await confirmCode();
  } catch (e) {
    issue(e, op);
  }
}
export function link() {
  if (!client || state().stage !== 'ready') throw Error('请先配对另一台设备。');
  return client;
}
export const seenInbox = (id: string) =>
  set((s) => ({ inbox: s.inbox.map((f) => (f.offer.id === id ? { ...f, seen: true } : f)) }));
export const clearInbox = (id: string) =>
  set((s) => ({
    inbox: s.inbox.filter((f) => f.offer.id !== id),
    from: s.from?.file.id === id ? undefined : s.from,
  }));
export const clearQuestion = () => set({ asked: false });
export async function sendCourse(
  id: string | undefined,
  progress: (n: number, m?: string) => void,
  signal: AbortSignal,
) {
  const connection = link();
  if (isBusy()) throw Error('请先保存本次课堂录音。');
  pause();
  const w = snapshot(data(), id);
  const bytes = w.lessons.flatMap((l) => l.files).reduce((sum, a) => sum + a.size, 0);
  const limit = maxSize(state().mode === 'bluetooth');
  if (bytes > limit)
    throw Error(
      '附件共 ' + sizeOf(bytes) + '，超出当前连接的 ' + sizeOf(limit) + ' 上限。请改用 Wi-Fi 或导出学习包。',
    );
  const blob = await pack(w, readFile, '', progress, signal, id ? 'lesson' : 'all');
  signal.throwIfAborted();
  if (connection !== client) throw Error('连接已改变。请重新选择接收设备。');
  const file = new File([blob], (id ? w.lessons[0].title.slice(0, 74) : '完整学习资料') + '.mgpack', {
    type: 'application/octet-stream',
  });
  await connection.offer(file, id ? 'lesson' : 'library');
}
export async function sendPhoto(file: File) {
  const connection = link();
  if (!/^image\//i.test(file.type) && !/[.](?:jpg|jpeg|webp|png|avif|heic)$/i.test(file.name))
    throw Error('请选择课堂照片。');
  if (state().mode === 'bluetooth' && file.size > 360 * 1024) {
    const image = await createImageBitmap(file).catch(() => {
      throw Error('无法压缩照片，请改用 Wi-Fi 发送原件。');
    });
    try {
      const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(image.width * scale));
      c.height = Math.max(1, Math.round(image.height * scale));
      const ctx = c.getContext('2d');
      if (!ctx) throw Error('无法压缩照片。');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(image, 0, 0, c.width, c.height);
      const jpeg = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/jpeg', 0.82));
      if (jpeg && jpeg.size < file.size) file = new File([jpeg], '课堂照片-蓝牙.jpg', { type: jpeg.type });
    } finally {
      image.close();
    }
  }
  if (connection !== client) throw Error('连接已改变。请重新选择设备。');
  clearQuestion();
  return connection.offer(file, 'photo');
}
export const inFlight = (s?: FileState) => s?.state === 'waiting' || s?.state === 'progress';
export const transferPending = () => inFlight(state().to) || inFlight(state().from);
