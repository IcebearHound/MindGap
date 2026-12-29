import assert from 'node:assert/strict';
import { test } from 'node:test';
import { androidLevel, micWatch, peakMeter, webLevel } from '../studio/src/core/micLevel.ts';

test('数字峰值电平区分无读数、静音及满量程，视觉和读屏使用同一范围', () => {
  for (const unknown of [undefined, NaN, -0.01, Infinity]) assert.equal(peakMeter(unknown), undefined);
  for (const silent of [0, 0.00099]) {
    const m = peakMeter(silent)!;
    assert.equal(m.db, -60);
    assert.equal(m.bars, 0);
    assert.match(m.text, /接近静音/);
  }
  assert.equal(peakMeter(0.001)!.bars, 1);
  assert.equal(peakMeter(0.01)!.db, -40);
  assert.equal(peakMeter(0.1)!.db, -20);
  assert.equal(peakMeter(0.5)!.db, -6);
  assert.match(peakMeter(0.5)!.text, /低 6 分贝/);
  for (const peak of [0.99, 1, 1.01]) {
    assert.equal(peakMeter(peak)!.db, 0);
    assert.equal(peakMeter(peak)!.bars, 18);
  }
});

const active = { id: 'take', running: true, starting: false, paused: false, elapsed: 700, level: 0 };
test('Android 只相信本次、正在录制且有读数的快照，缺字段不是静音', () => {
  assert.deepEqual(androidLevel(active, 'take'), { ms: 700, peak: 0 });
  assert.equal(androidLevel({ ...active, level: 32767 }, 'take')?.peak, 1);
  for (const bad of [
    { id: 'other' },
    { starting: true },
    { running: false },
    { paused: true },
    { paused: undefined },
    { elapsed: undefined },
    { elapsed: NaN },
    { level: undefined },
    { level: NaN },
    { level: -1 },
    { level: Infinity },
  ]) {
    assert.equal(androidLevel({ ...active, ...bad }, 'take'), undefined);
  }
});

test('Web 和 Windows 以浮点峰值为准；音频上下文暂停、读数缺失或失败时不猜电平', () => {
  const analyser = {
    context: { state: 'running', currentTime: 0.5 },
    fftSize: 4,
    getFloatTimeDomainData: (frame: Float32Array) => frame.set([-0.125, 0.06, 0, 0]),
  };
  const read = () => webLevel(analyser as unknown as AnalyserNode);
  assert.deepEqual(read(), { ms: 500, peak: 0.125 });
  analyser.getFloatTimeDomainData = (frame) => {
    frame.fill(-0.00001);
  };
  assert.ok(read()!.peak < 0.001);
  analyser.context.state = 'suspended';
  assert.equal(read(), undefined);
  analyser.context.state = 'running';
  analyser.getFloatTimeDomainData = () => {};
  assert.equal(read(), undefined);
  analyser.getFloatTimeDomainData = () => {
    throw Error('meter unavailable');
  };
  assert.equal(read(), undefined);
  assert.equal(webLevel(), undefined);
});

function foreground() {
  const mic = micWatch();
  let now = 0;
  const read = (peak: number, ms = now) => {
    const warning = mic.observe({ ms, peak }, now);
    now += 200;
    return warning;
  };
  return { mic, read, now: () => now };
}

test('需要连续 12 秒极低输入；一声碰撞不关闭提醒，持续输入会自动解除', () => {
  const { read } = foreground();
  for (let i = 0; i < 60; i++) assert.equal(read(0), false);
  assert.equal(read(0.001), false);
  for (let i = 0; i < 60; i++) assert.equal(read(0.0004), false);
  assert.equal(read(0), true);
  assert.equal(read(0.35), true);
  assert.equal(read(0), true);
  assert.equal(read(0.06), true);
  assert.equal(read(0.08), true);
  assert.equal(read(0.03), false);
  for (let i = 0; i < 120; i++) assert.equal(read(i % 4 ? 0 : 0.003), false);
});

test('暂停、重新可见、读取中断或时钟跳变后，从下一段连续读数重新判断', () => {
  for (const [interruption, ms] of [
    ['reset', 12000],
    ['source jump', 60000],
    ['poll jump', 12000],
    ['stalled', 11800],
    ['backwards', 10],
  ] as const) {
    const { mic, read, now } = foreground();
    for (let i = 0; i < 60; i++) assert.equal(read(0), false);
    const wall = now() + (interruption === 'poll jump' ? 60000 : 0);
    if (interruption === 'reset') assert.equal(mic.observe(undefined, wall), false);
    for (let delta = 0; delta < 12000; delta += 200) {
      assert.equal(mic.observe({ ms: ms + delta, peak: 0 }, wall + delta), false, interruption);
    }
    assert.equal(mic.observe({ ms: ms + 12000, peak: 0 }, wall + 12000), true);
    assert.equal(mic.observe(undefined, wall + 12200), false);
  }
});

test('即使轮询计时已够 12 秒，音频时钟也要走满 12 秒', () => {
  const { read } = foreground();
  for (let i = 0; i <= 60; i++) assert.equal(read(0, i * 199), false);
  assert.equal(read(0, 61 * 199), true);
});

test('忽略 5 分钟只影响当前录音，跨暂停仍生效；忽略到期时不能用后台时间补足观察窗口', () => {
  const { mic, read, now } = foreground();
  for (let i = 0; i < 60; i++) read(0);
  assert.equal(read(0), true);
  mic.ignore(now());
  assert.equal(mic.observe(undefined, now()), false);
  for (let i = 0; i < 1500; i++) assert.equal(read(0), false);
  assert.equal(read(0), true);
  mic.ignore(now());
  assert.equal(mic.observe({ ms: now() + 400000, peak: 0 }, now() + 400000), false);
  const next = foreground();
  for (let i = 0; i < 60; i++) next.read(0);
  assert.equal(next.read(0), true);
});
