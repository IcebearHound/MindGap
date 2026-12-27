import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Headphones, Pause, Play, RotateCcw } from 'lucide-react';
import type { Lesson } from '../core/model.ts';
import { playbackRates } from '../core/media.ts';
import { recordingSource } from '../core/recordingSource.ts';
import { clamp, clock, precise } from '../core/time.ts';
import { segmentAt } from '../core/timeline.ts';
import { ErrorLine, IconBtn } from './common.tsx';

// This is an excerpt, not a second playhead for the entire lecture. In
// particular, seeking or replaying it must never change the student's page.
export function OriginalAudio({ l, time }: { l: Lesson; time: number }) {
  const row = segmentAt(l, time);
  const end = Math.min(l.duration, time + 24, Math.max(time + 2, row?.end ?? l.duration));
  if (!l.audio || time >= end) return <small className="sub">这里已到录音结尾。</small>;
  return <Excerpt key={[l.id, l.audio, time, end].join(':')} lesson={l} start={time} end={end} />;
}

export type ClipControl = { seek: (t: number) => void };
type ClipProps = {
  lesson: Lesson;
  start: number;
  end: number;
  initial?: number;
  active?: boolean;
  ref?: Ref<ClipControl>;
  onPosition?: (t: number) => void;
};
export function Excerpt({ lesson, start, end, initial = start, active = true, ref, onPosition }: ClipProps) {
  const audio = useRef<HTMLAudioElement>(null);
  const [at, move] = useState(initial);
  const pending = useRef(initial);
  const [ready, enable] = useState(false);
  const [playing, playingNow] = useState(false);
  const [error, warn] = useState('');
  const [attempt, retry] = useState(0);
  useImperativeHandle(ref, () => ({ seek }));
  useEffect(() => onPosition?.(at), [at, onPosition]);
  // Opening a related record suspends the excerpt; coming back must not
  // unexpectedly start sound or lose the current second.
  useEffect(() => {
    if (!active) audio.current?.pause();
  }, [active]);
  useEffect(() => {
    const a = audio.current!;
    const cancel = new AbortController();
    let url = '',
      timer = 0;
    const pause = () => {
      window.clearInterval(timer);
      playingNow(false);
    };
    const failed = () => {
      a.pause();
      pause();
      enable(false);
      warn('这段录音暂时无法定位，可回到课堂检查音轨。');
    };
    const tick = () => {
      if (a.seeking || !a.readyState) return;
      const t = a.currentTime;
      if (t < start - 0.05) return failed();
      if (t >= end || a.ended) {
        a.pause();
        move(end);
      } else move(Math.max(start, t));
    };
    const hide = () => {
      if (document.hidden) a.pause();
    };
    document.addEventListener('visibilitychange', hide);
    a.onloadedmetadata = () => {
      if (a.duration <= start) return failed();
      a.currentTime = pending.current;
      enable(true);
    };
    a.onplay = () => {
      playingNow(true);
      window.clearInterval(timer);
      timer = window.setInterval(tick, 60);
    };
    a.onpause = pause;
    a.onended = a.onseeked = tick;
    a.onerror = failed;
    recordingSource(lesson, cancel.signal)
      .then((blob) => {
        if (cancel.signal.aborted) return;
        url = URL.createObjectURL(blob);
        a.src = url;
      })
      .catch((e) => {
        if (!cancel.signal.aborted) warn(e instanceof Error ? e.message : '无法读取原声。');
      });
    return () => {
      cancel.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', hide);
      a.onplay = a.onpause = a.onended = a.onseeked = a.onloadedmetadata = a.onerror = null;
      a.pause();
      a.removeAttribute('src');
      a.load();
      if (url) URL.revokeObjectURL(url);
    };
  }, [lesson.audio, start, end, attempt]);
  function play() {
    const a = audio.current!;
    if (!a.paused) return a.pause();
    if (at >= end - 0.025 || a.currentTime < start || a.ended) a.currentTime = start;
    void a.play().catch((e) => {
      if (e.name !== 'AbortError') warn('暂时无法播放这段录音，请回到课堂重试。');
    });
  }
  function seek(time: number) {
    const a = audio.current!;
    const t = clamp(time, start, end);
    if (t === end) a.pause();
    move(t);
    // A timestamp in the transcript is usable even before metadata arrives.
    pending.current = t;
    if (a.readyState && !a.error) a.currentTime = t;
  }
  return (
    <div className="memory-audio">
      <audio ref={audio} hidden preload="metadata" />
      <span>
        <Headphones size={15} />
        原声 · {clock(start)} – {clock(end)}
        {error ? (
          <button
            className="clip-retry"
            onClick={() => {
              enable(false);
              warn('');
              pending.current = initial;
              move(initial);
              retry(attempt + 1);
            }}
          >
            重新载入
          </button>
        ) : (
          <select
            aria-label="片段播放速度"
            title="只调整这段原声的速度"
            defaultValue="1"
            disabled={!ready}
            onChange={(e) => {
              audio.current!.playbackRate = Number(e.currentTarget.value);
            }}
          >
            {playbackRates.map((rate) => (
              <option key={rate} value={rate}>
                {rate}×
              </option>
            ))}
          </select>
        )}
      </span>
      {error ? (
        <ErrorLine message={error} />
      ) : (
        <div className="excerpt-controls">
          <IconBtn
            icon={playing ? Pause : Play}
            label={playing ? '暂停课堂原声' : '回听课堂原声'}
            disabled={!ready}
            onClick={play}
          />
          <input
            type="range"
            min={start}
            max={end}
            step="any"
            aria-label="原声片段进度"
            aria-valuetext={precise(at)}
            disabled={!ready}
            value={at}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
              e.preventDefault();
              seek(at + (['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 1));
            }}
            onChange={(e) => seek(e.currentTarget.valueAsNumber)}
          />
          <time>{ready ? clock(at) : '载入中'}</time>
          <IconBtn label="回到片段开头" icon={RotateCcw} onClick={() => seek(start)} disabled={!ready} />
        </div>
      )}
    </div>
  );
}
