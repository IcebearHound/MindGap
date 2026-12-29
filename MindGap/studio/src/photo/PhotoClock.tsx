import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Clock3, Check, Undo2, ChevronRight } from 'lucide-react';
import type { Lesson } from '../core/model.ts';
import { originLabel, segmentsOf } from '../core/timeline.ts';
import { excerpt, precise } from '../core/time.ts';
import { close, sheet } from '../core/navigation.ts';
import { data } from '../core/vault.ts';
import { isBusy } from '../core/media.ts';
import { Btn, ErrorLine, useLayer } from '../ui/common.tsx';
import { Excerpt } from '../ui/OriginalAudio.tsx';
import { useLessonAudio } from '../pwa/status.ts';
import { photoPoints, sameTimeline, type PhotoPoint } from './anchors.ts';
import { photoSpeech } from './speech.ts';
import './clock.css';

type Options = { l: Lesson; page: number; time: number; apply: (point: PhotoPoint) => void };
type Control = Options & { restore?: () => void; disabled: boolean; text: string; onInspect: () => void };
export function PhotoClock({ disabled, restore, text, onInspect, ...options }: Control) {
  const { l, page, time } = options;
  const settled = useDeferredValue(text);
  const speech = useMemo(
    () =>
      !restore && settled.trim() && l.cues.length && !isBusy() ? photoSpeech(l, page, settled) : undefined,
    [l, page, settled, !!restore],
  );
  if (isBusy() || !(l.audio || l.cues.length || l.projection) || !segmentsOf(l, page).length) return null;
  function inspect(suggested?: PhotoPoint) {
    onInspect();
    sheet('P' + (page + 1) + ' · 选择讲解时刻', <Clock {...options} suggested={suggested} />);
  }
  return (
    <div className="photo-clock-entry" aria-live="polite">
      <Btn icon={Clock3} small tone="quiet" disabled={disabled} onClick={() => inspect()}>
        {restore ? '已选时刻' : '对齐讲解'} · {precise(time)}
      </Btn>
      {restore && (
        <Btn small icon={Undo2} tone="quiet" onClick={restore}>
          还原时间
        </Btn>
      )}
      {speech && settled === text && speech.point.time !== time && (
        <button
          type="button"
          className="photo-speech"
          disabled={disabled}
          onClick={() => inspect(speech.point)}
        >
          <span>
            <b>图中文字与 {precise(speech.point.time)} 的讲解相近</b>
            <span>“{excerpt(speech.excerpt, 62)}”</span>
          </span>
          <ChevronRight size={18} />
        </button>
      )}
    </div>
  );
}

const windowSize = 16;
function Clock({ l, page, time, apply, suggested }: Options & { suggested?: PhotoPoint }) {
  const audio = useLessonAudio(l);
  const id = useLayer();
  const visits = segmentsOf(l, page);
  const points = useMemo(() => photoPoints(l, page), [l, page]);
  const initial =
    suggested &&
    points.find((p) => p.time === suggested.time && p.visit === suggested.visit && p.cue === suggested.cue);
  const [filter, search] = useState('');
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q
      ? points.filter((p) => p.cue?.text.toLowerCase().includes(q) || precise(p.time).includes(q))
      : points;
  }, [points, filter]);
  const [offset, from] = useState(() => {
    if (initial) {
      const index = points.indexOf(initial);
      return index - (index % windowSize);
    }
    let k = points.length - 1;
    while (k >= 0 && points[k].time > time) k--;
    return k >= 0 && time < visits[points[k].visit].end ? k - (k % windowSize) : 0;
  });
  const [selected, choose] = useState<PhotoPoint | undefined>(initial);
  const mark = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!initial) return;
    // A child effect runs before its parent opens the dialog. Wait for
    // the top layer so a late cue is visible above the action bar.
    const raf = requestAnimationFrame(() => mark.current?.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(raf);
  }, [initial]);
  const [error, warn] = useState('');
  const start = useRef<HTMLDivElement>(null);
  function move(offset: number) {
    choose(undefined);
    from(offset);
    start.current?.scrollIntoView({ block: 'start' });
  }
  function accept() {
    if (!selected) return;
    const current = data().lessons.find((r) => r.id === l.id);
    if (!current || isBusy() || !sameTimeline(l, current)) {
      warn('课堂时间轴已变，请返回重新核对。');
      return;
    }
    apply(selected);
    close(id);
  }
  const end =
    selected &&
    Math.min(
      visits[selected.visit].end,
      selected.time + 24,
      Math.max(selected.time + 2, selected.cue?.end ?? Infinity),
    );
  return (
    <div className="photo-clock" ref={start}>
      <div className="sub">
        照片在 {precise(time)}。
        {audio ? '可先试听，再对齐到片段起点。' : l.cues.length ? '选一句，对齐到句首。' : '选择本页的起点。'}
      </div>
      {points.length > windowSize && (
        <input
          aria-label="查找讲解"
          type="search"
          value={filter}
          maxLength={120}
          placeholder="搜转写或时间"
          onChange={(e) => {
            search(e.target.value);
            from(0);
            choose(undefined);
          }}
        />
      )}
      {!filtered.length && <p>没找到这句话，换个词或时间试试。</p>}
      <div role="group" aria-label="本页讲解">
        {filtered.slice(offset, offset + windowSize).map((point, i) => {
          const span = visits[point.visit];
          const first = !i || filtered[offset + i - 1].visit !== point.visit;
          const label = l.projection ? '翻页轨迹' : originLabel(span);
          return (
            <div key={i}>
              {first && (
                <div className="photo-period">
                  {visits.length > 1 && '第 ' + (point.visit + 1) + ' 次 · '}
                  {precise(span.start)} – {precise(span.end)} · {label}
                </div>
              )}
              <button
                type="button"
                aria-pressed={selected === point}
                ref={point === initial ? mark : undefined}
                className="photo-point"
                onClick={() => choose(point)}
              >
                <time>{precise(point.time)}</time>
                <span>
                  {point.cue?.origin === 'asr' && '自动转写 · '}
                  {point.cue ? excerpt(point.cue.text, 240) : '本段起点'}
                </span>
                {selected === point && <Check size={16} />}
              </button>
            </div>
          );
        })}
      </div>
      {filtered.length > windowSize && (
        <div className="between">
          <Btn small disabled={!offset} onClick={() => move(offset - windowSize)}>
            上一组
          </Btn>
          <small>
            {offset + 1}–{Math.min(offset + windowSize, filtered.length)} / {filtered.length}
          </small>
          <Btn
            small
            disabled={offset + windowSize >= filtered.length}
            onClick={() => move(offset + windowSize)}
          >
            下一组
          </Btn>
        </div>
      )}
      <div className="photo-clock-end">
        {audio && selected && end != null && end > selected.time && (
          <Excerpt key={selected.time} lesson={l} start={selected.time} end={end} />
        )}
        {error && <ErrorLine message={error} />}
        <div className="actions">
          <Btn onClick={() => close(id)}>返回编辑</Btn>
          <Btn tone="accent" disabled={!selected} onClick={accept}>
            {selected ? '对齐到 ' + precise(selected.time) : '请选择时刻'}
          </Btn>
        </div>
      </div>
    </div>
  );
}
