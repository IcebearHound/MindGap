import { useEffect, useRef } from 'react';
import { useUI } from '../core/navigation.ts';
import { useLayer } from '../ui/common.tsx';

// Release local playback when a file picker task, discard prompt or another
// preview takes over. Never seek the current lesson's own player.
export function useDraftAudio(file?: File) {
  const sound = useRef<HTMLAudioElement>(null);
  const layer = useLayer();
  const active = useUI((s) => s.layers.at(-1)?.id === layer);
  useEffect(() => {
    const el = sound.current;
    if (!file || !el || !active) return;
    const src = URL.createObjectURL(file);
    el.src = src;
    const hide = () => {
      if (document.hidden) el.pause();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      el.pause();
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(src);
    };
  }, [file, active]);
  return sound;
}
