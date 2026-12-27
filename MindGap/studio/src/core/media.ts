import { create } from 'zustand';
import { micChunks } from './micChunks.ts';
import { androidLevel, micWatch, webLevel, type MicLevel } from './micLevel.ts';
import { recordingSource } from './recordingSource.ts';
import {
  data,
  getLesson,
  position,
  update,
  change,
  flush,
  readChunks,
  writeChunk,
  eraseChunks,
} from './vault.ts';
import { isAndroid, call } from './native.ts';
import { findLesson, newAttachment, uid, maxVisits, type Lesson, type Take } from './model.ts';
import { timeline, pageAt, intervalFor } from './timeline.ts';
import { clamp, clock } from './time.ts';
import { toast, fail } from './navigation.ts';
import { probeAudio } from '../perception/index.ts';

type Player = {
  id: string;
  time: number;
  page: number;
  playing: boolean;
  ready: boolean;
  loop: boolean;
  rate: number;
  level: number;
  quiet: boolean;
  writeIssue?: 'retry' | 'retrying' | 'lost';
  recording: 'off' | 'starting' | 'live' | 'paused' | 'saving' | 'recover';
  failure: string;
};
export const usePlayer = create<Player>(() => ({
  id: '',
  time: 0,
  page: 0,
  playing: false,
  ready: false,
  loop: false,
  rate: 1,
  level: 0,
  quiet: false,
  recording: 'off',
  failure: '',
}));
export const player = () => usePlayer.getState();
const set = usePlayer.setState;
const sound = new Audio();
sound.preload = 'metadata';
let recoveredAudio: { id: string; warning: string } | undefined;
let playToken = 0,
  objectURL = '',
  loopStart = 0,
  loopEnd = 0;
