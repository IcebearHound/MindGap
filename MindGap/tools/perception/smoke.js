import { transcribe, probeAudio, recognizePhoto } from '../../studio/src/perception/index.ts';
import { align, suggestPhoto } from '../../studio/src/alignment/index.ts';
import { sql } from './course.ts';
const hints = ['聚合', '分组', '去重', '计数', '左连接', '每次续借都会写入一条新记录。', '统计所有行'];

function check(condition, label) {
  if (!condition) throw new Error(label);
}

async function capture(fn, file, options = {}) {
  let last = 0;
  const start = performance.now();
  const value = await fn(file, {
    ...options,
    onProgress(p) {
      check(p >= last && p <= 1, '进度必须单调');
      last = p;
    },
  });
  check(last === 1, '进度未结束');
  return { ms: Math.round(performance.now() - start), value };
}

function slide(blank = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 1440;
  canvas.height = 810;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#102827';
  ctx.fillRect(0, 0, 1440, 810);
  if (!blank) {
    ctx.translate(720, 405);
    ctx.rotate(-0.17);
    ctx.fillStyle = '#e5e6de';
    ctx.font = 'bold 65px Microsoft YaHei, sans-serif';
    ctx.fillText('课堂笔记：聚合函数', -530, -195);
    ctx.font = '42px Microsoft YaHei, sans-serif';
    ctx.fillText('数据库原理 COUNT 小组练习', -520, -90);
    ctx.fillText('一位学生可以选几门不同的课程？', -520, 24);
    ctx.fillText('选课记录', -520, 200);
    ctx.fillText('课程号：12345', 200, 200);
  }
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
}

// Construct 16-bit little-endian mono test audio. Never accesses a microphone.
function wav(parts) {
  const data = new Blob(parts);
  const head = new Uint8Array(44);
  const view = new DataView(head.buffer);
  const mark = (i, s) => head.set(new TextEncoder().encode(s), i);
  mark(0, 'RIFF');
  view.setUint32(4, 36 + data.size, true);
  mark(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  mark(36, 'data');
  view.setUint32(40, data.size, true);
  return new Blob([head, data], { type: 'audio/wav' });
}

async function largeAudio(file) {
  const buffer = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await file.arrayBuffer());
  const pcm = new Blob([Int16Array.from(buffer.getChannelData(0).subarray(0, 16000 * 12), (x) => x * 32767)]);
  const zero = new Blob([new Uint8Array(16000 * 2 * 12)]);
  const long = wav([...Array(225).fill(zero), ...Array(225).fill(pcm)]);
  const {
    value: { duration, peaks },
    ms,
  } = await capture(probeAudio, long);
  check(duration === 5400 && peaks[149] === 0 && peaks[150] > 0, '90 分钟波形对齐');
  const shifted = await transcribe(wav([zero, zero, zero, pcm]));
  check(Math.abs(shifted[0].start - 36) < 0.25 && shifted.at(-1).end <= 48, '36 秒静音后的时间戳');
  return { duration, ms, first: shifted[0] };
}

async function formats(file) {
  const ctx = new AudioContext({ sampleRate: 44100 });
  try {
    const src = ctx.createBufferSource();
    src.buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    const sink = ctx.createMediaStreamDestination();
    src.connect(sink);
    const types = ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2'];
    const takes = types.map((mimeType) => {
      const chunks = [];
      const rec = new MediaRecorder(sink.stream, { mimeType, audioBitsPerSecond: 64000 });
      rec.ondataavailable = (e) => chunks.push(e.data);
      const recording = new Promise(
        (resolve) => (rec.onstop = () => resolve(new Blob(chunks, { type: mimeType }))),
      );
      rec.start(1000);
      return { mimeType, rec, recording };
    });
    await ctx.resume();
    src.start();
    await new Promise((resolve) => setTimeout(resolve, 7500));
    for (const take of takes) take.rec.stop();
    const results = [];
    for (const { mimeType, recording } of takes) {
      const blob = await recording;
      const { duration } = await probeAudio(blob);
      const cues = await transcribe(blob);
      check(Math.abs(duration - 7.5) < 0.6 && cues[0]?.text.includes('选课表'), mimeType);
      results.push({ mimeType, duration, text: cues[0].text });
    }
    return results;
  } finally {
    await ctx.close();
  }
}

