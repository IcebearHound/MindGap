import type { Wire } from '../wire.ts';
import { WifiWire } from './wifi-wire.ts';
import { family, fromLocal, pack, remote, round, unpack, type Signal } from './signal.ts';

type Status = (s: string) => void;
const seen = new Map<string, number>();
export const wifiPeerClosed = '另一台设备已关闭连接。';
const cancelled = () => new DOMException('已取消 Wi-Fi 配对。', 'AbortError');
const timeout = () => Error('Wi-Fi 配对超时，请确认两台设备在同一局域网并重新配对。');
const unreachable = () =>
  Error('未能直连。请确认两端使用同一 Wi-Fi，网络允许设备互访，且浏览器有本地网络权限。');

export function wifiSupported(): boolean {
  return (
    typeof RTCPeerConnection === 'function' &&
    typeof RTCPeerConnection.prototype.createDataChannel === 'function' &&
    typeof globalThis.crypto?.getRandomValues === 'function'
  );
}

function available(signal: AbortSignal) {
  if (signal.aborted) throw cancelled();
  if (!wifiSupported()) throw Error('当前浏览器不支持 Wi-Fi 直连，请更新浏览器或 WebView。');
}

function session(signal: AbortSignal, status: Status, until: number) {
  let pc: RTCPeerConnection | undefined;
  let dc: RTCDataChannel;
  try {
    pc = new RTCPeerConnection({ iceServers: [], iceCandidatePoolSize: 0 });
    dc = pc.createDataChannel('MindGap', { negotiated: true, id: 0, ordered: true, protocol: 'mg-wire-v1' });
  } catch {
    pc?.close();
    throw Error('无法创建本地数据通道，请更新 WebView 或检查网络权限。');
  }
  const peer = pc;
  let issue: Error | undefined;
  let open = false;
  let onClose!: (error: Error) => void;
  const closed = new Promise<Error>((resolve) => {
    onClose = resolve;
  });
  let onOpen!: (wire: Wire) => void;
  const ready = new Promise<Wire>((resolve) => {
    onOpen = resolve;
  });
  let onGather!: (v: void) => void;
  const gathered = new Promise<void>((resolve) => {
    onGather = resolve;
  });
  let deadline = setTimeout(() => stop(timeout()), Math.min(15_000, Math.max(0, until - Date.now())));
  let disconnect: ReturnType<typeof setTimeout> | undefined;
  const abort = () => stop(cancelled());
  const wire = new WifiWire(dc, stop);
  function stop(reason: Error, graceful = false) {
    if (issue) return;
    issue = reason;
    clearTimeout(deadline);
    clearTimeout(disconnect);
    signal.removeEventListener('abort', abort);
    peer.onicegatheringstatechange = null;
    peer.onicecandidate = null;
    peer.onconnectionstatechange = peer.oniceconnectionstatechange = null;
    peer.ondatachannel = null;
    dc.onopen = dc.onclose = dc.onerror = null;
    // A normal close allows previously queued SCTP messages to leave first.
    if (graceful && dc.readyState === 'open') {
      const timer = setTimeout(() => peer.close(), 2500);
      dc.onclose = () => {
        clearTimeout(timer);
        peer.close();
      };
      dc.close();
    } else {
      dc.close();
      peer.close();
    }
    onClose(reason);
    wire.finish(reason);
    if (!open && reason.name !== 'AbortError') status(reason.message);
  }
  function ensure() {
    if (issue) throw issue;
    if (signal.aborted) throw cancelled();
  }
  function network() {
    const states = [peer.iceConnectionState, peer.connectionState];
    if (states.some((s) => s === 'failed' || s === 'closed')) {
      stop(open ? Error('Wi-Fi 连接已中断。') : unreachable());
      return;
    }
    if (states.includes('disconnected')) {
      disconnect ??= setTimeout(() => stop(Error('另一台设备已离线，请重新配对。')), 8000);
    } else {
      clearTimeout(disconnect);
      disconnect = undefined;
    }
  }
  peer.onconnectionstatechange = peer.oniceconnectionstatechange = network;
  peer.onicegatheringstatechange = () => {
    if (peer.iceGatheringState === 'complete') onGather();
  };
  peer.onicecandidate = (e) => {
    if (e.candidate === null) onGather();
  };
  peer.ondatachannel = (e) => {
    e.channel.close();
    stop(Error('收到未约定的数据通道，连接已关闭。'));
  };
  signal.addEventListener('abort', abort, { once: true });
  dc.onerror = () => stop(Error('Wi-Fi 数据通道出错，请重新配对。'));
  dc.onclose = () => stop(Error(wifiPeerClosed));
  dc.onopen = () => {
    if (issue) return;
    if (peer.sctp && peer.sctp.maxMessageSize < 16384) {
      stop(Error('对方设备不支持完整的数据包。'));
      return;
    }
    open = true;
    clearTimeout(deadline);
    onOpen(wire);
    status('Wi-Fi 直连已建立');
  };
  async function guard<T>(work: () => Promise<T>) {
    ensure();
    try {
      const value = await Promise.race([
        work(),
        closed.then((reason) => {
          throw reason;
        }),
      ]);
      ensure();
      return value;
    } catch (error) {
      const reason =
        issue ?? (error instanceof Error && !(error instanceof DOMException) ? error : unreachable());
      stop(reason);
      throw reason;
    }
  }
  async function gather(token: Pick<Signal, 'session' | 'until'>, offer?: Signal) {
    return guard(async () => {
      status('正在收集本地网络地址…');
      ensure();
      if (offer) await peer.setRemoteDescription(remote(offer));
      ensure();
      const init = offer ? await peer.createAnswer() : await peer.createOffer();
      ensure();
      await peer.setLocalDescription(init);
      // Only a finished local description contains all interfaces. Do not wait
      // for connectivity: the other side still needs this answer to start ICE.
      if (peer.iceGatheringState !== 'complete') await gathered;
      ensure();
      const local = fromLocal(peer.localDescription!, token);
      const code = pack(local);
      const networks = [...new Set(local.hosts.map(([h]) => family(h)))].join(' / ');
      clearTimeout(deadline);
      deadline = setTimeout(() => stop(timeout()), Math.max(0, until - Date.now()));
      status((offer ? '回应码已就绪' : '等待对方回应') + ' · ' + networks);
      return { code, local };
    });
  }
  function connect(answer?: Signal) {
    return guard(async () => {
      if (answer) {
        status('正在验证同网连接…');
        ensure();
        await peer.setRemoteDescription(remote(answer));
        ensure();
        if (!open) {
          clearTimeout(deadline);
          deadline = setTimeout(() => stop(timeout()), Math.max(0, Math.min(30_000, until - Date.now())));
        }
      }
      return ready;
    });
  }
  return { gather, connect, ensure };
}