export const isBusy = () => player().recording !== 'off';
export function persistPlayhead() {
  const { id, page, time } = player();
  if (id && !isBusy() && data().lessons.some((l) => l.id === id)) position(id, page, time);
}
export function pause() {
  if (!sound.paused && !sound.seeking && player().playing) syncAudio();
  sound.pause();
  set({ playing: false });
  persistPlayhead();
}
export function clearPlayer() {
  if (isBusy()) return;
  ++playToken;
  sound.pause();
  sound.removeAttribute('src');
  sound.load();
  if (objectURL) {
    URL.revokeObjectURL(objectURL);
    objectURL = '';
  }
  set({ id: '', ready: false, playing: false, loop: false });
}
export async function loadTrack(l: Lesson, page = l.page, time = l.pos) {
  if (isBusy()) return;
  clearPlayer();
  const token = playToken;
  const warning = recoveredAudio && recoveredAudio.id === l.audio ? recoveredAudio.warning : '';
  set({ id: l.id, time, page, rate: data().prefs.speed, failure: warning });
  if (!l.audio) return;
  let blob: Blob;
  try {
    blob = await recordingSource(l);
  } catch (e) {
    if (token !== playToken) return;
    set({ failure: e instanceof Error ? e.message : '无法读取课堂录音。' });
    throw e;
  }
  if (token !== playToken) return;
  objectURL = URL.createObjectURL(blob);
  sound.src = objectURL;
  sound.defaultPlaybackRate = data().prefs.speed;
  sound.playbackRate = data().prefs.speed;
  // The learner may have flipped pages while the file was loading.
  sound.currentTime = player().time;
  set({ ready: true });
}
export const playbackRates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
export function setSpeed(rate: number) {
  set({ rate });
  sound.playbackRate = rate;
  update((w) => {
    w.prefs.speed = rate;
  });
}
export function loopPage() {
  const l = getLesson(player().id),
    row = intervalFor(l, player().page, player().time);
  if (!row) {
    toast('没有记录这一页的录音。可在翻页轨迹中补充。', 'info');
    return;
  }
  loopStart = row.start;
  loopEnd = row.end;
  set({ loop: !player().loop });
  if (player().loop) {
    seek(row.start);
    toast(l.projection ? '只循环本次翻页，点按可取消。' : '只循环本页录音，再点一次取消。', 'info');
  } else toast('已恢复连续播放', 'info');
}
export async function playPause() {
  if (!player().ready || isBusy()) return;
  if (!sound.paused) {
    pause();
    return;
  }
  const l = getLesson(player().id);
  if (player().time >= l.duration - 0.04 || sound.ended) seek(player().loop ? loopStart : 0);
  try {
    await sound.play();
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return;
    throw Error('设备无法播放这段录音，请选择支持的音频格式。');
  }
}
export function seek(t: number, forcePage?: number) {
  const { id, loop } = player();
  if (!id || isBusy()) return;
  const l = getLesson(id);
  const time = clamp(t, 0, l.duration);
  const page = forcePage ?? pageAt(l, time);
  if (
    loop &&
    (time < loopStart ||
      time >= loopEnd ||
      page !== pageAt(l, time) ||
      intervalFor(l, page, time)?.end !== loopEnd ||
      intervalFor(l, page, time)?.start !== loopStart)
  )
    set({ loop: false });
  if (l.audio && sound.src) sound.currentTime = time;
  set({ time, page });
}
export function goPage(i: number) {
  const p = player(),
    l = getLesson(p.id);
  if (i < 0 || i >= l.slides.length) return;
  if (isBusy()) {
    if (!['live', 'paused'].includes(p.recording)) return;
    if (i === p.page) return;
    if ((l.projection?.length || 0) >= maxVisits) {
      toast('翻页次数已到上限，请结束并新建课堂。', 'info');
      return;
    }
    const last = l.projection?.at(-1)?.start ?? l.anchors[p.page] ?? 0;
    if (p.time < last + 0.15) {
      toast('当前页尚未录到内容，继续录音后再翻页。', 'info');
      return;
    }
    change(l.id, (x) => {
      // A single visit at zero is not proof the rest of the slides were skipped.
      // On the first real flip keep the exact path, including returns and jumps.
      x.projection ??= Object.entries(x.anchors).map(([page, start]) => ({ page: +page, start }));
      if (!x.projection.length) x.projection.push({ page: p.page, start: 0 });
      x.anchors = {};
      x.projection.push({ page: i, start: p.time });
      x.page = i;
      x.pos = p.time;
      x.duration = Math.max(x.duration, p.time + 60);
    });
    set({ page: i });
    return;
  }
  const row = timeline(l)[i];
  if (row.unseen) {
    pause();
    seek(p.time, i);
    toast('这页没有翻页记录，已暂停在 ' + clock(p.time) + '。', 'info');
  } else seek(row.start, i);
  persistPlayhead();
}
export function currentPlace(l: Lesson) {
  const p = player();
  return p.id === l.id ? { page: p.page, time: p.time } : { page: l.page, time: l.pos };
}
function syncAudio() {
  const { id, playing, loop } = player();
  if (!id || !playing || isBusy() || sound.seeking) return;
  const l = data().lessons.find((x) => x.id === id);
  if (!l) return;
  // WebView's media clock truncates a seek to microseconds. A seek to
  // 2.801199999... must not land a repeated visit on the preceding page.
  let t = clamp(sound.currentTime, 0, l.duration);
  if (Math.abs(t - player().time) < 0.000002) t = player().time;
  if (loop && t >= loopEnd - 0.04) {
    sound.currentTime = loopStart;
    t = loopStart;
  }
  set({ time: t, page: pageAt(l, t) });
}
sound.ontimeupdate = syncAudio;
sound.onplay = () => set({ playing: true });
sound.onpause = () => set({ playing: false });
sound.onended = () => {
  const p = player();
  if (!p.id) return;
  if (p.loop) {
    seek(loopStart);
    void sound.play().catch(fail);
    return;
  }
  const l = getLesson(p.id);
  set({ time: l.duration, page: pageAt(l, l.duration), playing: false });
  persistPlayhead();
};
sound.onerror = () => {
  if (sound.src && player().id)
    set({ ready: false, playing: false, failure: '无法播放这个音频格式，请改用 M4A、WAV 或 MP3。' });
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) persistPlayhead();
  resetMeter();
});
window.addEventListener('pagehide', persistPlayhead);
window.addEventListener('pagehide', resetMeter);
window.addEventListener('mg-resume', resetMeter);

