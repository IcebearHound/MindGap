import { platform, call } from '../../core/native.ts';
import type { Wire } from '../wire.ts';
import { openTransport } from '../bluetooth/transport.ts';

type WinEvent =
  | { type: 'device'; token: string; choice: string; dbm: number }
  | { type: 'closed'; token: string; reason?: string }
  | { type: 'frame'; token: string; value: string; ticket: number };

const desktop = () =>
  typeof window !== 'undefined' && !!(window as Window & { chrome?: { webview?: unknown } }).chrome?.webview;
export async function windowsBleSupported(): Promise<boolean> {
  if (!desktop()) return false;
  try {
    return (
      platform === 'windows' &&
      (await call<{ supported: boolean }>('ble.supported', {}, 4000)).supported === true
    );
  } catch {
    return false;
  }
}

// Called only by the Windows "find a phone" action. Probing support never
// starts a scan; a single anonymous candidate must still be selected.
export function connectWindowsBle(signal: AbortSignal, status: (text: string) => void): Promise<Wire> {
  return openTransport('central', signal, async (port) => {
    if (!desktop()) throw Error('请在知隙 Windows 客户端中使用电脑蓝牙。');
    const { choosePhone } = await import('./chooser.tsx');
    if (!port.active()) return;
    if (platform !== 'windows') throw Error('请在知隙 Windows 客户端中使用电脑蓝牙。');
    const token = crypto.randomUUID();
    const picker = choosePhone();
    const leave = () => port.fail(Error('窗口已离开，蓝牙连接已关闭。'));
    const event = (e: Event) => {
      const msg = (e as CustomEvent<WinEvent>).detail;
      if (!port.active() || msg?.token !== token) return;
      try {
        if (msg.type === 'closed') port.fail(Error(msg.reason || '手机蓝牙已断开。'));
        else if (msg.type === 'device') picker.update(msg.choice, msg.dbm);
        else if (msg.type === 'frame') {
          if (
            typeof msg.value !== 'string' ||
            !msg.value ||
            msg.value.length > 684 ||
            !Number.isInteger(msg.ticket)
          )
            throw Error('收到无效的蓝牙分片。');
          const bytes = Uint8Array.from(atob(msg.value), (s) => s.charCodeAt(0));
          void call('ble.accept', { token, ticket: msg.ticket }, 10000).catch(port.fail);
          port.receive(bytes);
        }
      } catch (error) {
        port.fail(error);
      }
    };
    window.addEventListener('mg-ble', event);
    window.addEventListener('pagehide', leave);
    port.cleanup(() => {
      window.removeEventListener('mg-ble', event);
      window.removeEventListener('pagehide', leave);
      picker.dismiss();
      void call('ble.stop', { token }, 5000).catch(() => {});
    });
    status('正在查找已开启配对的知隙手机…');
    if (!port.active()) return;
    // Closing the chooser during adapter initialization must stop the native
    // request now, rather than waiting for the radio to answer.
    const selected = picker.result.then((id) => {
      if (!id) throw new DOMException('已取消选择手机。', 'AbortError');
      return id;
    });
    const [choice] = await Promise.all([selected, call('ble.scan', { token }, 10000)]);
    if (!port.active()) return;
    status('正在连接手机并订阅蓝牙数据…');
    if (!port.active()) return;
    await call('ble.connect', { token, choice }, 33000);
    if (!port.active()) return;
    status('正在核对蓝牙传输协议…');
    port.start(async (frame) => {
      await call('ble.write', { token, value: btoa(String.fromCharCode(...frame)) }, 14000);
    });
  });
}
