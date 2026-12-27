import { create } from 'zustand';
import { change, data, flush, readFile, useSpace } from '../core/vault.ts';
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
  bindMarker,
  markCurrent,
  type KeptNote,
  type PreparedMark,
} from './classroom.ts';
import { isBusy, pause } from '../core/media.ts';
import { pack, snapshot } from '../core/handoff.ts';
import { platform } from '../core/native.ts';
import { toast, ui } from '../core/navigation.ts';
import { clock, sizeOf } from '../core/time.ts';
import { createOffer, joinOffer, wifiPeerClosed } from './wifi/index.ts';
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
  type Press,
  type Receipt,
  type Offer,
  type Transport as Mode,
} from './files.ts';
import { preparePhoto } from './photoPrivacy.ts';
import { trackPhoto, type HeldPhoto, type PhotoDraft } from './photoDraft.ts';
import {
  invitationLife,
  photoTarget,
  type PhotoInvite,
  type PhotoQuestion,
  type Spot,
} from './photoInvite.ts';
import { labels, partnerKind } from '../partner/message.ts';
import { beforeExpiry, lineLife, readLine, withLine, type MarkTarget } from './markText.ts';
import type { Wire } from './wire.ts';

export type RecentMark = {
  key: string;
  kind: Press;
  at: Receipt;
  expires: number;
  transfer?: FileState;
  saved?: string;
};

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
  photoDraft?: PhotoDraft;
  asked?: PhotoQuestion;
  invite?: PhotoInvite;
  fromSpot?: Spot;
  inbox: Inbox[];
  cameraTarget?: string;
  markTarget?: string;
  pressCount: number;
  resting?: boolean;
  pendingMark?: PreparedMark;
  recentMark?: RecentMark;
  markTargets: MarkTarget[];
  saved?: KeptNote;
  pairId?: string;
};
const empty: Link = { stage: 'idle', mode: 'wifi', status: '', inbox: [], pressCount: 0, markTargets: [] };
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

// An unclaimed receipt is replaced by the next mark. A received line can
// still be reviewed in the inbox, but only against its own immutable note.
let expiry: number | undefined;
function pruneMarks() {
  const { markTargets, from } = state();
  if (!markTargets.length) return;
  const valid = markTargets.filter(markCurrent);
  if (valid.length === markTargets.length) return;
  set({ markTargets: valid });
  if (from?.file.markFor && inFlight(from) && !valid.some((m) => m.delivery === from.file.id))
    void client?.stop('from', 'failed').catch(() => {});
}
useSpace.subscribe(pruneMarks);
useLink.subscribe((s, before) => {
  if (s.markTargets === before.markTargets) return;
  clearTimeout(expiry);
  if (s.markTargets.length) {
    const end = Math.min(...s.markTargets.map((m) => m.expires));
    expiry = window.setTimeout(pruneMarks, Math.max(0, end - Date.now()) + 1);
  }
});

export async function sendLine(mark: RecentMark, text: string) {
  if (state().recentMark !== mark || mark.transfer || !beforeExpiry(mark.expires))
    throw Error('这次补充已失效，请回到随堂按键。');
  await link().addLine(text, mark.key);
}

export async function cancelLine(mark: RecentMark) {
  const s = state();
  if (s.recentMark === mark && mark.transfer?.state === 'waiting' && s.to === mark.transfer)
    await link().stop('to');
}

export function lineTarget(s: Link, file: Offer) {
  return s.markTargets.find((m) => m.key === file.markFor && m.delivery === file.id);
}

export async function receiveLine(file: Offer) {
  const s = state();
  if (s.from?.file !== file || s.from.state !== 'waiting') throw Error('请求已变化，请重新核对。');
  const target = lineTarget(s, file);
  if (!target || !markCurrent(target)) {
    await link().stop('from', 'failed');
    throw Error('原标记已变化或过期，未接收补充。');
  }
  await link().accept(file.id);
}

