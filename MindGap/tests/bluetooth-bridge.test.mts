import assert from 'node:assert/strict';
import test from 'node:test';
const adapters = () => import('../studio/src/link/bluetooth/index.ts');
const service = '8dd5a100-93ed-4d50-b475-18095f2e4d47';
const rx = '8dd5a101-93ed-4d50-b475-18095f2e4d47';
const tx = '8dd5a102-93ed-4d50-b475-18095f2e4d47';
const noStatus = () => {};
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test('模拟双端：浏览器 GATT 选择与指示、Android 原生消息、写响应背压和生命周期', async (t) => {
  const ctrl = new AbortController();
  const { signal } = ctrl;
  function replace(target: object, key: string, value: unknown) {
    const desc = Object.getOwnPropertyDescriptor(target, key);
    t.after(() => {
      if (desc) Object.defineProperty(target, key, desc);
      else Reflect.deleteProperty(target, key);
    });
    Object.defineProperty(target, key, { value, configurable: true });
  }
  t.after(() => ctrl.abort());
  // Two independent adapters. A write remains pending until the corresponding
  // ble.accept is posted back through the actual native.ts request dispatcher.
  let token = '',
    ticket = 0;
  let selected = 0,
    disconnected = 0,
    stopped = 0,
    indications = 0;
  let pendingWrite: (() => void) | undefined;
  let permissionDenied = false;
  let start!: () => void;
  const started = new Promise<void>((r) => (start = r));
  const operations: string[] = [];
  const host = Object.assign(new EventTarget(), {
    setTimeout,
    clearTimeout,
    MindGapNative: {
      postMessage(json: string) {
        const { id, op, data } = JSON.parse(json);
        operations.push(op);
        function reply(data: object = {}, error?: string) {
          queueMicrotask(() => dispatch({ id, ok: !error, data, error }));
        }
        if (op === 'ble.supported') {
          reply({ supported: true });
          return;
        }
        if (op === 'ble.start') {
          if (permissionDenied) {
            reply({}, '请允许附近设备。');
            return;
          }
          token = data.token;
          reply();
          start();
          return;
        }
        if (op === 'ble.stop') {
          stopped++;
          reply();
          return;
        }
        assert.equal(data.token, token);
        if (op === 'ble.accept') {
          assert.equal(data.ticket, ticket);
          const sent = pendingWrite;
          pendingWrite = undefined;
          sent!();
          reply();
          return;
        }
        assert.equal(op, 'ble.write');
        const value = Buffer.from(data.value, 'base64');
        assert.ok(value.length <= 128);
        const padded = new Uint8Array(value.length + 9);
        padded.set(value, 4);
        indication.value = new DataView(padded.buffer, 4, value.length);
        indication.dispatchEvent(new Event('characteristicvaluechanged'));
        indications++;
        reply();
      },
    },
  });
  function dispatch(detail: object) {
    host.dispatchEvent(new CustomEvent('mindgap-native', { detail }));
  }
  function nativeEvent(data: object) {
    dispatch({ event: 'ble', data: { token, ...data } });
  }
  const indication = Object.assign(new EventTarget(), {
    value: new DataView(new ArrayBuffer(0)),
    properties: { indicate: true },
    async startNotifications() {
      nativeEvent({ type: 'open', maxFrame: 128 });
    },
  });
  const writing = {
    properties: { write: true },
    async writeValueWithResponse(raw: ArrayBuffer) {
      assert.ok(!pendingWrite);
      assert.ok(raw.byteLength <= 128);
      return new Promise<void>((resolve) => {
        pendingWrite = resolve;
        nativeEvent({ type: 'frame', ticket: ++ticket, value: Buffer.from(raw).toString('base64') });
      });
    },
  };
  const gatt = {
    async connect() {
      return this;
    },
    disconnect() {
      disconnected++;
    },
    async getPrimaryService(id: string) {
      assert.equal(id, service);
      return {
        async getCharacteristic(uuid: string) {
          if (uuid === rx) return writing;
          assert.equal(uuid, tx);
          return indication;
        },
      };
    },
  };
  const device = Object.assign(new EventTarget(), { gatt });
  const browser = {
    async requestDevice(options: unknown) {
      selected++;
      assert.deepEqual(options, { filters: [{ services: [service] }] });
      return device;
    },
  };
  replace(globalThis, 'window', host);
  replace(globalThis, 'isSecureContext', true);
  replace(globalThis.navigator, 'bluetooth', browser);
  const { advertiseBle, androidBleSupported, connectWebBle, webBleSupported } = await adapters();
  assert.equal(webBleSupported(), true);
  assert.equal(await androidBleSupported(), true);
  assert.deepEqual(operations, ['ble.supported']);
  const phonePromise = advertiseBle(signal, noStatus);
  await started;
  assert.ok(token);
  nativeEvent({ token: 'stale', type: 'closed' });
  const webPromise = connectWebBle(signal, noStatus);
  assert.equal(selected, 1, 'requestDevice must run in the click handler before any await');
  const [pc, phone] = await Promise.all([webPromise, phonePromise]);
  await phone.send(Uint8Array.of(10));
  const toPhone: Uint8Array[] = [],
    toPc: Uint8Array[] = [],
    closed: (string | undefined)[] = [];
  pc.subscribe(
    (v) => toPc.push(v),
    (reason) => closed.push(reason),
  );
  phone.subscribe(
    (v) => toPhone.push(v),
    (reason) => closed.push(reason),
  );
  const a = Uint8Array.from({ length: 16384 }, (_, i) => i & 255);
  const b = Uint8Array.from({ length: 16384 }, (_, i) => 255 - (i & 255));
  await Promise.all([pc.send(a), phone.send(b)]);
  assert.deepEqual(toPhone, [a]);
  assert.deepEqual(toPc, [Uint8Array.of(10), b]);
  const fragments = Math.ceil(a.length / (128 - 7));
  assert.equal(ticket, 1 + fragments + 2); // HELLO, data, two packet ACKs
  assert.equal(indications, 1 + 1 + fragments + 1);
  assert.equal(pendingWrite, undefined);
  device.dispatchEvent(new Event('gattserverdisconnected'));
  await tick();
  assert.equal(disconnected, 1);
  assert.match(closed[0]!, /已断开/);
  host.dispatchEvent(new Event('pagehide'));
  await tick();
  assert.equal(stopped, 1);
  assert.match(closed[1]!, /页面已离开/);
  phone.close();
  pc.close();
  ctrl.abort();
  assert.equal(stopped, 1);
  assert.equal(disconnected, 1);

  permissionDenied = true;
  await assert.rejects(advertiseBle(new AbortController().signal, noStatus), /附近设备/);
  assert.equal(stopped, 2);
});

