import { useEffect, useMemo, useState } from 'react';
import { AudioLines, Headphones, Pause, Play, Repeat2, RotateCcw } from 'lucide-react';
import { useUI } from '../core/navigation.ts';
import { isDemoAudio, type Lesson, type Voice } from '../core/model.ts';
import { clamp } from '../core/time.ts';
import { recordingSource } from '../core/recordingSource.ts';
import { clipLength, clipRange, clipTime, recording, voiceStamp, type Selection } from '../core/voice.ts';
import { useLayer } from '../ui/common.tsx';
import { useExcerpt } from '../ui/useExcerpt.ts';
import { waveform } from '../ui/waveform.ts';
import { envelope, extract } from './cut.ts';
import './voice.css';

type Ready = { source: Blob; voice: Voice; clipped: boolean; detail?: string; limitation?: string };
type Load = { progress: number; ready?: Ready; error?: string; preparing?: boolean };

// A player can never be rebound to another file between verification and play.
// Keep a single verified Blob until this view is dismissed, not in a global cache.
export function useClip(l: Lesson, selection: Selection & { stamp?: string }) {
  const { audio, duration, from, to, stamp } = selection;
  const [retry, again] = useState(0);
  const task = useMemo(() => ({}), [l.id, l.audio, l.files, from, to, duration, audio, stamp, retry]);
  const [current, update] = useState<{ task: object; load: Load }>();
  const load: Load = current?.task === task ? current.load : { progress: 0 };
  useEffect(() => {
    const cancel = new AbortController();
    const { signal } = cancel;
    const set = (next: Load) => {
      if (!signal.aborted) update({ task, load: next });
    };
    async function prepare() {
      const track = recording(l, selection);
      const source = await recordingSource(track, signal);
      signal.throwIfAborted();
      const actual = await voiceStamp(source, signal, (progress) => set({ progress }));
      signal.throwIfAborted();
      if (stamp && actual !== stamp)
        throw Error('录音内容已改变，已停止播放。请在「课堂文件」核对建卡时的原件。');
      const voice = { audio, from, to, duration, stamp: actual };
      // Use exactly the same samples in the card and in its offline copy.
      // A timer alone cannot stop audio on the boundary on a busy WebView.
      set({ progress: 100, preparing: true });
      try {
        const wav = await extract(source, voice, signal);
        signal.throwIfAborted();
        const detail = waveform(await envelope(wav), 96);
        set({ progress: 100, ready: { source: wav, voice, detail, clipped: true } });
      } catch (e) {
        signal.throwIfAborted();
        const limitation =
          e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) ? e.message : '当前设备无法截取录音。';
        set({ progress: 100, ready: { source, voice, clipped: false, limitation } });
      }
    }
    prepare().catch((e) => {
      if (!signal.aborted)
        set({
          progress: 0,
          error:
            e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
              ? e.message
              : '无法读取录音。请在「课堂文件」检查原件。',
        });
    });
    return () => cancel.abort();
  }, [task]);
  return { ...load, retry: () => again((n) => n + 1) };
}

const rates = [1, 1.25, 1.5, 2, 0.75, 0.5];
type ClipLoad = ReturnType<typeof useClip>;
type PlaybackProps = { l: Lesson; ready: Ready; onReady?: (ready: boolean) => void };

