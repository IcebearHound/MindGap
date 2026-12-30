import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useUI } from '../core/navigation.ts';
import { useLayer } from '../ui/common.tsx';

type Source = 'line' | 'recite' | 'a' | 'b' | 'pair' | 'head' | 'tail';
export function useSound() {
  const id = useLayer();
  const active = useUI((s) => s.layers.at(-1)?.id === id);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [kind, choose] = useState<Source>();
  const [elapsed, move] = useState(0);
  const [error, warn] = useState('');
  const [finished, mark] = useState(false);
  const stop = useCallback(() => {
    const a = audio.current;
    if (a) {
      audio.current = null;
      a.onplay = a.onpause = a.ontimeupdate = a.onended = a.onerror = null;
      const url = a.src;
      a.pause();
      a.removeAttribute('src');
      a.load();
      URL.revokeObjectURL(url);
    }
    move(0);
    choose(undefined);
    mark(false);
    warn('');
  }, []);
  useLayoutEffect(() => {
    if (!active) stop();
    const changed = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', changed);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', changed);
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [active, stop]);
  useEffect(() => {
    if (!kind) return;
    const timer = window.setInterval(() => {
      if (audio.current) move(audio.current.currentTime);
    }, 80);
    return () => window.clearInterval(timer);
  }, [kind]);
  function play(source: Blob, mode: Source) {
    stop();
    if (!active || document.hidden || kind === mode) return;
    const a = new Audio();
    audio.current = a;
    a.src = URL.createObjectURL(source);
    const fail = () => {
      if (audio.current !== a) return;
      stop();
      warn('无法播放这段声音，请重试或检查音频文件。');
    };
    a.onerror = fail;
    a.ontimeupdate = () => {
      if (audio.current === a) move(a.currentTime);
    };
    a.onended = () => {
      if (audio.current !== a) return;
      stop();
      mark(mode === 'recite');
    };
    a.onpause = () => {
      if (audio.current === a && !a.ended) stop();
    };
    choose(mode);
    void a.play().catch(fail);
  }
  function check(seconds: number) {
    if (kind === 'recite' && audio.current && audio.current.readyState) {
      audio.current.currentTime = 2 * seconds;
      move(2 * seconds);
    }
  }
  return { kind, elapsed, finished, error, stop, play, check };
}