export type Wave = { duration: number; peaks: number[] };
export async function inspectAudio(
  file: Blob,
  onProgress?: (n: number, s?: string) => void,
  signal?: AbortSignal,
): Promise<Wave> {
  try {
    const wave = await probeAudio(file, { signal, onProgress });
    if (wave.duration > 0 && Number.isFinite(wave.duration)) return wave;
  } catch (e) {
    if (signal?.aborted) throw e;
  }
  return new Promise<Wave>((ok, no) => {
    const src = URL.createObjectURL(file),
      el = new Audio();
    const release = () => {
      window.clearTimeout(timer);
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(src);
    };
    const fail = () => {
      release();
      no(Error('音频无法读取，请检查录音是否完整。'));
    };
    const timer = window.setTimeout(fail, 15000);
    el.onloadedmetadata = () => {
      const d = el.duration;
      if (d > 0 && Number.isFinite(d)) {
        release();
        ok({ duration: d, peaks: [] });
      } else fail();
    };
    el.onerror = fail;
    el.preload = 'metadata';
    el.src = src;
  });
}
export async function attachTrack(id: string, file: Blob, name: string, wave: Wave) {
  const desc = newAttachment(file, name, 'audio');
  const l = getLesson(id);
  if (l.notes.some((n) => n.time > wave.duration) || l.cues.some((c) => c.start >= wave.duration))
    throw Error('音频短于已有记录，请核对课堂。');
  if (wave.duration > 604800) throw Error('音频长度超出了可用范围。');
  change(
    id,
    (x) => {
      x.files.push(desc);
      x.audio = desc.id;
      x.peaks = wave.peaks;
      x.duration = wave.duration;
      x.anchors = {};
      delete x.projection;
      x.page = 0;
      x.pos = 0;
    },
    new Map([[desc.id, file]]),
  );
  await flush();
  if (player().id === id) await loadTrack(getLesson(id));
}

type Snapshot = {
  running: boolean;
  id?: string;
  starting: boolean;
  elapsed?: number;
  paused?: boolean;
  level?: number;
  pending: string[];
  error: string;
};
const status = (op = 'status', body: object = {}) =>
  call<Snapshot>('record.' + op, body, op === 'start' ? 180000 : 30000);
let rec: MediaRecorder | undefined,
  stream: MediaStream | undefined,
  tick = 0,
  t0 = 0,
  pauseAt = 0,
  pausedFor = 0,
  context: AudioContext | undefined,
  analyser: AnalyserNode | undefined;