function Playback({ l, ready, onReady }: PlaybackProps) {
  const { voice, clipped, detail } = ready;
  const start = voice.from / 10;
  const end = voice.to / 10;
  const id = useLayer();
  const active = useUI((ui) => ui.layers.at(-1)?.id === id);
  const offset = clipped ? start : 0;
  const left = start - offset;
  const right = clipped ? (voice.to - voice.from) / 10 : end;
  const p = useExcerpt(l, left, right, left, active, ready);
  const [rate, speed] = useState(1);
  const { audio, playing, play, loop, repeat } = p;
  const at = clamp(p.at + offset, start, end);
  const seek = (t: number) => p.seek(t >= end ? right : t - offset);
  const overview = useMemo(
    () =>
      l.audio === voice.audio
        ? waveform(
            l.peaks.slice(
              Math.floor((l.peaks.length * start) / l.duration),
              Math.ceil((l.peaks.length * end) / l.duration),
            ),
            96,
          )
        : '',
    [l.audio, voice.audio, l.duration, l.peaks, start, end],
  );
  const peaks = detail || overview;
  const pct = clamp((at - start) / (end - start), 0, 1);
  const displayTime = clipTime(Math.floor(at * 10 + 1e-5));
  const demo = isDemoAudio({ ...l, audio: voice.audio });
  const label = demo ? '合成示例' : l.audio === voice.audio ? '课堂原声' : '建卡时的录音';
  useEffect(() => {
    onReady?.(p.ready && !p.error);
    return () => onReady?.(false);
  }, [onReady, p.ready, p.error]);
  useEffect(() => {
    if (audio.current && p.ready) audio.current.playbackRate = rate;
  }, [rate, p.ready, audio]);
  const toggle = () => {
    if (repeat) loop();
    else {
      loop({ start: left, end: right });
      if (!playing && p.ready) play();
    }
  };
  return (
    <div className="voice-player" role="group" aria-label={'原声卡选段 ' + clipRange(voice)}>
      <audio ref={audio} hidden preload="metadata" />
      <div className="vc-meta">
        <span>
          <AudioLines size={16} />
          {label}
        </span>
        <time>{clipRange(voice)}</time>
      </div>
      {p.error ? (
        <div className="vc-error" role="alert">
          {p.error}
          <button type="button" onClick={p.retry}>
            重试
          </button>
        </div>
      ) : (
        <>
          <div className="vc-track">
            <button
              type="button"
              className="vc-play"
              onClick={play}
              disabled={!p.ready}
              aria-label={playing ? '暂停卡片原声' : '播放卡片原声'}
            >
              {playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}
            </button>
            <div
              className={'vc-wave' + (peaks ? '' : ' vc-line')}
              data-resolution={detail ? 'selection' : overview ? 'overview' : 'time'}
            >
              {peaks && (
                <svg
                  viewBox="0 0 384 32"
                  preserveAspectRatio="none"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d={peaks} opacity=".58" />
                  <path d={peaks} style={{ clipPath: 'inset(0 ' + (1 - pct) * 100 + '% 0 0)' }} />
                </svg>
              )}
              {!peaks && <span style={{ width: pct * 100 + '%' }} />}
              <i style={{ left: pct * 100 + '%' }} />
              <input
                type="range"
                data-playhead=""
                min={start}
                max={end}
                value={at}
                step="any"
                disabled={!p.ready}
                aria-label="卡片原声进度"
                aria-valuetext={displayTime}
                onChange={(e) => seek(e.currentTarget.valueAsNumber)}
                onKeyDown={(e) => {
                  if (e.key === ' ') {
                    e.preventDefault();
                    if (!e.repeat) play();
                  }
                  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    e.preventDefault();
                    seek(at + (e.key === 'ArrowRight' ? 0.1 : -0.1));
                  }
                }}
              />
            </div>
          </div>
          <div className="vc-foot">
            <time>
              {p.ready ? displayTime : '载入中…'} <span>· {clipLength(voice)}</span>
            </time>
            <button
              type="button"
              className="vc-speed"
              aria-label={'卡片播放速度 ' + rate + ' 倍'}
              onClick={() => speed(rates[(rates.indexOf(rate) + 1) % rates.length])}
            >
              {rate}×
            </button>
            <button
              type="button"
              className="vc-repeat"
              disabled={!p.ready}
              onClick={toggle}
              aria-pressed={!!repeat}
            >
              <Repeat2 size={16} />
              循环
            </button>
          </div>
          {!clipped && <small className="vc-fallback">当前设备用整份录音定位回听，起止可能略有偏差。</small>}
        </>
      )}
    </div>
  );
}

export function ClipView({
  l,
  clip,
  load,
  onReady,
}: {
  l: Lesson;
  clip: Selection;
  load: ClipLoad;
  onReady?: (ready: boolean) => void;
}) {
  if (load.ready) return <Playback ready={load.ready} l={l} onReady={onReady} />;
  return (
    <div className="vc-status">
      <div className="row wrap">
        <Headphones size={16} />
        <time>{clipRange(clip)}</time>
      </div>
      {load.error ? (
        <div className="vc-error" role="alert">
          <span>{load.error}</span>
          {clip.audio && (
            <button type="button" className="link" onClick={load.retry}>
              <RotateCcw size={14} />
              重试
            </button>
          )}
        </div>
      ) : (
        <small role="status">
          {load.preparing ? '正在准备选段…' : '正在核对录音 · ' + load.progress + '%'}
        </small>
      )}
    </div>
  );
}

function StoredPlayer({ l, voice }: { l: Lesson; voice: Voice }) {
  const load = useClip(l, voice);
  return <ClipView l={l} clip={voice} load={load} />;
}
export function VoicePlayer({ l, voice }: { l: Lesson; voice: Voice }) {
  return <StoredPlayer key={JSON.stringify([l.id, voice])} l={l} voice={voice} />;
}
