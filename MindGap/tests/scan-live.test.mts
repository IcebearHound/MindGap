import test from 'node:test';
import assert from 'node:assert/strict';
import QR from 'qrcode';
import { readValue } from '../studio/src/network/scan/value.ts';
import { cameraMessage, scan } from '../studio/src/network/scan/camera.ts';
import { pack, type Signal } from '../studio/src/link/wifi/signal.ts';
import { bridgePin, bridgePrefix } from '../studio/src/link/room.ts';

// Fixed local fixtures only. No login, key generation or peer connection.
const key = 'MG1.demo_1.' + 'A'.repeat(43);
const pin = '1234-5678-9ABC-DEFH';
const offer = (): Signal => ({
  type: 'offer',
  session: 'K'.repeat(22),
  user: 'fixture',
  pwd: 'A'.repeat(24),
  mid: '0',
  fingerprint: 'C'.repeat(64),
  setup: 'actpass',
  sctp: 5000,
  max: 16384,
  until: Date.now() + 175000,
  hosts: Array.from({ length: 20 }, (_, i) => ['fda1:f2da:2da1:33aa::' + (i + 1), 63211, 12345678]),
});

test('扫码区分密钥、短码和离线码，不填入外部地址或把内容带进错误', () => {
  assert.equal(readValue(' \n' + key + '\n', { kind: 'key' }), key);
  assert.equal(readValue(pin, { kind: 'join' }), pin);
  assert.equal(readValue('123456789ABCDEFG', { kind: 'join' }), '123456789ABCDEFG');
  assert.throws(() => readValue(key, { kind: 'join' }), /账号密钥/);
  assert.throws(() => readValue(pin, { kind: 'key' }), /知隙账号/);
  assert.throws(() => readValue(key.slice(0, -1) + 'B', { kind: 'key' }), /完整/);
  for (const invalid of [
    'https://example.invalid/do-not-print',
    'javascript:location.reload()',
    'MGW1.%%%',
    'MG1.secret.invalid',
    'A'.repeat(1700),
    'bad123',
  ]) {
    for (const kind of ['join', 'key'] as const) {
      assert.throws(
        () => readValue(invalid, { kind }),
        (e) => e instanceof Error && !e.message.includes(invalid),
      );
    }
  }
});
test('跨网须显式选择，局域网码、跨网码与登录密钥不能混扫', () => {
  const relay = bridgePrefix + pin;
  assert.equal(readValue(relay, { kind: 'bridge' }), relay);
  assert.equal(bridgePin(relay), bridgePin(pin.toLowerCase().replaceAll('-', ' ')));
  assert.throws(() => readValue(relay, { kind: 'join' }), /跨网/);
  assert.throws(() => readValue(pin, { kind: 'bridge' }), /跨网/);
  assert.throws(() => readValue(pack(offer()), { kind: 'bridge' }), /跨网/);
  assert.throws(() => readValue(key, { kind: 'bridge' }), /账号密钥/);
  assert.throws(() => readValue(relay, { kind: 'key' }), /账号密钥/);
  assert.throws(() => bridgePin(bridgePrefix + pin + '.extra'), /跨网/);
});

test('长码沿用局域网协议校验：区分邀请、回应、过期与另一场配对', () => {
  const signal = offer(),
    invitation = pack(signal);
  assert.ok(invitation.length > 1200);
  const target = { kind: 'reply' as const, offer: invitation };
  const answer: Signal = { ...signal, type: 'answer', setup: 'active', fingerprint: 'D'.repeat(64) };
  const reply = pack(answer);
  assert.equal(readValue(invitation, { kind: 'join' }), invitation);
  assert.equal(readValue(reply, target), reply);
  assert.throws(() => readValue(pin, target), /回应码/);
  assert.throws(() => readValue(reply, { kind: 'join' }), /邀请/);
  assert.throws(() => readValue(invitation, target), /回应/);
  for (const diff of [
    { session: 'X'.repeat(22) },
    { until: signal.until + 1000 },
    { mid: '1' },
    { fingerprint: signal.fingerprint },
  ]) {
    assert.throws(() => readValue(pack({ ...answer, ...diff }), target), /不属于当前邀请/);
  }
  const expired = Buffer.from(invitation.slice(5), 'base64url').toString().replace(String(signal.until), '1');
  const stale = 'MGW1.' + Buffer.from(expired).toString('base64url');
  assert.throws(() => readValue(stale, { kind: 'join' }), /已过期/);
});
test('实际扫码 worker 从合成像素读取短码、长码与合成密钥', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'self');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'self', previous);
    else Reflect.deleteProperty(globalThis, 'self');
  });
  let result = '';
  const worker = {
    onmessage: undefined as undefined | ((e: { data: Partial<ImageData> }) => void),
    postMessage: (s: string) => {
      result = s;
    },
  };
  Object.defineProperty(globalThis, 'self', { value: worker, configurable: true });
  await import('../studio/src/network/scan/frame.worker.ts');
  for (const text of [pin, pack(offer()), key]) {
    const { size, data } = QR.create(text, { errorCorrectionLevel: 'M' }).modules;
    const scale = 5,
      n = (size + 8) * scale,
      rgba = new Uint8ClampedArray(n * n * 4).fill(255);
    for (let i = 0; i < data.length; i++) {
      if (!data[i]) continue;
      const x = ((i % size) + 4) * scale,
        y = (Math.floor(i / size) + 4) * scale;
      for (let h = 0; h < scale; h++)
        for (let w = 0; w < scale; w++) {
          const p = ((h + y) * n + x + w) * 4;
          rgba[p] = rgba[p + 1] = 20;
          rgba[p + 2] = 40;
        }
    }
    worker.onmessage!({ data: { width: n, height: n, data: rgba } });
    assert.equal(result === text, true, 'unexpected decoded QR text');
  }
});
test('权限错误不透出浏览器原始信息；退出时迟到的授权只释放，不启用取景', async (t) => {
  for (const [name, message] of [
    ['SecurityError', /权限/],
    ['NotFoundError', /没有找到/],
    ['NotReadableError', /占用/],
  ] as const) {
    const result = cameraMessage(new DOMException('private', name));
    assert.match(result, message);
    assert.ok(!result.includes('private'));
  }
  function fake(target: object, name: string, value: unknown) {
    const prev = Object.getOwnPropertyDescriptor(target, name);
    Object.defineProperty(target, name, { configurable: true, value });
    t.after(() => {
      if (prev) Object.defineProperty(target, name, prev);
      else Reflect.deleteProperty(target, name);
    });
  }
  const win = Object.assign(new EventTarget(), { isSecureContext: true, setTimeout });
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    createElement: () => ({ getContext: () => ({}) }),
  });
  let grant!: (value: unknown) => void;
  const delayed = new Promise<unknown>((r) => (grant = r));
  fake(globalThis, 'window', win);
  fake(globalThis, 'document', doc);
  fake(navigator, 'mediaDevices', {
    getUserMedia: (constraints: MediaStreamConstraints) => {
      assert.equal(constraints.audio, false);
      return delayed;
    },
  });
  let released = 0,
    played = 0,
    result = 0;
  const stop = () => released++;
  const video = Object.assign(new EventTarget(), {
    pause() {},
    play() {
      played++;
    },
  });
  const unexpected = () => result++;
  const dispose = scan(
    video as unknown as HTMLVideoElement,
    { kind: 'join' },
    { ready: unexpected, failed: unexpected, warning: unexpected, found: unexpected },
  );
  dispose();
  dispose();
  grant({ getTracks: () => [{ stop }, { stop }] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(released, 2);
  assert.equal(played, 0);
  assert.equal(result, 0);
});
