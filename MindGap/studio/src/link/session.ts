import { create } from 'zustand';
import { data, readFile } from '../core/vault.ts';
import {
  eligible,
  currentClass,
  locationNow,
  photoCurrent,
  watchClass,
  watchPhoto,
  placePhoto,
  prepareMarker,
  placeMarker,
  type KeptNote,
  type PreparedMark,
} from './classroom.ts';
import { isBusy, pause } from '../core/media.ts';
import { pack, snapshot } from '../core/handoff.ts';
import { platform } from '../core/native.ts';
import { toast, ui } from '../core/navigation.ts';
import { clock, sizeOf } from '../core/time.ts';
import { createOffer, joinOffer } from './wifi/index.ts';
import { bridgePin, bridgePrefix, newCode, room } from './room.ts';
import { bridgeURL } from '../network/api.ts';
import { connectBridge } from './bridge/index.ts';
import { connectWebBle, advertiseBle } from './bluetooth/index.ts';
import { connectWindowsBle } from './windows/index.ts';
import { secureLink } from './private.ts';
import {
  cameraGap,
  mailbox,
  maxSize,
  pressLabel,
  type Mailbox,
  type FileState,
  type Offer,
  type Transport as Mode,
} from './files.ts';
import { preparePhoto } from './photoPrivacy.ts';
import {
  invitationLife,
  photoTarget,
  type PhotoInvite,
  type PhotoQuestion,
  type Spot,
} from './photoInvite.ts';
import { labels, partnerKind } from '../partner/message.ts';
import type { Wire } from './wire.ts';

