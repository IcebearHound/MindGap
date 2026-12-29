import { useEffect, useMemo, useRef, useState } from 'react';
import { Captions, Flag, Headphones, Pause, Play, Repeat, Repeat1, Scissors } from 'lucide-react';
import { playbackRates } from '../core/media.ts';
import type { Lesson, Note } from '../core/model.ts';
import { SaveVoice } from '../voice/Create.tsx';
import { clock, precise, clamp } from '../core/time.ts';
import { IconBtn } from '../ui/common.tsx';
import { useExcerpt } from '../ui/useExcerpt.ts';
import { waveform } from '../ui/waveform.ts';
import { activeLine, boundsOf, moveEdge, selectCut, type Cut, type Passage } from './session.ts';

function Nudge({ back, press }: { back?: boolean; press: () => void }) {
  const label = back ? '回退 3 秒' : '前进 3 秒';
  return (
    <button type="button" className="ico-btn rw-nudge" aria-label={label} title={label} onClick={press}>
      <svg
        width="25"
        height="25"
        viewBox="0 0 26 26"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path
          transform={back ? 'translate(26 0) scale(-1 1)' : undefined}
          d="M18 1.6 21.2 6l-5.5.3M21 6a10 10 0 1 0 1.6 4.2"
        />
        <path d="M10.8 10.3C12 8.8 15.3 9 15.3 11c0 1.6-1.5 2-2.5 2 1.4 0 2.9.7 2.9 2.2 0 2.5-3.7 2.9-5.2 1.2" />
      </svg>
    </button>
  );
}

export function Lines({ clip, at, seek }: { clip: Passage; at: number; seek?: (t: number) => void }) {
  const selected = activeLine(clip.lines, at);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const region = box.current;
    const row = region?.querySelector<HTMLElement>('[aria-current=true]');
    if (!region || !row || region.contains(document.activeElement)) return;
    const y = row.offsetTop;
    if (y < region.scrollTop || y + row.offsetHeight > region.scrollTop + region.clientHeight)
      region.scrollTop = Math.max(0, y - (region.clientHeight - row.offsetHeight) / 2);
  }, [selected]);
  if (!clip.lines.length) return null;
  return (
    <div className="rw-lines" ref={box} role="group" aria-label="片段字幕">
      {clip.lines.map(({ cue, start, end }, i) => {
        const content = (
          <>
            <time>{clock(start)}</time>
            <span>
              {cue.origin === 'asr' && <small>自动转写</small>}
              {cue.start < start && <small>续上句</small>}
              {cue.text}
              {cue.end > end && <small>超出片段</small>}
            </span>
          </>
        );
        return seek ? (
          <button type="button" key={i} aria-current={i === selected} onClick={() => seek(start)}>
            {content}
          </button>
        ) : (
          <div key={i} aria-current={i === selected}>
            {content}
          </div>
        );
      })}
    </div>
  );
}