export async function saveLine(item: Inbox, layer: string) {
  const text = await readLine(item.file);
  pruneMarks();
  const s = state();
  const target = lineTarget(s, item.offer);
  if (
    !target ||
    !s.pairId ||
    item.pairId !== s.pairId ||
    !s.inbox.some((i) => i.file === item.file && i.offer === item.offer) ||
    ui().layers.at(-1)?.id !== layer
  )
    throw Error('连接、课堂或原标记已变化，不能补入。');
  const { spot, note } = target;
  // After a storage error retry the same write, never append twice.
  if (!target.written) {
    const updated = withLine(note, text);
    const index = currentClass()!.notes.indexOf(note);
    target.written = updated;
    try {
      change(spot.lesson, (l) => {
        l.notes[index] = updated;
      });
    } catch (e) {
      target.written = undefined;
      throw e;
    }
  }
  await flush();
  if (
    !data()
      .lessons.find((l) => l.id === spot.lesson)
      ?.notes.includes(target.written)
  )
    throw Error('原标记又有变化，请核对笔记。');
  if (state().pairId === item.pairId && state().inbox.some((i) => i.file === item.file)) {
    const delivery = item.offer.id;
    set((v) => ({
      inbox: v.inbox.filter((i) => i.file !== item.file),
      markTargets: v.markTargets.filter((m) => m !== target),
      saved:
        v.from?.file.id === delivery
          ? { delivery, lesson: spot.lesson, note: note.id, time: spot.time, page: spot.page }
          : v.saved,
    }));
    void client?.added(delivery).catch(() => {});
  }
  toast('已补到原标记 · P' + (spot.page + 1) + ' · ' + clock(spot.time));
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
  const { mode, stage } = state();
  // A quiet Wi-Fi disconnect must close the data channel before aborting ICE.
  // Aborting first reports an SCTP error to the other device. Never drain a
  // transfer the user just cancelled, or an unconfirmed or failed connection.
  const orderly =
    !message && stage === 'ready' && (mode === 'wifi' || mode === 'offline') && !transferPending();
  if (!orderly) prev?.abort();
  client?.close();
  client = undefined;
  endPair?.();
  endPair = undefined;
  if (orderly) prev?.abort();
  confirmCode = undefined;
  acceptManual = undefined;
  const { inbox: received, photoDraft } = state();
  const inbox = received.filter((item) => !item.offer.markFor && !partnerKind(item.offer));
  set(
    {
      ...empty,
      mode: message ? mode : 'wifi',
      stage: message ? 'error' : 'idle',
      status: message,
      inbox,
      photoDraft: trackPhoto(photoDraft),
    },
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
            if (info.file.markFor && !inFlight(info) && info.state !== 'delivered') {
              if (!state().inbox.some((i) => i.offer.id === info.file.id))
                set((s) => ({ markTargets: s.markTargets.filter((m) => m.delivery !== info.file.id) }));
              return;
            }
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
              set((s) => ({ pendingMark: prepared, markTargets: s.markTargets.filter((m) => m.delivery) }));
              markGrant = state().markTarget === prepared.lesson ? releaseMarks : undefined;
              if (markGrant) {
                void client?.accept(info.file.id).catch(() => {
                  if (currentOp === op) disconnect('未能接收标记，请重新连接。');
                });
              } else notify('对方想标记「' + pressLabel[info.file.mark] + '」，请核对课堂。');
              return;
            }
            if (info.state === 'waiting') {
              if (info.file.markFor) {
                const target = state().markTargets.find((m) => m.key === info.file.markFor);
                if (!target || target.delivery || !markCurrent(target)) {
                  void client?.stop('from', 'failed').catch(() => {});
                  notify('原标记已变化、过期或补过，未接收补充。');
                  return;
                }
                set((s) => ({
                  markTargets: s.markTargets.map((m) =>
                    m === target ? { ...m, delivery: info.file.id } : m,
                  ),
                }));
              }
              const bytes = state().inbox.reduce((v, f) => v + f.file.size, 0);
              if (state().inbox.length >= 12 || info.file.size + bytes > 512 * 1024 * 1024) {
                void client?.stop('from', 'failed').catch(() => {});
                notify('收件箱空间不足，请先处理收到的内容。', true);
                return;
              }
              // Supplementary text can never inherit a marker/photo grant or
              // fall back to the current playhead, even on the same page.
              if (info.file.markFor) {
                spot = undefined;
                auto = undefined;
                notify('收到标记补充请求，请确认是否接收。');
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
            set((s) => ({ to: info, pressCount: s.pressCount + 1, recentMark: undefined }));
          } else if (info.file.mark && !inFlight(info)) {
            // Wait after the receipt, not just after sending: on a slow radio
            // two taps otherwise reach the other device almost simultaneously.
            const receipt = info.receipt;
            const recentMark =
              info.state === 'delivered' && receipt?.textKey
                ? {
                    key: receipt.textKey,
                    kind: info.file.mark,
                    at: receipt,
                    expires: Math.min(Date.now() + lineLife, bridgeEnd ?? Infinity),
                  }
                : undefined;
            set({ to: info, resting: true, recentMark });
            window.setTimeout(() => {
              if (currentOp === op) set({ resting: false });
            }, pressGap + 50);
          } else if (info.file.markFor) {
            const mark = state().recentMark;
            set({
              to: info,
              recentMark: mark?.key === info.file.markFor ? { ...mark, transfer: info } : mark,
            });
          } else {
            if (info.state === 'waiting' && info.file.photoFor && state().asked?.id === info.file.photoFor)
              forgetQuestion();
            const photoDraft = trackPhoto(state().photoDraft, info);
            set({ to: info, photoDraft });
            if (info.file.kind === 'photo' && photoDraft?.stage === 'held')
              notify('照片未确认送达，' + (photoDraft.boardOnly ? '板面' : '原图') + '暂存在「设备互联」。');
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
          if (currentOp !== op || state().from?.file.id !== offer.id || state().from?.state !== 'progress')
            throw Error('标记传送已结束。');
          const target = bindMarker(pendingMark, Math.min(Date.now() + lineLife, bridgeEnd ?? Infinity));
          set((s) => ({ saved, markTargets: target ? [...s.markTargets, target] : s.markTargets }));
          toast('已标记「' + pressLabel[kind] + '」· P' + (saved.page + 1) + ' · ' + clock(saved.time));
          return { page: saved.page, time: Math.floor(saved.time), textKey: target?.key };
        },
        added(id) {
          const mark = state().recentMark;
          if (currentOp !== op || mark?.transfer?.file.id !== id || mark.transfer.state !== 'delivered')
            return;
          set({ recentMark: { ...mark, saved: id } });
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
            notify(
              offer.markFor
                ? '补充已收到，请核对后存入原标记。'
                : '已收到 · ' + (partner ? labels[partner] : file.name),
            );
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
      if (online && reason === wifiPeerClosed && !transferPending()) {
        disconnect();
        toast(reason, 'info');
        return;
      }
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
    markTargets: s.markTargets.filter((m) => m.delivery !== id),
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
export function discardPhoto(draft: HeldPhoto) {
  if (state().photoDraft === draft) set({ photoDraft: undefined });
}

export async function sendPhoto(
  file: File,
  pairId = state().pairId,
  asked?: PhotoQuestion,
  source?: HeldPhoto | { boardOnly: true },
) {
  const connection = client;
  function check() {
    if (!pairId || pairId !== state().pairId || connection !== client)
      throw Error('连接已改变。请重新确认接收设备。');
    if (asked && (state().asked !== asked || (asked.anchored && Date.now() >= asked.expires)))
      throw Error('拍照邀请已失效，照片未发送。请让对方重新邀请。');
    if (state().photoDraft !== draft) throw Error('请先处理暂存的照片。');
  }
  // Claim before checking the pair: the picker can return after disconnect.
  // Never let an old confirmation replace a newer photo.
  const retry = source && 'stage' in source ? source : undefined;
  const draft = { file, pairId, boardOnly: source?.boardOnly, stage: 'preparing' } as const;
  if (state().photoDraft === retry && (!retry || retry.file === file)) set({ photoDraft: draft });
  try {
    check();
    // A newly confirmed board was scaled for this pair before preview.
    // Recheck metadata, but do not run a second lossy JPEG pass. Retries
    // may use a different transport and always go through normal preparation.
    const scaledBoard = source?.boardOnly && !retry;
    const photo = await preparePhoto(file, state().mode === 'bluetooth' && !scaledBoard);
    check();
    const recipient = link();
    if (asked?.anchored) return await recipient.replyPhoto(photo, asked.id);
    const id = await recipient.offer(photo, 'photo');
    if (asked && state().asked === asked) forgetQuestion();
    return id;
  } catch (e) {
    if (state().photoDraft === draft) set({ photoDraft: trackPhoto(draft) });
    throw e;
  }
}
export const inFlight = (s?: FileState) => s?.state === 'waiting' || s?.state === 'progress';
export const transferPending = () => inFlight(state().to) || inFlight(state().from);