window.verify = async (full) => {
  const file = await (await fetch('lecture.wav')).blob();
  const {
    value: { duration, peaks },
  } = await capture(probeAudio, file);
  check(Math.abs(duration - 75.377) < 0.01 && peaks.length === 300 && Math.max(...peaks) === 100, '原始波形');
  const control = new AbortController();
  const cancel = await transcribe(file, { signal: control.signal, onProgress: () => control.abort() }).then(
    () => false,
    (e) => e.name === 'AbortError',
  );
  check(cancel, '转写中途取消');
  check(
    await probeAudio(new Blob(['broken'])).then(
      () => false,
      (e) => !!e.message,
    ),
    '损坏录音',
  );
  check(
    await recognizePhoto(new Blob(['broken'])).then(
      () => false,
      (e) => !!e.message,
    ),
    '损坏图片',
  );
  const { value: cues, ms } = await capture(transcribe, file, { hints });
  const text = cues.map((c) => c.text).join('');
  for (const word of ['选课表', '非空值', '数据库', '课程号', '左连接', '图书馆']) {
    check(text.includes(word), '未识别：' + word);
  }
  check(
    cues.every((c, i) => c.start >= (cues[i - 1]?.end ?? 0) && c.start < c.end && c.end <= duration),
    '转写时间范围',
  );
  check(Math.abs(cues.find((c) => c.text.includes('数据库')).start - 26.346) < 0.5, '录音中段时间戳');
  const result = await capture(recognizePhoto, await slide());
  check(/聚合函数[\s\S]*COUNT[\s\S]*选课记录[\s\S]*12345/.test(result.value), '倾斜课件文字与阅读顺序');
  check((await recognizePhoto(await slide(true))) === '', '空白图');
  check(!(await transcribe(wav([new Uint8Array(64000)]))).length, '纯静音');
  const extra = full ? { large: await largeAudio(file), recorders: await formats(file) } : {};
  return { duration, ms, cues: cues.length, text, photo: result, ...extra };
};

// No reference starts or caption text are loaded into the browser.
window.captureAlignment = async () => {
  const file = await (await fetch('lecture.wav')).blob();
  const { duration } = await probeAudio(file);
  const cues = await transcribe(file, { hints });
  const rows = align(sql, cues, { duration, anchors: {} });
  const pages = [
    ...sql,
    { title: '数据库系统', text: 'COUNT 统计 课程号 选课表' },
    { title: '课堂练习', text: '太阳高度角与地球自转' },
  ];
  const ocr = [];
  for (const [i, s] of pages.entries()) {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = i % 2 ? '#24483b' : '#f7f6e5';
    ctx.fillRect(0, 0, 1280, 720);
    ctx.fillStyle = i % 2 ? '#eeeae3' : '#1a2551';
    ctx.translate(640, 360);
    ctx.rotate(((i % 3) - 1) * 0.13);
    ctx.font = 'bold 54px Microsoft YaHei';
    ctx.fillText(s.title, -505, -166);
    ctx.font = '38px Microsoft YaHei';
    const line = s.text.split('\n')[0];
    for (let n = 0; n < line.length; n += 23) ctx.fillText(line.slice(n, n + 23), -505, -42 + 85 * (n / 23));
    const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.7));
    ocr.push(await recognizePhoto(image));
  }
  return {
    cues,
    text: cues.map((c) => c.text).join(''),
    rows,
    ocr,
    photos: ocr.map((x) => suggestPhoto(sql, x)),
  };
};