let chunks: ReturnType<typeof micChunks> | undefined;
let polling = false;
let savedPending: { take: Take; id: string } | undefined;
let mic = micWatch();
function meter(reading?: MicLevel) {
  const input = document.hidden ? undefined : reading;
  return { level: input?.peak ?? 0, quiet: mic.observe(input) };
}
function resetMeter() {
  if (isBusy()) set(meter());
}
export function ignoreQuietMic() {
  if (!player().quiet) return;
  mic.ignore();
  set({ quiet: false });
}
function webNow() {
  return Math.max(0, ((pauseAt || performance.now()) - t0 - pausedFor) / 1000);
}
function releaseMic() {
  stream?.getTracks().forEach((x) => x.stop());
  stream = undefined;
  releaseMeter();
}
function releaseMeter() {
  analyser = undefined;
  void context?.close().catch(() => {});
  context = undefined;
}
function endPolling() {
  window.clearInterval(tick);
  tick = 0;
  mic = micWatch();
  resetMeter();
}
async function monitor() {
  if (polling || !['live', 'paused'].includes(player().recording)) return;
  polling = true;
  try {
    let time = player().time;
    if (isAndroid) {
      const current = tick;
      const s = await status();
      if (current !== tick) return;
      if (!s.running && !s.starting && player().recording !== 'saving') {
        endPolling();
        if (s.error) throw Error(s.error);
        await finishTake(true);
        return;
      }
      if (!s.running || !['live', 'paused'].includes(player().recording)) return resetMeter();
      time = (s.elapsed ?? 0) / 1000;
      set({ time, ...meter(androidLevel(s, data().pending?.id)), recording: s.paused ? 'paused' : 'live' });
    } else {
      time = Math.floor(webNow() * 1000) / 1000;
      const live = player().recording === 'live' && rec?.state === 'recording' && !document.hidden;
      set({ time, ...meter(live ? webLevel(analyser) : undefined) });
    }
    const pending = data().pending;
    if (pending && time > pending.elapsed + 4)
      update((w) => {
        if (!w.pending) return;
        w.pending.elapsed = time;
        const l = findLesson(w, w.pending.lesson);
        l.duration = Math.max(l.duration, time + 60);
        l.pos = time;
      });
  } catch (e) {
    endPolling();
    set({ recording: 'recover', failure: e instanceof Error ? e.message : '请恢复录音。' });
  } finally {
    polling = false;
  }
}
function startPolling() {
  endPolling();
  tick = window.setInterval(monitor, 200);
}
function pauseCapture(input: MediaRecorder) {
  input.pause();
  pauseAt = performance.now();
  set({ recording: 'paused', time: webNow(), ...meter() });
}
function protectPieces(e: BeforeUnloadEvent) {
  if (!chunks?.blocked) return;
  e.preventDefault();
  e.returnValue = true;
}
function clearPieces() {
  window.removeEventListener('beforeunload', protectPieces);
  chunks = undefined;
}
const retryNotice =
  '录音暂存失败。关闭或刷新会丢失未写入的片段。请检查存储空间后点「重试暂存」，结束录音时也会重试。';
