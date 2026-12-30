import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { analyse, anchors, fps, judge, type Print } from '../studio/src/listen/acoustic.ts';
import { bookmark, findBookmark, summarize } from '../studio/src/listen/marks.ts';
import { pack, readBookmark } from '../studio/src/listen/bookmark.ts';
import { changedExample, clipFile, pcmSamples, testSignal, tick } from '../studio/src/listen/clip.ts';
import { extent, fillPauses, levels, nearest, passages, quietLead } from '../studio/src/listen/segments.ts';
import { pair } from '../studio/src/listen/pair.ts';
import { align } from '../studio/src/listen/align.ts';
import { readValue } from '../studio/src/network/scan/value.ts';
import { append, hz, wave } from '../studio/src/handout/pcm.ts';

// Use the bundled synthetic lecture. No microphone, generated files, model,
// network, Web Audio, or local library. The two playback clocks are unrelated.
const file = readFileSync(new URL('../assets/lecture.wav', import.meta.url));
const start = file.indexOf('data') + 8,
  rate = file.readUInt32LE(24);
assert.equal(file.readUInt16LE(22), 1);
assert.equal(file.readUInt16LE(34), 16);
const source = new Int16Array(file.buffer, file.byteOffset + start, file.readUInt32LE(start - 4) / 2);
const wav = wave(source.length / rate);
append(
  wav,
  { from: 0, to: source.length / rate, at: 0 },
  0,
  rate,
  Float32Array.from(source, (x) => x / 32768),
);
const pcm = pcmSamples(wav.buffer);
const mono = (x: Int16Array) => Float32Array.from(x, (n) => n / 32768);
const signal = mono(pcm);
function signature(input: Float32Array, packet = hz) {
  const index = analyse(input.length / hz);
  for (let at = 0; at < input.length; at += packet) index.push(input.subarray(at, at + packet), at / hz);
  return index.data;
}
const reference = signature(signal);
const phrase = pcm.slice(330 * tick, 394 * tick);
const code = bookmark(phrase);
const mark = readBookmark(code);
function expectOne(answer: ReturnType<typeof judge>, time: number, slop = 0.02) {
  assert.equal(answer.kind, 'found');
  assert.equal(answer.peaks.length, 1);
  assert.ok(Math.abs(answer.peaks[0].frame / fps - time) <= slop);
  assert.ok(answer.peaks[0].groups >= 3);
}
test('原声卡 · 用整数下标逐点核对 22.05 kHz 的 6.4 秒片段和解码分块边界', () => {
  // The demo WAV decoder yields 2,048-frame packets. Compute the expected
  // bins from the original signed PCM, without timestamps or a second
  // invocation of the resampler. The last bin in a packet cannot read ahead.
  assert.equal(rate, 22050);
  const size = 2048;
  const first = 33 * rate;
  const frames = (64 * hz) / 10;
  const samples = mono(source);
  const dst = wave(6.4);
  const clip = { from: 33, to: 39.4, at: 0 };
  for (let i = first - (first % size); i * 10 < 394 * rate; i += size)
    append(dst, clip, i / rate, rate, samples.subarray(i, i + size));
  const result = pcmSamples(dst.buffer);
  assert.equal(result.length, frames);
  for (let i = 0; i < frames; i++) {
    const left = first + Math.floor((i * rate) / hz);
    const bound = left - (left % size) + size;
    const right = Math.min(bound, first + Math.floor(((i + 1) * rate) / hz));
    let sum = 0;
    for (let j = left; j < right; j++) sum += source[j];
    const expected = Math.floor((sum * 32767) / ((right - left) * 32768) + 0.5);
    if (result[i] !== expected) assert.fail(`第 ${i} 点应为 ${expected}，实际为 ${result[i]}`);
  }
});
test('声音书签 · 分句窗口与单独切出的原声卡对齐在同一采样点', () => {
  // Make clip and window start at different fractional offsets within packets.
  // At 22050 → 16000 a tiny error at an integer cursor changes which side
  // of an edge receives a sample, enough to flip bits in a compact bookmark.
  const samples = mono(source);
  for (const rate of [22050, 44100, 48000, 16000]) {
    const base = 10600;
    const cut = (from: number, to: number) => {
      const view = wave(to - from);
      const interval = { from: base + from, to: base + to, at: 0 };
      for (let i = 0; i < to * rate; i += 4096)
        append(view, interval, base + i / rate, rate, samples.subarray(i, i + 4096));
      return pcmSamples(view.buffer);
    };
    const window = cut(0.3, 14.6);
    const selected = window.subarray(39 * tick, 103 * tick);
    const card = cut(4.2, 10.6);
    const first = card.findIndex((x, i) => x !== selected[i]);
    assert.equal(first, -1, `首个偏差在 ${rate} Hz 第 ${first} 个采样点`);
    assert.equal(bookmark(selected), bookmark(card));
  }
});
test('原声精听 · 复述只含两个逐点一致的原句，中段留白与原句等长', async () => {
  for (const input of [phrase, pcm.slice(0, 4 * tick), pcm.slice(11 * hz, 37 * hz)]) {
    const check = clipFile(input, true);
    assert.equal(check.type, 'audio/wav');
    assert.equal(check.size, 44 + input.length * 6);
    const raw = await check.arrayBuffer();
    const buffer = pcmSamples(raw);
    assert.equal(new DataView(raw).getUint32(40, true), input.length * 6);
    assert.deepEqual(buffer.subarray(0, input.length), input);
    assert.ok(buffer.subarray(input.length, 2 * input.length).every((v) => v === 0));
    assert.deepEqual(buffer.subarray(2 * input.length), input);
    assert.deepEqual(pcmSamples(await clipFile(input).arrayBuffer()), input);
  }
  assert.throws(() => clipFile(new Int16Array(0)));
  assert.throws(() => clipFile(new Int16Array(26 * hz + 1)));
});
test('以声定位 · 音频分包、起止处和非整秒剪切不改变参考时间', () => {
  const reference = signature(signal, 2047);
  assert.deepEqual(reference, signature(signal, 777));
  for (const at of [0, 3.81, 13.552, 23.065, 33, 56.836]) {
    const offset = Math.round(at * hz);
    expectOne(judge(reference, signature(signal.slice(offset, offset + 64 * tick))), at);
  }
  const tail = signal.slice(-5 * hz);
  expectOne(judge(reference, signature(tail)), (signal.length - tail.length) / hz);
});
test('以声定位 · 随机噪声、衰减、回声与极小的时钟漂移', async () => {
  const noisy = pcmSamples(await testSignal(phrase).arrayBuffer());
  assert.notDeepEqual(noisy, phrase);
  expectOne(judge(reference, signature(mono(noisy))), 33);
  const short = mono(phrase);
  const changed = short.map((_, i) => 0.63 * short[Math.floor(i * 0.998)] + 0.19 * (short[i - 282] || 0));
  expectOne(judge(reference, signature(changed)), 33, 0.04);
});
test('以声定位 · 没有声音变化的片段不给候选', () => {
  for (const input of [
    new Float32Array(6 * hz),
    Float32Array.from({ length: 4 * hz }, (_, i) => 0.2 * Math.sin(0.18 * i)),
  ]) {
    const quiet = signature(input);
    assert.equal(anchors(quiet).length, 0);
    assert.deepEqual(judge(reference, quiet), { kind: 'quiet', peaks: [] });
    assert.throws(() => summarize(quiet, input.length / tick));
  }
});
test('逐段对听 · 校正 20 ms 定位与 100 ms 选段之间的正负时差，边缘不穿插其他样本', async () => {
  for (const offset of [-0.04, 0, 0.04]) {
    const a = phrase;
    const b = a.map((n) => -n);
    const shift = Math.round(offset * hz);
    let edge = Math.max(0, -offset);
    for (let k = 0; k < 5; k++) {
      const result = pair(a, b, offset, k)!;
      const { seconds, secondAt, clip } = result;
      assert.ok(result.a.from <= edge);
      if (k) assert.ok(edge - result.a.from > 0.35);
      edge = result.a.to;
      assert.ok(Math.abs(result.b.from - result.a.from - offset) < 1e-6);
      assert.ok(Math.abs(secondAt - seconds - 0.36) < 1e-6);
      const buffer = pcmSamples(await clip.arrayBuffer());
      const endA = Math.round(seconds * hz),
        startB = Math.round(secondAt * hz);
      assert.equal(buffer.length, startB + endA);
      assert.ok(buffer.subarray(endA, startB).every((x) => !x));
      const at = Math.round(result.a.from * hz);
      assert.deepEqual(buffer.subarray(0, endA), a.subarray(at, at + endA));
      assert.deepEqual(buffer.subarray(startB), b.subarray(at + shift, at + shift + endA));
    }
    assert.equal(Math.round(edge * hz), a.length - Math.max(0, shift));
  }
  for (const k of [-1, 5, NaN, 1.2]) assert.equal(pair(phrase, phrase, 0, k), undefined);
  assert.equal(pair(phrase, phrase, NaN, 1), undefined);
});
test('波形对齐 · 细调正负时差，不把音量、极性和前后留白当作局部改动', async () => {
  const noisy = pcmSamples(await testSignal(phrase).arrayBuffer());
  for (const delta of [-799, -373, -152, 0, 127, 337, 793]) {
    const coarse = Math.round(delta / 320) / 50;
    const b = pcm.slice(33 * hz - delta, 33 * hz - delta + phrase.length);
    for (const a of [noisy, phrase, phrase.map((v) => Math.round(-v * 0.65))]) {
      const fit = align(a, b, coarse);
      assert.ok(fit);
      assert.equal(Math.round(fit.offset * hz), delta);
      assert.equal(fit.change, undefined);
    }
  }
});

