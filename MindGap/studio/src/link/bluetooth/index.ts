import { call, isAndroid } from '../../core/native.ts';
import type { Wire } from '../wire.ts';
import { serviceId, receiveId, indicateId, openTransport } from './transport.ts';

type Status = (text: string) => void;
// Web Bluetooth remains optional. Keep the structural types local to this
// adapter instead of adding it to every browser's Navigator interface.
type Characteristic = EventTarget & {
  value?: DataView;
  properties: { write: boolean; indicate: boolean };
  startNotifications: () => Promise<unknown>;
  writeValueWithResponse: (data: ArrayBuffer) => Promise<void>;
};
type Server = {
  connect: () => Promise<Server>;
  disconnect: () => void;
  getPrimaryService: (
    uuid: string,
  ) => Promise<{ getCharacteristic: (id: string) => Promise<Characteristic> }>;
};
type Device = EventTarget & { gatt?: Server };
type BrowserBle = {
  requestDevice: (opts: { filters: { services: string[] }[] }) => Promise<Device>;
  getAvailability?: () => Promise<boolean>;
};
function browser() {
  return (globalThis.navigator as (Navigator & { bluetooth?: BrowserBle }) | undefined)?.bluetooth;
}

export function webBleSupported(): boolean {
  return globalThis.isSecureContext === true && typeof browser()?.requestDevice === 'function';
}

export async function androidBleSupported(): Promise<boolean> {
  if (typeof window === 'undefined' || !('MindGapNative' in window)) return false;
  try {
    return isAndroid && (await call<{ supported: boolean }>('ble.supported', {}, 3500)).supported;
  } catch {
    return false;
  }
}

function browserError(error: unknown, phase: string) {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotFoundError' && phase === '选择设备')
    return Error('没有选择手机。请在安卓知隙开启蓝牙配对后再试。');
  if (name === 'SecurityError' || name === 'NotAllowedError')
    return Error('网页未获得蓝牙权限。请在 HTTPS 页面直接点连接，并检查浏览器的蓝牙权限。');
  if (name === 'NotSupportedError') return Error('当前浏览器或电脑不支持此蓝牙操作，可改用局域网。');
  if (name === 'NotFoundError') return Error('未找到知隙蓝牙服务，请确认手机应用版本并重新配对。');
  return Error('蓝牙' + phase + '失败，请确认两端已开启蓝牙、手机在附近且知隙仍处于前台。');
}

