import { useEffect, useImperativeHandle, type Ref } from 'react';
import { Headphones, Pause, Play, RotateCcw } from 'lucide-react';
import type { Lesson } from '../core/model.ts';
import { playbackRates } from '../core/media.ts';
import { useLessonAudio } from '../pwa/status.ts';
import { useExcerpt } from './useExcerpt.ts';
import { clock, precise } from '../core/time.ts';
import { segmentAt } from '../core/timeline.ts';
import { ErrorLine, IconBtn } from './common.tsx';

// This is an excerpt, not a second playhead for the entire lecture. In
// particular, seeking or replaying it must never change the student's page.
export function OriginalAudio({ l, time }: { l: Lesson; time: number }) {
  const audio = useLessonAudio(l);
  const row = segmentAt(l, time);
  const end = Math.min(l.duration, time + 24, Math.max(time + 2, row?.end ?? l.duration));
  if (!l.audio || time >= end) return <small className="sub">这里已到录音结尾。</small>;
  if (!audio) return <small className="sub">示例录音未缓存，可先对照文字。</small>;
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
  const { audio, at, ready, playing, error, seek, play, retry } = useExcerpt(
    lesson,
    start,
    end,
    initial,
    active,
  );
  useImperativeHandle(ref, () => ({ seek }));
  useEffect(() => onPosition?.(at), [at, onPosition]);
  return (
    <div className="memory-audio">
      <audio ref={audio} hidden preload="metadata" />
      <span>
        <Headphones size={15} />
        原声 · {clock(start)} – {clock(end)}
        {error ? (
          <button className="clip-retry" onClick={retry}>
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
