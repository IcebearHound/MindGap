import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Clock3, FastForward, Pause, Play, Plus, Rewind, X } from 'lucide-react';
import type { Cue } from '../core/model.ts';
import { isBusy, pause, player } from '../core/media.ts';
import { toast } from '../core/navigation.ts';
import { clamp, excerpt, precise } from '../core/time.ts';
import { Btn, ErrorLine } from '../ui/common.tsx';
import { useDraftAudio } from './listen.ts';
import { recordingTime, type Calibration, type CuePoint, type Materials } from './plan.ts';

const maxOptions = 150;
function Sentence({
  cues,
  label,
  index,
  choose,
}: {
  cues: Cue[];
  label: string;
  index: number;
  choose: (i: number) => void;
}) {
  const [query, search] = useState('');
  // A long class can contain 100k cues. Limit the native picker, not the
  // choices: search the entire file, with direct access by sentence number.
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hits: number[] = [];
    if (/^\d+$/.test(q) && cues[+q - 1]) hits.push(+q - 1);
    for (let i = 0; i < cues.length && hits.length <= maxOptions; i++) {
      if (i !== hits[0] && (!q || cues[i].text.toLowerCase().includes(q))) hits.push(i);
    }
    return hits;
  }, [query, cues]);
  const options = useMemo(() => {
    const rows = found.slice(0, maxOptions);
    if (!rows.includes(index)) rows.unshift(index);
    return rows.map((i) => (
      <option key={i} value={i}>
        第 {i + 1} 段 · {excerpt(cues[i].text, 64)}
      </option>
    ));
  }, [found, cues, index]);
  return (
    <>
      {cues.length > maxOptions && (
        <>
          <input
            type="search"
            autoComplete="off"
            aria-label={'搜索' + label}
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="搜索字幕关键词或段号"
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
          />
          <small className="sub">
            {found.length > maxOptions
              ? '显示前 150 条，可按段号直达。'
              : '找到 ' + found.length + ' 段，当前选择仍保留。'}
          </small>
        </>
      )}
      <div className="sync-sentence">
        <b className="clamp" aria-hidden="true">
          第 {index + 1} 段 · {excerpt(cues[index].text, 110)}
        </b>
        <ChevronDown size={17} className="brand-ink" />
        <select aria-label={label + '原字幕'} value={index} onChange={(e) => choose(+e.target.value)}>
          {options}
        </select>
      </div>
    </>
  );
}

export function ClockEditor({
  audio,
  cues,
  points,
  change,
  problem,
}: {
  audio: NonNullable<Materials['audio']>;
  cues: Cue[];
  points: Calibration;
  change: (points: Calibration) => void;
  problem: string;
}) {
  const sound = useDraftAudio(audio.file);
  const [now, setTime] = useState(0);
  const [playing, mark] = useState<number>();
  const end = audio.wave.duration;
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (problem || points.length > 1) bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [problem, points.length]);

  async function listen(at: number) {
    if (isBusy()) return toast('请先结束当前录音。', 'info');
    const el = sound.current!;
    if (!el.paused && playing === at) return el.pause();
    try {
      el.currentTime = at;
      mark(at);
      await el.play();
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      mark(undefined);
      toast('无法试听，请检查录音格式。', 'error');
    }
  }
  function skip(step: number) {
    const el = sound.current!;
    el.currentTime = clamp(el.currentTime + step, 0, end);
  }
  function marker(point: CuePoint, second: boolean) {
    const label = second ? '第二句' : '第一句';
    const raw = cues[point.index];
    const update = (next: CuePoint) =>
      change(second ? [points[0], next] : points[1] ? [next, points[1]] : [next]);
    function capture() {
      const el = sound.current!;
      el.pause();
      update({ ...point, time: precise(el.currentTime) });
    }
    let target: number;
    try {
      target = recordingTime(point.time);
    } catch {
      target = NaN;
    }
    return (
      <div className="sync-point">
        <Sentence
          cues={cues}
          label={label}
          index={point.index}
          choose={(index) => update({ index, time: '' })}
        />
        <div className="between">
          {raw.start < end ? (
            <button
              className="link"
              type="button"
              aria-label={(playing === raw.start ? '暂停' : '试听') + label + '原时间'}
              onClick={() => listen(raw.start)}
            >
              {playing === raw.start ? <Pause size={14} /> : <Play size={14} />} 原 {precise(raw.start)}
            </button>
          ) : (
            <small className="sub">原 {precise(raw.start)}（越界）</small>
          )}
          <button className="link" type="button" onClick={capture} aria-label={label + '用当前时刻'}>
            用当前时刻
          </button>
        </div>
        <div className="row">
          <label>
            录音起点
            <input
              aria-label={label + '录音起点'}
              placeholder="分:秒或秒数"
              autoComplete="off"
              value={point.time}
              maxLength={18}
              onChange={(e) => update({ ...point, time: e.target.value })}
            />
          </label>
          <Btn
            tone="soft"
            icon={playing === target ? Pause : Play}
            aria-label={(playing === target ? '暂停' : '试听') + label + '录音起点'}
            disabled={!(target >= 0 && target < end)}
            onClick={() => listen(target)}
          >
            {playing === target ? '暂停' : '试听'}
          </Btn>
        </div>
      </div>
    );
  }
  return (
    <div className="sync-editor">
      <b className="row brand-ink">
        <Clock3 size={18} />
        校正字幕时间
      </b>
      <small className="sub">选一句熟悉的字幕，标出它在录音里的起点。</small>
      <audio
        controls
        controlsList="nodownload noremoteplayback"
        ref={sound}
        preload="metadata"
        aria-label="校正用录音"
        onPlay={(e) => {
          if (isBusy()) e.currentTarget.pause();
          else if (player().playing) pause();
        }}
        onPause={() => mark(undefined)}
        onEmptied={() => mark(undefined)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
      />
      <div className="between">
        <button type="button" className="link" onClick={() => skip(-2)}>
          <Rewind size={15} />退 2 秒
        </button>
        <b>{precise(now)}</b>
        <button type="button" className="link" onClick={() => skip(2)}>
          进 2 秒<FastForward size={15} />
        </button>
      </div>
      {marker(points[0], false)}
      {points[1] ? (
        <>
          <div className="between">
            <b>再对一句较晚的字幕</b>
            <button type="button" className="link" onClick={() => change([points[0]])}>
              <X size={16} />
              移除
            </button>
          </div>
          {marker(points[1], true)}
        </>
      ) : (
        cues.at(-1)!.start > cues[0].start && (
          <button
            type="button"
            className="link"
            onClick={() => change([points[0], { index: cues.length - 1, time: '' }])}
          >
            <Plus size={16} />
            越往后越偏？再对一句
          </button>
        )
      )}
      <div ref={bottom}>
        <ErrorLine message={problem} />
      </div>
    </div>
  );
}
