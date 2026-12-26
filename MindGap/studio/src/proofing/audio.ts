import { useEffect, useRef, useState } from 'react';
import { sampleAudio } from '../core/engines.ts';
import { isDemoAudio, type Lesson } from '../core/model.ts';
import { readFile } from '../core/vault.ts';

// A separate element, never the lesson transport. A late IndexedDB read must
// not start sound after another clip was chosen or the sheet was closed.
export function useClip(lesson: Lesson) {
  const handle = useRef<(() => void) | null>(null);
  const [playing, setPlaying] = useState<number>();
  const [error, setError] = useState('');
  function stop() {
    handle.current?.();
    setPlaying(undefined);
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      handle.current?.();
    };
  }, [lesson]);
  async function play(i: number) {
    stop();
    setError('');
    if (!lesson.audio || playing === i) return;
    const c = lesson.cues[i],
      start = Math.max(0, c.start - 0.22);
    const end = Math.min(lesson.duration, c.start + 15, Math.max(c.end + 0.18, c.start + 0.65));
    const audio = new Audio();
    let url = '',
      timer = 0,
      active = true;
    handle.current = () => {
      active = false;
      handle.current = null;
      window.clearInterval(timer);
      audio.onended = audio.onerror = audio.ontimeupdate = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      if (url) URL.revokeObjectURL(url);
    };
    setPlaying(i);
    function fail() {
      if (!active) return;
      stop();
      setError('这段原声暂时无法播放，仍可对照文字。');
    }
    try {
      if (!isDemoAudio(lesson)) {
        const blob = await readFile(lesson.audio);
        if (!active) return;
        url = URL.createObjectURL(blob);
      }
      audio.onerror = fail;
      audio.onended = () => {
        if (active) stop();
      };
      audio.src = url || sampleAudio;
      audio.currentTime = start;
      await audio.play();
      if (!active) return;
      const tick = () => {
        if (!active || audio.seeking) return;
        if (audio.currentTime < start - 0.7) fail();
        else if (audio.currentTime >= end) stop();
      };
      audio.ontimeupdate = tick;
      timer = window.setInterval(tick, 60);
      tick();
    } catch {
      fail();
    }
  }
  return { playing, play, stop, error };
}