export type Inbox = {
  file: File;
  offer: Offer;
  mode: Mode;
  pairId?: string;
  spot?: Spot;
  received: number;
  seen?: boolean;
};
type Link = {
  stage: 'idle' | 'waiting' | 'display' | 'respond' | 'confirm' | 'ready' | 'error';
  mode: Mode;
  status: string;
  token?: string;
  checked?: boolean;
  expires?: number;
  from?: FileState;
  to?: FileState;
  asked?: PhotoQuestion;
  invite?: PhotoInvite;
  fromSpot?: Spot;
  inbox: Inbox[];
  cameraTarget?: string;
  markTarget?: string;
  pressCount: number;
  resting?: boolean;
  pendingMark?: PreparedMark;
  saved?: KeptNote;
  pairId?: string;
};
const empty: Link = { stage: 'idle', mode: 'wifi', status: '', inbox: [], pressCount: 0 };
export const pressLimit = 60;
const pressGap = 800;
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
let releaseMarks: (() => void) | undefined;
export function setMarkTarget(id?: string) {
  releaseMarks?.();
  releaseMarks = undefined;
  if (id && state().stage === 'ready') releaseMarks = watchClass(id, () => setMarkTarget());
  set({ markTarget: releaseMarks ? id : undefined });
}
function notify(text: string, important = false) {
  if (!important && ui().layers.at(-1)?.title === '设备互联') return;
  toast(text, 'info', { label: '查看', fn: () => showPanel() });
}
let lastCamera = -Infinity;
let releaseInvite: (() => void) | undefined;
let questionTimer: number | undefined;
function forgetQuestion() {
  clearTimeout(questionTimer);
  set({ asked: undefined });
}
export async function ignorePhoto(asked: PhotoQuestion) {
  if (state().asked !== asked) return;
  forgetQuestion();
  if (asked.anchored) await link().endPhoto(asked.id, 'declined');
}
// Claim exactly once, at the offer, even when later declined, interrupted or
// refused for lack of inbox space. A stale id cannot consume a newer request.
function takeInvite(id: string) {
  const { invite } = state();
  if (invite?.id !== id) return;
  releaseInvite?.();
  releaseInvite = undefined;
  set({ invite: undefined });
  return invite;
}
export async function cancelPhoto(id: string) {
  if (takeInvite(id)) await link().endPhoto(id, 'cancelled');
}
export async function requestPhoto() {
  const connection = link();
  if (Date.now() - lastCamera < cameraGap) throw Error('请间隔 5 秒再邀请拍照。');
  const spot = locationNow();
  if (currentClass() && (!spot || !photoCurrent(spot)))
    throw Error('暂时无法确认课堂位置，请核对课件和录音后再邀请拍照。');
  lastCamera = Date.now();
  const previous = state().invite;
  if (previous) void cancelPhoto(previous.id).catch(() => {});
  if (!spot) {
    await connection.askCamera();
    toast('已发送拍照邀请，未关联课堂。');
    return;
  }
  const id = crypto.randomUUID();
  const invite = { id, spot, expires: Date.now() + invitationLife, grant: release };
  const revoke = (reason: string) => {
    if (state().invite !== invite) return;
    void cancelPhoto(id).catch(() => {});
    toast(reason, 'info');
  };
  const unwatch = watchPhoto(spot, () => revoke('课堂、课件或录音已变化，拍照邀请已取消。'));
  const timer = window.setTimeout(() => revoke('拍照邀请已过期，可重新邀请。'), invitationLife);
  releaseInvite = () => {
    clearTimeout(timer);
    unwatch();
  };
  set({ invite });
  try {
    await connection.askCamera(id);
    if (state().invite === invite) toast('已邀请拍照 · P' + (spot.page + 1) + ' · ' + clock(spot.time));
  } catch (e) {
    takeInvite(id);
    throw e;
  }
}
export function disconnect(message = '') {
  releaseInvite?.();
  releaseInvite = undefined;
  clearTimeout(questionTimer);
  lastCamera = -Infinity;
  setCameraTarget();
  setMarkTarget();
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
  const { inbox: received, mode } = state();
  const inbox = received.filter((item) => !partnerKind(item.offer));
  set(
    { ...empty, mode: message ? mode : 'wifi', stage: message ? 'error' : 'idle', status: message, inbox },
    true,
  );
}
function attach(wire: Wire, op: AbortController, host: boolean) {
  if (currentOp !== op) {
    wire.close();
    return;
  }
  clearTimeout(deadline);
  const { mode } = state();
  const bridgeEnd = mode === 'bridge' ? Date.now() + 12 * 60_000 : undefined;
  let spot: Spot | undefined;
  let admitted = 0;
  let auto: { id: string; grant: () => void; expires?: number } | undefined;
  let markGrant: typeof releaseMarks;
  const presses = new Set<string>();
  let lastPress = -Infinity;
  const stop = secureLink(wire, host, {
    verify(code, tap) {
      if (currentOp !== op) return;
      confirmCode = tap;
      set({ stage: 'confirm', status: '在两台设备核对这六位数', expires: Date.now() + 98000, token: code });
    },
    ready(send) {
      if (currentOp !== op) return;
      client = mailbox(mode, send, {
        change(lane, info) {
          if (currentOp !== op) return;
          if (lane === 'from') {
            const partner = partnerKind(info.file);
            const invitation =
              info.state === 'waiting' && info.file.photoFor ? takeInvite(info.file.photoFor) : undefined;
            if (
              info.state === 'waiting' &&
              (partner === 'invalid' || state().inbox.some((i) => i.offer.id === info.file.id))
            ) {
              void client?.stop('from', 'failed').catch(() => {});
              notify(partner === 'invalid' ? '看题文件信息不符或过大，已拒收。' : '收件箱已有这一项。', true);
              return;
            }
            set(
              info.state === 'waiting'
                ? { from: info, fromSpot: undefined, saved: undefined }
                : { from: info },
            );
            if (info.file.mark) {
              if (info.state !== 'waiting') {
                if (info.state !== 'progress') set({ pendingMark: undefined });
                return;
              }
              const prepared = prepareMarker(info.file.mark);
              const now = performance.now();
              if (
                !prepared ||
                presses.has(info.file.id) ||
                presses.size >= pressLimit ||
                now - lastPress < pressGap
              ) {
                void client?.stop('from', 'failed').catch(() => {});
                if (!prepared) notify('请先打开一节课，再让对方发送随堂标记。');
                return;
              }
              presses.add(info.file.id);
              lastPress = now;
              set({ pendingMark: prepared });
              markGrant = state().markTarget === prepared.lesson ? releaseMarks : undefined;
              if (markGrant) {
                void client?.accept(info.file.id).catch(() => {
                  if (currentOp === op) disconnect('未能接收标记，请重新连接。');
                });
              } else notify('对方想标记「' + pressLabel[info.file.mark] + '」，请核对课堂。');
              return;
            }
            if (info.state === 'waiting') {
              const bytes = state().inbox.reduce((v, f) => v + f.file.size, 0);
              if (state().inbox.length >= 12 || info.file.size + bytes > 512 * 1024 * 1024) {
                void client?.stop('from', 'failed').catch(() => {});
                notify('收件箱空间不足，请先处理收到的内容。', true);
                return;
              }
              const target = photoTarget(
                info.file.photoFor,
                invitation,
                partner || info.file.photoFor ? undefined : locationNow(),
                release,
              );
              if (!target || (info.file.photoFor && (!target.spot || !photoCurrent(target.spot)))) {
                void client?.stop('from', 'failed').catch(() => {});
                notify('拍照邀请已失效，未接收这张照片。请重新邀请。', true);
                return;
              }
              spot = target.spot;
              if (info.file.kind === 'photo') set({ fromSpot: spot });
              auto = undefined;
              if (
                spot &&
                target.grant &&
                state().cameraTarget === spot.lesson &&
                eligible(info.file, admitted)
              ) {
                admitted += info.file.size;
                auto = { id: info.file.id, grant: target.grant, expires: target.expires };
                void client?.accept(auto.id).catch(() => {
                  if (currentOp === op) disconnect('未能接收照片，请重新连接。');
                });
              } else
                notify(
                  partner
                    ? '收到' + labels[partner] + '，请确认是否接收。'
                    : '收到传送请求 · ' + info.file.name,
                );
            }
          } else if (info.file.mark && info.state === 'waiting') {
            set((s) => ({ to: info, pressCount: s.pressCount + 1 }));
          } else if (info.file.mark && !inFlight(info)) {
            // Wait after the receipt, not just after sending: on a slow radio
            // two taps otherwise reach the other device almost simultaneously.
            set({ to: info, resting: true });
            window.setTimeout(() => {
              if (currentOp === op) set({ resting: false });
            }, pressGap + 50);
          } else {
            if (info.state === 'waiting' && info.file.photoFor && state().asked?.id === info.file.photoFor)
              forgetQuestion();
            set({ to: info });
            const partner = partnerKind(info.file);
            if (partner && info.state === 'declined') notify('对方已拒绝接收' + labels[partner] + '。');
            if (partner && info.state === 'failed')
              notify(labels[partner] + '未送达，请检查连接和收件箱空间。');
          }
        },
        async mark(offer, kind) {
          const { pendingMark, from } = state();
          if (
            currentOp !== op ||
            !pendingMark ||
            from?.file.id !== offer.id ||
            from.state !== 'progress' ||
            (markGrant && markGrant !== releaseMarks)
          ) {
            throw Error('本次标记授权已结束。');
          }
          const saved = await placeMarker(pendingMark, offer.id);
          if (currentOp === op) {
            set({ saved });
            toast('已标记「' + pressLabel[kind] + '」· P' + (saved.page + 1) + ' · ' + clock(saved.time));
          }
          return { page: saved.page, time: Math.floor(saved.time) };
        },
        arrived(offer, file) {
          if (currentOp !== op) return;
          const entry = { offer, file, mode, pairId: state().pairId, received: Date.now(), spot };
          spot = undefined;
          set((s) => ({ inbox: [entry, ...s.inbox] }));
          if (auto?.id === offer.id && entry.spot) {
            const { grant, expires } = auto;
            auto = undefined;
            const valid = () =>
              currentOp === op &&
              grant === release &&
              (!expires || Date.now() < expires) &&
              state().cameraTarget === entry.spot?.lesson &&
              state().inbox.includes(entry);
            void placePhoto(file, offer.id, entry.spot, valid)
              .then((saved) => {
                set((s) => ({
                  inbox: s.inbox.filter((f) => f.offer !== offer),
                  saved: currentOp === op && s.from?.file === offer ? saved : s.saved,
                }));
                toast(
                  '照片已存入课堂 · P' +
                    (saved.page + 1) +
                    ' · ' +
                    clock(saved.time) +
                    (offer.photoFor ? '（邀请时）' : '（收到请求时）'),
                );
              })
              .catch(() => {
                if (state().inbox.includes(entry)) notify('照片仍在收件箱。请检查后手动加入课堂。', true);
              });
          } else {
            const partner = partnerKind(offer);
            notify('已收到 · ' + (partner ? labels[partner] : file.name));
          }
        },
        askPhoto(id, anchored) {
          if (currentOp !== op) return;
          clearTimeout(questionTimer);
          const asked = { id, anchored, expires: Date.now() + invitationLife };
          if (anchored)
            questionTimer = window.setTimeout(() => {
              if (state().asked === asked) forgetQuestion();
            }, invitationLife);
          set({ asked });
          notify('对方请你拍一张课堂照片。');
        },
        endPhoto(id, reason) {
          if (currentOp !== op) return;
          if (reason === 'cancelled') {
            if (state().asked?.id === id) forgetQuestion();
          } else if (takeInvite(id)) {
            toast(reason === 'declined' ? '对方已忽略拍照邀请。' : '邀请间隔太短，请稍后再试。', 'info');
          }
        },
      });
      set({
        stage: 'ready',
        pairId: crypto.randomUUID(),
        token: undefined,
        expires: bridgeEnd,
        status: mode === 'bridge' ? '跨网接力中' : mode === 'bluetooth' ? '蓝牙已配对' : 'Wi-Fi 已直连',
      });
      if (ui().layers.at(-1)?.title !== '设备互联') notify('两台设备已连接，可以互传资料。');
    },
    message: (data) => client?.handle(data),
    closed(reason) {
      if (op !== currentOp) return;
      const online = state().stage === 'ready';
      disconnect(reason);
      if (online) notify((reason || '连接已结束。') + '临时看题已结束，普通收件仍保留。');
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
    status:
      mode === 'bluetooth' ? '请在两端打开蓝牙' : mode === 'bridge' ? '正在连接跨网接力…' : '正在准备直连…',
    expires: Date.now() + 180000,
  });
  deadline = window.setTimeout(() => {
    if (currentOp === op) disconnect('配对超时，请重新连接。');
  }, 180000);
  try {
    let wire: Wire;
    if (mode === 'bridge') {
      if (!bridgeURL || typeof WebSocket === 'undefined') throw Error('当前版本不支持跨网接力。');
      const pin = host ? newCode() : bridgePin(input!);
      wire = await connectBridge(bridgeURL, pin, host, signal, () => {
        if (currentOp === op && host)
          set({ stage: 'display', token: bridgePrefix + pin, status: '等待另一端加入。' });
      });
    } else if (mode === 'bluetooth') {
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
  const limit = maxSize(state().mode);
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
export async function sendPhoto(file: File, pairId = state().pairId, asked?: PhotoQuestion) {
  const connection = link();
  function check() {
    if (pairId !== state().pairId || connection !== client) throw Error('连接已改变。请重新选择设备。');
    if (asked && (state().asked !== asked || (asked.anchored && Date.now() >= asked.expires)))
      throw Error('拍照邀请已失效，照片未发送。请让对方重新邀请。');
  }
  check();
  const photo = await preparePhoto(file, state().mode === 'bluetooth');
  check();
  if (asked?.anchored) return connection.replyPhoto(photo, asked.id);
  const id = await connection.offer(photo, 'photo');
  if (asked && state().asked === asked) forgetQuestion();
  return id;
}
export const inFlight = (s?: FileState) => s?.state === 'waiting' || s?.state === 'progress';
export const transferPending = () => inFlight(state().to) || inFlight(state().from);
