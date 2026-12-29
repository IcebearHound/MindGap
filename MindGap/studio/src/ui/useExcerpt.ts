import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Lesson } from '../core/model.ts';
import { recordingSource } from '../core/recordingSource.ts';
import { clamp } from '../core/time.ts';

type Span = { start: number; end: number };

// Ephemeral, seekable audio for all short previews. Never write to the
// lecture player or resume after the listener dismissed/minimized a sheet.
export function useExcerpt(
  lesson: Lesson,
  start: number,
  end: number,
  initial = start,
  active = true,
  verified?: { source: Blob; clipped: boolean },
) {
  const audio = useRef<HTMLAudioElement>(null);
  const [at, move] = useState(initial);
  const pending = useRef(initial);
  const [ready, enable] = useState(false);
  const [playing, playingNow] = useState(false);
  const [error, warn] = useState('');
  const [attempt, reload] = useState(0);
  const [repeat, showRepeat] = useState<Span>();
  const cycle = useRef<Span | undefined>(undefined);
  const audible = useRef(active);
  useLayoutEffect(() => {
    audible.current = active;
    if (!active) audio.current?.pause();
    return () => {
      audible.current = false;
    };
  }, [active]);
  function loop(range?: Span) {
    cycle.current = range;
    if (audio.current && verified?.clipped)
      audio.current.loop = !!range && range.start === start && range.end === end;
    showRepeat(range);
  }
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
      if (a.loop && !a.paused) return move(clamp(t, start, end));
      const range = cycle.current;
      if (
        range &&
        (t >= range.end || a.ended) &&
        audible.current &&
        !document.hidden &&
        (!a.paused || a.ended) &&
        a.duration > range.start
      ) {
        const ended = a.ended;
        a.currentTime = range.start;
        move(range.start);
        if (ended) begin(a);
      } else if (t >= end || a.ended) {
        a.pause();
        move(end);
      } else move(Math.max(start, t));
    };
    const hide = () => {
      if (document.hidden) a.pause();
    };
    document.addEventListener('visibilitychange', hide);
    a.onloadedmetadata = () => {
      if (a.duration <= start || (verified && a.duration + 0.05 < end)) return failed();
      a.currentTime = pending.current;
      enable(true);
    };
    a.onplay = () => {
      if (!audible.current || document.hidden) return a.pause();
      playingNow(true);
      window.clearInterval(timer);
      timer = window.setInterval(tick, verified && !verified.clipped ? 20 : 45);
    };
    a.onpause = pause;
    a.onended = a.onseeked = tick;
    a.onerror = failed;
    (verified ? Promise.resolve(verified.source) : recordingSource(lesson, cancel.signal))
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
  }, [lesson.audio, start, end, attempt, verified]);
  function begin(a: HTMLAudioElement) {
    if (!audible.current || document.hidden) return;
    void a.play().catch((e) => {
      if (e.name !== 'AbortError') warn('暂时无法播放这段录音，请回到课堂重试。');
    });
  }
  function play() {
    const a = audio.current!;
    if (!a.paused) return a.pause();
    const range = cycle.current ?? { start, end };
    if (at >= range.end - 0.025 || a.currentTime < range.start || a.ended) a.currentTime = range.start;
    begin(a);
  }
  function seek(time: number) {
    const a = audio.current!;
    const t = clamp(time, start, end);
    if (cycle.current && (t < cycle.current.start || t >= cycle.current.end)) loop();
    if (t === end) a.pause();
    move(t);
    pending.current = t;
    if (a.readyState && !a.error) a.currentTime = t;
  }
  function retry() {
    enable(false);
    warn('');
    loop();
    pending.current = initial;
    move(initial);
    reload(attempt + 1);
  }
  return { audio, at, ready, playing, error, repeat, loop, seek, play, retry };
}
