import test from 'node:test';
import assert from 'node:assert/strict';
import { samplePeaks } from '../studio/src/core/samplePeaks.ts';

test('试音只显示实际样本，无法测量时不判断为安静', () => {
  assert.equal(samplePeaks(new Float32Array()), undefined);
  assert.equal(samplePeaks(new Float32Array(40).fill(NaN)), undefined);
  assert.equal(samplePeaks(new Float32Array(42).fill(Infinity)), undefined);
  const empty = samplePeaks(new Float32Array(120000));
  assert.equal(empty?.level, 'quiet');
  assert.deepEqual(empty?.peaks, Array(40).fill(0));
  assert.equal(samplePeaks(new Float32Array(120000).fill(-0.0009))?.level, 'quiet');
  assert.equal(samplePeaks(new Float32Array(120000).fill(-0.0015))?.level, 'other');
});

test('波形取绝对峰值，覆盖不整除的尾段，孤立脉冲不提示持续过高', () => {
  const sample = new Float32Array(10003);
  sample[0] = -0.5;
  sample[1] = 0.25;
  sample[sample.length - 1] = -1.2;
  const meter = samplePeaks(sample)!;
  assert.equal(meter.level, 'other');
  assert.deepEqual(meter.peaks, [0.5, ...Array(38).fill(0), 1]);
  sample.fill(-0.999, 300, 360);
  assert.equal(samplePeaks(sample)?.level, 'high');
  assert.equal(samplePeaks(new Float32Array(41).fill(0.1))?.level, 'other');
});