export function Listen({ l, n, clip, active }: { l: Lesson; n: Note; clip: Passage; active: boolean }) {
  const { start, end, mark, lines } = clip;
  const [cut, select] = useState<Cut>();
  const [hidden, hide] = useState(false);
  const bounds = boundsOf(clip);
  const { audio, at, ready, playing, error, repeat, loop, seek, play, retry } = useExcerpt(
    l,
    start,
    end,
    start,
    active,
  );
  const wave = useMemo(() => {
    const { peaks, duration } = l;
    const samples = peaks.slice(
      Math.floor((peaks.length * start) / duration),
      Math.ceil((peaks.length * end) / duration),
    );
    return waveform(samples, 100);
  }, [l.peaks, l.duration, start, end]);
  const pct = (time: number) => clamp((time - start) / (end - start), 0, 1) * 100 + '%';
  const current = lines[activeLine(lines, at)];
  const chosen = cut && { start: cut.from / 10, end: cut.to / 10 };
  const band = repeat ?? chosen;
  const range = chosen ?? (current && current.end - current.start >= 0.4 ? current : clip);
  const single = 'cue' in (repeat ?? range);
  function adjust(next?: Cut) {
    loop();
    select(next);
    if (next) {
      audio.current?.pause();
      seek(next.from / 10);
    }
  }
  function cycle() {
    if (repeat) return loop();
    seek(range.start);
    loop(range);
    if (!playing) play();
  }
  return (
    <div className="rw-listen">
      <audio ref={audio} preload="metadata" hidden />
      <div className="rw-console">
        <div className="rw-time">
          <span>
            <Headphones size={16} />
            {l.sample && l.audio === 'demo' ? '合成示例' : '课堂原声'}
          </span>
          {!error && bounds.to - bounds.from > 4 && (
            <button
              type="button"
              className="rw-trim"
              disabled={!ready}
              aria-expanded={!!cut}
              onClick={() => adjust(cut ? undefined : selectCut(bounds, at))}
            >
              <span>
                <Scissors size={15} />
                {cut ? '退出选段' : '选段'}
              </span>
            </button>
          )}
          <button
            type="button"
            disabled={!ready}
            onClick={() => seek(mark)}
            aria-label={'回到疑问标记 ' + precise(mark)}
          >
            <Flag size={13} fill="currentColor" />
            {clock(mark)}
          </button>
        </div>
        {error ? (
          <div className="rw-error" role="alert">
            {error}
            <button onClick={retry}>重新载入</button>
          </div>
        ) : (
          <>
            <div className={'rw-wave' + (wave ? '' : ' no-peaks')}>
              {wave && (
                <svg
                  viewBox="0 0 400 32"
                  preserveAspectRatio="none"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.15}
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d={wave} opacity=".34" />
                  <path d={wave} style={{ clipPath: 'inset(0 ' + pct(end - at + start) + ' 0 0)' }} />
                </svg>
              )}
              {!wave && <span style={{ width: pct(at) }} />}
              {band && (
                <b
                  className={repeat ? 'looping' : 'preview'}
                  style={{ left: pct(band.start), width: pct(band.end - band.start + start) }}
                />
              )}
              <i style={{ left: pct(mark) }} />
              <em style={{ left: pct(at) }} />
              <input
                type="range"
                min={start}
                max={end}
                step="any"
                aria-label="复盘片段进度"
                aria-valuetext={precise(at)}
                value={at}
                onChange={(e) => seek(e.currentTarget.valueAsNumber)}
                onKeyDown={(e) => {
                  if (e.key === ' ') {
                    e.preventDefault();
                    if (ready && !e.repeat) play();
                    return;
                  }
                  if (['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown'].includes(e.key)) {
                    e.preventDefault();
                    seek(at + (['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 1) * (e.shiftKey ? 3 : 1));
                  }
                }}
              />
            </div>
            <div className="rw-stamps">
              <time>{clock(start)}</time>
              <strong>{ready ? clock(at) : '载入中'}</strong>
              <time>{clock(end)}</time>
            </div>
            <div className="rw-controls">
              <select
                aria-label="复盘播放速度"
                disabled={!ready}
                defaultValue="1"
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
              <div>
                <Nudge back press={() => seek(at - 3)} />
                <IconBtn
                  className="rw-play"
                  icon={playing ? Pause : Play}
                  label={playing ? '暂停复盘' : '播放复盘片段'}
                  onClick={play}
                  disabled={!ready}
                />
                <Nudge press={() => seek(at + 3)} />
              </div>
              <button
                className="rw-repeat"
                aria-pressed={!!repeat}
                onClick={cycle}
                disabled={!ready || end - start < 0.4}
              >
                {single ? <Repeat1 size={19} /> : <Repeat size={19} />}
                {cut ? '循环选段' : single ? '循环本句' : '循环片段'}
              </button>
            </div>
            {cut && (
              <div className="rw-cut" role="group" aria-label="自选循环范围">
                {(['from', 'to'] as const).map((side) => {
                  const label = side === 'from' ? '起点' : '终点';
                  const value = cut[side] / 10;
                  return (
                    <label key={side}>
                      <span>{label}</span>
                      <input
                        type="range"
                        aria-label={'循环' + label}
                        aria-valuetext={precise(value)}
                        min={bounds.from}
                        max={bounds.to}
                        step={1}
                        value={cut[side]}
                        onChange={(e) => adjust(moveEdge(bounds, cut, side, e.currentTarget.valueAsNumber))}
                      />
                      <time>
                        {clock(value)}.{cut[side] % 10}
                      </time>
                    </label>
                  );
                })}
                <div>
                  <span role="status">
                    {repeat ? (playing ? '正在循环' : '已设循环') : '选中'}{' '}
                    {((cut.to - cut.from) / 10).toFixed(1)} 秒
                  </span>
                  <button type="button" onClick={() => adjust(bounds)}>
                    选取整段
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
      {ready && !error && (
        <SaveVoice
          l={l}
          n={n}
          cut={cut ?? (repeat ? boundsOf(repeat) : bounds)}
          selected={!!cut || !!(repeat && single)}
        />
      )}
      {lines.length > 0 && (
        <>
          <div className="rw-transcript-title">
            <Captions size={17} />
            课堂字幕
            <span>{!hidden && '点句子定位'}</span>
            <button type="button" aria-expanded={!hidden} onClick={() => hide(!hidden)}>
              {hidden ? '显示字幕' : '隐藏字幕'}
            </button>
          </div>
          {!hidden && <Lines at={at} clip={clip} seek={seek} />}
        </>
      )}
    </div>
  );
}