test('不安全上下文、选择器取消、权限错误和已取消会话不继续连接', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const secure = Object.getOwnPropertyDescriptor(globalThis, 'isSecureContext');
  const nav = Object.getOwnPropertyDescriptor(globalThis.navigator, 'bluetooth');
  t.after(() => {
    for (const [target, key, descriptor] of [
      [globalThis, 'window', original],
      [globalThis, 'isSecureContext', secure],
      [globalThis.navigator, 'bluetooth', nav],
    ] as const) {
      if (descriptor) Object.defineProperty(target, key, descriptor);
      else Reflect.deleteProperty(target, key);
    }
  });
  let error = 'NotFoundError',
    chosen = 0,
    late = false,
    opened = false,
    available = true;
  const bluetooth = {
    async getAvailability() {
      return available;
    },
    async requestDevice() {
      chosen++;
      if (late)
        return {
          gatt: {
            connect() {
              opened = true;
            },
          },
        };
      throw new DOMException('', error);
    },
  };
  const ctrl = new AbortController();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  Object.defineProperty(globalThis.navigator, 'bluetooth', { configurable: true, value: bluetooth });
  Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: false });
  const { androidBleSupported, connectWebBle, webBleSupported } = await adapters();
  assert.equal(webBleSupported(), false);
  assert.equal(await androidBleSupported(), false);
  await assert.rejects(connectWebBle(ctrl.signal, noStatus), /HTTPS/);
  assert.equal(chosen, 0);
  Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: true });
  await assert.rejects(connectWebBle(ctrl.signal, noStatus), /没有选择/);
  available = false;
  await assert.rejects(connectWebBle(ctrl.signal, noStatus), /开关/);
  error = 'SecurityError';
  await assert.rejects(connectWebBle(ctrl.signal, noStatus), /权限/);
  late = true;
  const p = connectWebBle(ctrl.signal, noStatus);
  ctrl.abort();
  await assert.rejects(p, { name: 'AbortError' });
  await tick();
  assert.equal(chosen, 4);
  assert.equal(opened, false);
});