test('波形对齐 · 静音、周期音、无关片段和过界输入不能触发精细对听', () => {
  const silence = new Int16Array(phrase.length);
  const tone = silence.map((_, i) => Math.round(8000 * Math.sin((i * Math.PI) / 32)));
  assert.equal(align(silence, phrase, 0), undefined);
  assert.equal(align(phrase, silence, 0), undefined);
  assert.equal(align(tone, tone, 0), undefined);
  assert.equal(align(phrase, pcm.slice(11 * hz, 11 * hz + phrase.length), 0), undefined);
  assert.equal(align(phrase, phrase.subarray(0, hz), 0), undefined);
  assert.equal(align(phrase, new Int16Array(26 * hz + 1), 0), undefined);
  for (const offset of [Number.NaN, Infinity, -0.51, 1])
    assert.equal(align(phrase, phrase, offset), undefined);
});

test('变化附近 · 从音频重新找出替换位置，保留少量上下文，试听内容逐点匹配', async () => {
  const before = phrase.slice();
  const source = pcm.subarray(48 * hz);
  const edited = changedExample(phrase, source);
  const original = edited.slice();
  assert.deepEqual(phrase, before);
  assert.throws(() => changedExample(phrase, source.subarray(0, 100)));
  assert.deepEqual(edited.subarray(0, 3 * hz), phrase.subarray(0, 3 * hz));
  assert.deepEqual(edited.subarray(3 * hz, 3 * hz + 4160), source.subarray(0, 4160));
  assert.deepEqual(edited.subarray(3 * hz + 4160), phrase.subarray(3 * hz + 4160));
  const position = judge(reference, signature(mono(edited))).peaks[0];
  for (const delta of [-697, 0, 662]) {
    const b = pcm.slice(33 * hz - delta, 33 * hz - delta + phrase.length);
    const fit = align(edited, b, position.frame / fps - 33 + Math.round(delta / 320) / 50);
    assert.ok(fit?.change);
    assert.equal(Math.round(fit.offset * hz), delta);
    const { change } = fit;
    assert.equal(change.part, 2);
    const first = Math.max(0, -delta) + change.first;
    assert.ok(Math.abs(first - 3 * hz) <= hz / 50);
    const near = pair(edited, b, fit.offset, 2, change)!;
    assert.ok(near.a.from < 3 && near.a.to > 3.26);
    assert.ok(near.seconds < pair(edited, b, fit.offset, 2)!.seconds);
    const data = pcmSamples(await near.clip.arrayBuffer());
    const length = Math.round(near.seconds * hz);
    const left = Math.round(near.a.from * hz);
    const right = Math.round(near.b.from * hz);
    assert.equal(right - left, delta);
    assert.deepEqual(data.subarray(0, length), edited.slice(left, left + length));
    assert.ok(data.subarray(length, length + 5760).every((n) => n === 0));
    assert.deepEqual(data.subarray(length + 5760), b.slice(right, right + length));
  }
  assert.deepEqual(edited, original);
  assert.deepEqual(phrase, before);
});