const lostNotice = '部分声音已无法暂存，笔记时间可能与录音错位。请勿关闭或刷新，点「结束录音」保存其余片段。';
async function retryPieces() {
  const queue = chunks;
  if (!queue) return;
  try {
    await queue.retry();
  } catch {
    throw Error('还有录音片段未写入。请勿关闭或刷新，释放存储空间后再重试。');
  }
  if (queue === chunks && !queue.blocked) window.removeEventListener('beforeunload', protectPieces);
}
export async function retryCapture() {
  if (player().recording !== 'paused' || player().writeIssue !== 'retry') return;
  set({ writeIssue: 'retrying' });
  try {
    await retryPieces();
    if (player().recording !== 'paused' || chunks?.blocked) return;
    set({ writeIssue: undefined, failure: '' });
    toast('已补存录音片段，录音仍暂停。');
  } catch (error) {
    if (player().writeIssue === 'retrying') set({ writeIssue: 'retry' });
    throw error;
  }
}
function webCapture(take: Take) {
  const audio = stream!;
  const captured = new MediaRecorder(audio, { mimeType: take.mime, audioBitsPerSecond: 64000 });
  const queue = micChunks(
    (index, blob) => writeChunk(take.id, index, blob),
    (lost) => {
      if (queue !== chunks) return;
      window.addEventListener('beforeunload', protectPieces);
      if (captured.state === 'recording') pauseCapture(captured);
      if (captured.state !== 'paused') return;
      set({ writeIssue: lost ? 'lost' : 'retry', failure: lost ? lostNotice : retryNotice });
      toast('录音暂存失败，已暂停。请在录音条查看。', 'error');
    },
  );
  chunks = queue;
  captured.ondataavailable = (e) => queue.append(e.data);
  captured.onerror = () => {
    releaseMic();
    endPolling();
    set({ recording: 'recover', failure: '录音被中断。可恢复此前暂存的片段。' });
  };
  rec = captured;
  try {
    context = new AudioContext();
    const source = context.createMediaStreamSource(audio);
    analyser = context.createAnalyser();
    // ~171 ms at 48 kHz, close to the existing 200 ms polling interval.
    analyser.fftSize = 8192;
    source.connect(analyser);
  } catch {
    // The recorder is independent of Web Audio; a missing meter is harmless.
    releaseMeter();
  }
  captured.start(2500);
  t0 = performance.now();
  pauseAt = 0;
  pausedFor = 0;
}
export async function startTake(id: string) {
  const l = getLesson(id);
  const first = currentPlace(l).page;
  if (data().pending || isBusy()) throw Error('请先结束当前录音。');
  if (l.audio || l.cues.length || l.notes.length)
    throw Error('此课已有课堂记录。请从「开始记课」选择新的课次。');
  pause();
  const mime = isAndroid
    ? 'audio/mp4'
    : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';
  const take: Take = {
    id: uid(),
    lesson: id,
    platform: isAndroid ? 'android' : 'web',
    started: Date.now(),
    title: l.title,
    mime,
    format: isAndroid ? 'm4a' : 'webm',
    initial: l.duration,
    times: { ...l.anchors },
    elapsed: 0,
  };
  set({ recording: 'starting', failure: '' });
  try {
    if (!isAndroid) {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
        throw Error('当前环境不支持录音，请在正式客户端打开。');
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }
    update((w) => {
      w.pending = take;
    });
    await flush();
    if (isAndroid) {
      const snapshot = await status('start', { id: take.id });
      if (!snapshot.running) throw Error(snapshot.error || '未能启动麦克风。');
    } else webCapture(take);
    change(id, (x) => {
      x.page = first;
      x.pos = 0;
      x.anchors = first ? {} : { 0: 0 };
      if (first) x.projection = [{ page: first, start: 0 }];
    });
    set({ id, time: 0, page: first, recording: 'live', ready: false, loop: false });
    startPolling();
  } catch (e) {
    releaseMic();
    clearPieces();
    set({ recording: 'off' });
    if (data().pending?.id === take.id)
      update((w) => {
        delete w.pending;
      });
    if (e instanceof DOMException && e.name === 'NotAllowedError')
      throw Error('没有麦克风权限。可在系统设置中允许后重试。');
    throw e;
  }
}
export async function toggleRecording() {
  const active = player().recording;
  if (!['live', 'paused'].includes(active) || player().writeIssue || chunks?.blocked) return;
  if (isAndroid) {
    const snap = await status('toggle');
    set({ recording: snap.paused ? 'paused' : 'live', time: (snap.elapsed || 0) / 1000, ...meter() });
  } else if (rec) {
    if (rec.state === 'recording') pauseCapture(rec);
    else {
      pausedFor += performance.now() - pauseAt;
      pauseAt = 0;
      rec.resume();
      set({ recording: 'live', ...meter() });
    }
  }
}
async function takeFile(take: Take) {
  if (take.platform === 'android') {
    if (!isAndroid) throw Error('请在录音设备上恢复。');
    const r = await fetch('/recordings/' + take.id);
    if (!r.ok) throw Error('这次录音没有完整结束，未找到可恢复的音频。');
    return r.blob();
  }
  await retryPieces();
  return new Blob(await readChunks(take.id), { type: take.mime });
}
async function cleanup(take: Take) {
  if (take.platform === 'android') await status('saved', { id: take.id });
  else await eraseChunks(take.id);
}
export async function finishTake(alreadyStopped = false) {
  const take = data().pending;
  if (!take || player().recording === 'saving') return;
  endPolling();
  const elapsed = player().time;
  set({ recording: 'saving', level: 0, writeIssue: undefined, failure: '' });
  try {
    if (!alreadyStopped) {
      if (isAndroid) {
        const s = await status('stop');
        if (s.error && !s.pending.includes(take.id)) throw Error(s.error);
      } else if (rec && rec.state !== 'inactive') {
        const input = rec;
        await new Promise<void>((ok, no) => {
          input.onstop = () => ok();
          input.onerror = () => no(Error('录音被中断。'));
          input.stop();
        });
      }
    }
    rec = undefined;
    releaseMic();
    const file = await takeFile(take);
    if (!file.size) throw Error('没有找到有效的录音片段，请检查录音时长。');
    let wave: Wave;
    try {
      wave = await probeAudio(file);
    } catch {
      wave = { duration: Math.max(elapsed, take.elapsed, 0.2), peaks: [] };
    }
    // After a reload only the durable pieces remain. The browser cannot
    // tell us whether the interrupted recorder had emitted its entire tail.
    const warning =
      take.platform !== 'web'
        ? ''
        : chunks?.lost
          ? '部分声音缺失，已保存可用片段。请回听并核对笔记时间。'
          : !chunks
            ? '已恢复暂存的录音。中断前未写入的声音可能缺失，请回听核对。'
            : '';
    const desc = newAttachment(
      file,
      (warning ? '课堂录音（恢复片段） · ' : '课堂录音 · ') + getLesson(take.lesson).date + '.' + take.format,
      'audio',
    );
    update(
      (w) => {
        const l = findLesson(w, take.lesson);
        const last = l.notes.reduce(
          (max, n) => Math.max(max, n.time),
          Math.max(l.projection?.at(-1)?.start ?? 0, ...Object.values(l.anchors)),
        );
        l.audio = desc.id;
        l.files.push(desc);
        l.peaks = wave.peaks;
        l.duration = Math.max(wave.duration, last + 0.05);
        l.pos = 0;
        l.page = l.projection?.[0].page ?? 0;
        l.updated = Date.now();
        delete w.pending;
      },
      new Map([[desc.id, file]]),
    );
    if (warning) recoveredAudio = { id: desc.id, warning };
    savedPending = { take, id: desc.id };
    await flush();
    await afterSaved(take);
  } catch (e) {
    set({ recording: 'recover', failure: e instanceof Error ? e.message : '暂时无法保存这次录音。' });
    throw e;
  }
}
async function afterSaved(take: Take) {
  const warning = recoveredAudio && recoveredAudio.id === savedPending?.id ? recoveredAudio.warning : '';
  savedPending = undefined;
  await cleanup(take).catch(() => {});
  clearPieces();
  set({ recording: 'off', failure: '', time: 0, page: 0 });
  await loadTrack(getLesson(take.lesson));
  if (warning) toast(warning, 'error');
  else window.dispatchEvent(new CustomEvent('mg-saved', { detail: take.lesson }));
}
export async function recover() {
  if (savedPending) {
    const point = savedPending;
    await flush();
    await afterSaved(point.take);
    return;
  }
  const take = data().pending;
  if (!take) return;
  // Keep the existing recovery dialog on repeated failures, instead of
  // switching back to "saving" and stacking another dialog on top of it.
  if (chunks?.blocked) await retryPieces();
  if (isAndroid) {
    const s = await status();
    if (s.running && s.id === take.id) {
      const l = getLesson(take.lesson);
      set({
        recording: s.paused ? 'paused' : 'live',
        id: l.id,
        time: (s.elapsed || 0) / 1000,
        page: l.page,
        ready: false,
        failure: '',
      });
      startPolling();
      return;
    }
  }
  await finishTake(true);
}
export async function discardTake() {
  const take = data().pending;
  if (!take) return;
  if (isAndroid && (await status()).running) throw Error('请先结束正在进行的录音。');
  if (!isAndroid && rec?.state === 'recording') throw Error('请先保存正在进行的录音。');
  update((w) => {
    const l = findLesson(w, take.lesson);
    if (l.projection) {
      const original = getLesson(l.id);
      for (const n of l.notes) if (n.pinnedPage == null) n.pinnedPage = pageAt(original, n.time);
      delete l.projection;
    }
    l.anchors = take.times;
    l.duration = l.notes.reduce((d, n) => Math.max(d, n.time + 1), take.initial);
    l.pos = Math.min(l.pos, l.duration);
    delete w.pending;
  });
  await flush();
  await cleanup(take).catch(() => {});
  clearPieces();
  set({ recording: 'off', writeIssue: undefined, failure: '' });
  if (player().id === take.lesson) await loadTrack(getLesson(take.lesson));
}