export async function createOffer(
  signal: AbortSignal,
  status: Status,
): Promise<{ code: string; accept: (answer: string) => Promise<Wire> }> {
  available(signal);
  const token = round();
  const link = session(signal, status, token.until);
  const { local, code } = await link.gather(token);
  let used = false;
  return {
    code,
    async accept(input) {
      link.ensure();
      if (used) throw Error('这次配对已使用，请勿重复提交。');
      const answer = unpack(input, 'answer');
      if (
        answer.session !== token.session ||
        answer.until !== token.until ||
        answer.mid !== local.mid ||
        answer.fingerprint === local.fingerprint
      )
        throw Error('回应码不属于这次配对，请核对两端页面。');
      used = true;
      return link.connect(answer);
    },
  };
}

export async function joinOffer(
  input: string,
  signal: AbortSignal,
  status: Status,
): Promise<{ code: string; connected: Promise<Wire> }> {
  available(signal);
  const offer = unpack(input, 'offer');
  for (const [token, end] of seen) if (end <= Date.now()) seen.delete(token);
  if (seen.has(offer.session)) throw Error('这条邀请已在当前页面使用，请让对方重新生成。');
  if (seen.size >= 128) throw Error('短时间内配对请求过多，请稍后重试。');
  const link = session(signal, status, offer.until);
  seen.set(offer.session, offer.until);
  const { code } = await link.gather(offer, offer);
  const connected = link.connect();
  // A manual scan may be cancelled before the caller attaches its await.
  // Keep the original rejecting promise and status notification for the UI.
  void connected.catch(() => {});
  return { code, connected };
}