test('变化附近 · 贴边截取不越界，拒绝与所选段不匹配的时间范围', () => {
  const n = phrase.length;
  const head = { part: 0, first: 0, last: 1600 };
  const tail = { part: 4, first: n - 2000, last: n };
  assert.equal(pair(phrase, phrase, 0, 0, head)?.a.from, 0);
  assert.equal(pair(phrase, phrase, 0, 4, tail)?.b.to, 6.4);
  for (const invalid of [
    tail,
    { ...head, first: -1 },
    { ...head, last: 0 },
    { ...head, last: 1.7 },
    { ...head, last: n + 1 },
  ])
    assert.equal(pair(phrase, phrase, 0, 0, invalid), undefined);
});

test('逐段对听 · 稳定的匹配中提示局部变化，干净原句和书签不标记', () => {
  assert.equal(judge(reference, signature(mono(phrase))).peaks[0].review, undefined);
  assert.equal(findBookmark(reference, mark).peaks[0].review, undefined);
  const altered = phrase.slice();
  altered.set(pcm.subarray(48 * hz, 48 * hz + Math.round(0.26 * hz)), 3 * hz);
  const res = judge(reference, signature(mono(altered)));
  expectOne(res, 33);
  assert.equal(res.peaks[0].review, 2);
});
test('以声定位 · 不同内容、拼接、参考短于片段均不能当作同一句', () => {
  const cut = mono(phrase);
  const other = signature(signal.slice(0, 22 * hz));
  const edited = cut.slice();
  edited.set(signal.subarray(16 * hz, 19 * hz), Math.round(1.4 * hz));
  for (const answer of [
    judge(other, signature(cut)),
    judge(reference, signature(edited)),
    judge(signature(cut.subarray(0, 3 * hz)), signature(cut)),
    findBookmark(other, mark),
    findBookmark(reference, readBookmark(summarize(signature(edited), 64))),
  ]) {
    assert.equal(answer.kind, 'missing');
    assert.equal(answer.peaks.length, 0);
  }
});
test('声音书签 · 同样的内容可重现，只携带相对帧、频带方向和节奏', () => {
  assert.match(code, /^MG-EAR1\.[0-9A-V]{342}$/);
  assert.equal(code.length, 350);
  assert.equal(mark.ticks, 64);
  assert.equal(pack(mark), code);
  assert.equal(bookmark(phrase.slice()), code);
  assert.deepEqual(Object.keys(mark).sort(), ['points', 'rhythm', 'ticks']);
  assert.equal(mark.points.length, 40);
  assert.equal(mark.rhythm.length, 16);
  assert.ok(mark.points.every((p, i) => p.frame < 320 && (!i || p.frame > mark.points[i - 1].frame)));
  assert.equal(readValue(' ' + code + ' ', { kind: 'bookmark' }), code);
  for (const kind of ['key', 'join', 'bridge'] as const)
    assert.throws(() => readValue(code, { kind }), /声音书签/);
  assert.throws(() => readValue('https://example.invalid/', { kind: 'bookmark' }));
  assert.throws(() => readValue('MG1.invalid', { kind: 'bookmark' }));
});
test('声音书签 · 格式检查防止截断、超限、重复点和抄写错误', () => {
  for (const s of [
    code.slice(0, -1),
    code.toLowerCase(),
    code + ' ',
    code + 'A'.repeat(5000),
    code.replace('EAR1', 'EAR2'),
  ])
    assert.throws(() => readBookmark(s));
  for (let i = 8; i < code.length; i++)
    assert.throws(() => readBookmark(code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1)));
  for (const changed of [
    { ticks: 29 },
    { ticks: 261 },
    { points: mark.points.slice().reverse() },
    { points: mark.points.map((p) => ({ ...p, signs: 0, mask: 0 })) },
    { points: mark.points.map((p) => ({ ...p, signs: 0, mask: 0xffffff })) },
  ]) {
    assert.throws(() => readBookmark(pack({ ...mark, ...changed })));
  }
  assert.throws(() => bookmark(pcm.slice(0, 29 * tick)), /3 到 26/);
  assert.throws(() => bookmark(pcm.slice(0, 261 * tick)), /3 到 26/);
});
test('声音书签 · 0.1 秒刻度不会凭空多一帧；两端取值都能匹配', () => {
  for (let i = 30; i <= 260; i++) assert.equal(analyse(i / 10).data.n, i * 5);
  for (const ticks of [30, 44, 49, 83, 186, 260]) {
    const sample = pcm.slice(4 * hz, 4 * hz + ticks * tick);
    const key = readBookmark(bookmark(sample));
    assert.equal(key.ticks, ticks);
    expectOne(findBookmark(reference, key), 4);
  }
});
test('以声定位 · 两遍之间的静音不能补回被剪掉的第一个音节', async () => {
  const noisy = pcmSamples(await testSignal(phrase).arrayBuffer());
  const edited = phrase.slice();
  edited.set(pcm.subarray(48 * hz, 48 * hz + Math.round(0.26 * hz)), 3 * hz);
  const queries = [phrase, noisy, edited].map((x) => signature(mono(x)));
  for (const removed of [329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340]) {
    const once = pcm.subarray(removed * tick, 675 * tick);
    const twice = new Int16Array(once.length * 2);
    twice.set(once);
    twice.set(once, once.length);
    const timeline = signature(mono(twice));
    const expected = removed <= 330 ? 'multiple' : 'missing';
    for (const answer of [...queries.map((q) => judge(timeline, q)), findBookmark(timeline, mark)]) {
      assert.equal(answer.kind, expected, `已剪掉 ${removed / 10} 秒，不能跨界拼成一句`);
    }
  }
});
test('以声定位 · 结尾整段静音不能替代原句强音，保留原有停顿', () => {
  for (const end of [388, 394, 402]) {
    const excerpt = pcm.slice((end - 64) * tick, end * tick);
    const query = signature(mono(excerpt));
    const key = readBookmark(bookmark(excerpt));
    const window = new Int16Array(hz * 9);
    window.set(excerpt, hz);
    const matches = () => {
      const index = signature(mono(window));
      return [judge(index, query), findBookmark(index, key)];
    };
    for (const found of matches()) expectOne(found, 1);
    window.fill(0, hz + excerpt.length - tick);
    for (const result of matches()) {
      if (end === 394) expectOne(result, 1);
      else assert.equal(result.kind, 'missing');
    }
  }
});
test('声音书签 · 另一份录音去掉片头且有重复段，列出两处候选', () => {
  const audio = signal.slice(75 * tick, 675 * tick);
  const twice = new Float32Array(audio.length * 2);
  twice.set(audio);
  twice.set(audio, audio.length);
  const ref = signature(twice);
  expectOne(findBookmark(signature(audio), mark), 25.5);
  for (const answer of [findBookmark(ref, mark), judge(ref, signature(mono(phrase)))]) {
    assert.equal(answer.kind, 'multiple');
    assert.deepEqual(
      answer.peaks.map((p) => p.frame / fps).sort((a, b) => a - b),
      [25.5, 85.5],
    );
  }
});
test('以声定位 · 长课按时长分配索引，遇时间缺口保持真实时间', () => {
  const bytes = (p: Print) => p.signs.byteLength + p.db.byteLength + p.contrast.byteLength;
  const index = analyse(2700);
  assert.equal(bytes(index.data), 3915000);
  index.push(signal.subarray(0, 8 * hz), 0);
  index.push(mono(phrase), 2590);
  expectOne(judge(index.data, signature(mono(phrase))), 2590);
  expectOne(findBookmark(index.data, mark), 2590);
  assert.equal(bytes(analyse(10800).data), 15660000);
  for (const d of [0, NaN, Infinity, -1, 10801]) assert.throws(() => analyse(d));
  assert.throws(() => index.push(new Float32Array(10), NaN));
});
test('分句精听 · 课件没有转写，单靠音频停顿给出 11 个建议段', () => {
  const list = passages(levels(signal));
  assert.equal(list.length, 11);
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    assert.ok(p.to - p.from >= 4 && p.to - p.from <= 115);
    if (i) assert.ok(p.from >= list[i - 1].to);
  }
  const at = nearest(list, 334);
  assert.ok(list[at].from <= 330 && list[at].to >= 388);
  assert.ok(!list[at].approximate);
});
test('分句精听 · 短促杂声不成句，词中短停顿连接，长停顿分开', () => {
  const db = new Int8Array(20 * fps).fill(-65);
  db.fill(-17, 3, 5);
  db.fill(-25, 60, 139);
  db.fill(-23, 145, 277);
  db.fill(-19, 421, 598);
  const p = passages(db, 300);
  assert.equal(p.length, 2);
  assert.ok(p[0].from >= 309 && p[0].to < 362);
  assert.ok(p[1].from >= 380 && p[1].to >= 419);
  assert.deepEqual(
    passages(
      db.map((v) => v - 15),
      300,
    ),
    p,
  );
  assert.deepEqual(passages(levels(new Float32Array(8 * hz).fill(0.3))), []);
  const unbroken = new Int8Array(25 * fps).fill(-26);
  unbroken.fill(-64, 0, 200);
  const q = passages(unbroken);
  assert.ok(q.length >= 3 && q.every((v) => v.approximate));
});
test('分句精听 · 不会为了对准页码而吞掉开头的声音', () => {
  const db = new Int8Array(800).fill(-80);
  const p = { from: 329, to: 390, approximate: false };
  assert.equal(quietLead(p, 330, db, 229), 330);
  assert.equal(quietLead({ ...p, approximate: true }, 330, db, 229), 329);
  assert.equal(quietLead(p, 331, db, 229), 329);
  db[503] = -60;
  assert.equal(quietLead(p, 330, db, 229), 329);
});
test('分句精听 · 长静音可逐段前进，跨分析窗口时边界连续', () => {
  for (const max of [4, 64, 459, 460, 461, 463, 464, 481, 920, 921, 2399, 53999]) {
    let cursor = 0;
    while (cursor < max) {
      const w = extent(cursor, max, 1);
      assert.equal(w.start, cursor);
      assert.ok(w.end > w.start && w.end <= max);
      const list = fillPauses([], w.start, w.end);
      for (const p of list) {
        assert.ok(p.approximate);
        assert.equal(p.from, cursor);
        assert.ok(p.to - p.from <= 90 && p.to - p.from >= 4);
        cursor = p.to;
      }
      assert.equal(cursor, w.end);
    }
    assert.equal(cursor, max);
    while (cursor > 0) {
      const w = extent(cursor, max, -1);
      assert.equal(w.end, cursor);
      assert.ok(w.start < w.end && w.start >= 0);
      cursor = w.start;
    }
  }
  assert.throws(() => extent(0, 3));
  const region = extent(500, 6000, undefined, { from: 500, to: 760, approximate: false });
  assert.ok(region.start <= 500 && region.end >= 760);
  assert.throws(() => extent(200, 3000, undefined, { from: 200, to: 479, approximate: false }));
  const mixed = fillPauses(
    [
      { from: 100, to: 160, approximate: false },
      { from: 222, to: 306, approximate: false },
    ],
    0,
    460,
  );
  const chosen = mixed[nearest(mixed, 190)];
  assert.ok(chosen.approximate && chosen.from === 160 && chosen.to === 222);
});