export function connectWebBle(signal: AbortSignal, status: Status): Promise<Wire> {
  return openTransport('central', signal, async (port) => {
    const ble = browser();
    if (!ble || !webBleSupported())
      throw Error('请在支持 Web Bluetooth 的 HTTPS 浏览器中连接，或改用局域网。');
    const leave = () => port.fail(Error('页面已离开，蓝牙连接已关闭。'));
    window.addEventListener('pagehide', leave);
    port.cleanup(() => window.removeEventListener('pagehide', leave));
    let phase = '选择设备';
    try {
      status('请在浏览器中选择正在配对的安卓手机');
      if (!port.active()) return;
      // Keep requestDevice in the originating click, before the first await.
      const device = await ble.requestDevice({ filters: [{ services: [serviceId] }] });
      if (!port.active()) return;
      const gatt = device.gatt;
      if (!gatt) throw new DOMException('', 'NotSupportedError');
      phase = '连接';
      status('正在连接手机的蓝牙服务…');
      const lost = () => port.fail(Error('手机蓝牙已断开，请重新配对。'));
      device.addEventListener('gattserverdisconnected', lost);
      port.cleanup(() => {
        device.removeEventListener('gattserverdisconnected', lost);
        gatt.disconnect();
      });
      if (!port.active()) return;
      const server = await gatt.connect();
      if (!port.active()) {
        server.disconnect();
        return;
      }
      phase = '发现服务';
      const service = await server.getPrimaryService(serviceId);
      if (!port.active()) return;
      const rx = await service.getCharacteristic(receiveId);
      if (!port.active()) return;
      const tx = await service.getCharacteristic(indicateId);
      if (!port.active()) return;
      if (!tx.properties.indicate || !rx.properties.write || typeof rx.writeValueWithResponse !== 'function')
        throw new DOMException('', 'NotSupportedError');
      const read = () => {
        const value = tx.value;
        if (!value) {
          port.fail(Error('未收到有效的蓝牙数据。'));
          return;
        }
        port.receive(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
      };
      tx.addEventListener('characteristicvaluechanged', read);
      port.cleanup(() => tx.removeEventListener('characteristicvaluechanged', read));
      phase = '订阅手机数据';
      await tx.startNotifications();
      if (!port.active()) return;
      status('正在核对蓝牙传输协议…');
      port.start(async (bytes) => {
        try {
          await rx.writeValueWithResponse(bytes.slice().buffer);
        } catch (error) {
          throw browserError(error, '发送');
        }
      });
    } catch (error) {
      // Query availability only to explain a failed chooser, never before
      // requestDevice: awaiting a probe first can consume the user gesture.
      if (
        port.active() &&
        phase === '选择设备' &&
        error instanceof Error &&
        error.name === 'NotFoundError' &&
        ble.getAvailability
      ) {
        const available = await ble.getAvailability().catch(() => undefined);
        if (available === false)
          throw Error('浏览器无法使用电脑的蓝牙设备。请检查蓝牙开关和权限，或改用局域网。');
      }
      throw browserError(error, phase);
    }
  });
}

type NativeFrame = {
  token: string;
  type: 'open' | 'frame' | 'closed';
  maxFrame?: number;
  ticket?: number;
  value?: string;
  reason?: string;
};

export function advertiseBle(signal: AbortSignal, status: Status): Promise<Wire> {
  return openTransport('peripheral', signal, async (port) => {
    if (typeof window === 'undefined' || !('MindGapNative' in window))
      throw Error('请在安卓知隙客户端开启蓝牙配对。');
    if (!port.active()) return;
    if (!isAndroid) throw Error('请在安卓知隙客户端开启蓝牙配对。');
    const token = crypto.randomUUID();
    let opened = false;
    const send = async (v: Uint8Array) => {
      await call('ble.write', { token, value: btoa(String.fromCharCode(...v)) });
    };
    const event = (e: Event) => {
      const msg = (e as CustomEvent<NativeFrame>).detail;
      if (!port.active() || msg?.token !== token) return;
      try {
        if (msg.type === 'closed') port.fail(Error(msg.reason || '蓝牙已断开。'));
        else if (msg.type === 'open') {
          opened = true;
          status('已连接电脑，正在核对蓝牙传输协议…');
          port.start(send, msg.maxFrame);
        } else if (msg.type === 'frame') {
          const value = msg.value;
          if (!value || value.length > 684 || !Number.isInteger(msg.ticket))
            throw Error('收到无效蓝牙分片。');
          const raw = atob(value);
          // Acknowledge receipt in the WebView before Android grants the next
          // ATT write. Slow UI work cannot grow an unbounded native event queue.
          void call('ble.accept', { token, ticket: msg.ticket }).catch(port.fail);
          port.receive(Uint8Array.from(raw, (s) => s.charCodeAt(0)));
        }
      } catch (error) {
        port.fail(error);
      }
    };
    const leave = () => port.fail(Error('页面已离开，蓝牙连接已关闭。'));
    window.addEventListener('mg-ble', event);
    window.addEventListener('pagehide', leave);
    port.cleanup(() => {
      window.removeEventListener('mg-ble', event);
      window.removeEventListener('pagehide', leave);
      void call('ble.stop', { token }, 5000).catch(() => {});
    });
    status('请允许知隙连接附近设备，保持手机在前台');
    if (!port.active()) return;
    await call('ble.start', { token }, 145000);
    if (port.active() && !opened) status('蓝牙配对已开启，请在电脑上选择这台手机');
  });
}
