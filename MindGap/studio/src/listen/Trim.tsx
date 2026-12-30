import { Play, RotateCcw, Square } from 'lucide-react';
import { clipTime } from '../core/voice.ts';
import type { Passage } from './segments.ts';

interface Props {
  value: Passage;
  start: number;
  end: number;
  changed: boolean;
  playing?: 'head' | 'tail';
  change: (value: Passage) => void;
  play: (side: 'head' | 'tail') => void;
  reset: () => void;
}

export function Trim({ value, start, end, changed, playing, change, play, reset }: Props) {
  const span = value.to - value.from;
  function edge(starting: boolean) {
    const side = starting ? 'head' : 'tail';
    const key = starting ? 'from' : 'to';
    const v = value[key];
    const min = starting ? Math.max(start, value.to - 260) : value.from + 4;
    const max = starting ? value.to - 4 : Math.min(end, value.from + 260);
    const label = starting ? '开始' : '结束';
    const section = starting ? '开头' : '结尾';
    const adjust = (x: number) => {
      if (Number.isInteger(x) && x >= min && x <= max) change({ ...value, [key]: x });
    };
    return (
      <div className="ls-boundary">
        <div className="ls-fine">
          <span>
            <time aria-live="polite" aria-atomic="true">
              {label} {clipTime(v)}
            </time>
          </span>
          <button type="button" onClick={() => play(side)}>
            {playing === side ? <Square size={15} /> : <Play size={15} />}
            {(playing === side ? '停止试听' : '听') + section}
          </button>
        </div>
        <div className="ls-nudge">
          <button
            type="button"
            disabled={v <= min}
            aria-label={label + '提前 0.1 秒'}
            onClick={() => adjust(v - 1)}
          >
            −0.1
          </button>
          <input
            type="range"
            aria-label={'选段' + label}
            aria-valuetext={clipTime(v)}
            min={min}
            max={max}
            value={v}
            onChange={(e) => adjust(e.currentTarget.valueAsNumber)}
          />
          <button
            type="button"
            disabled={v >= max}
            aria-label={label + '推后 0.1 秒'}
            onClick={() => adjust(v + 1)}
          >
            +0.1
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="ls-trim">
      {edge(true)}
      {edge(false)}
      <div className="ls-fine ls-restore">
        <p>试听{span <= 12 ? '完整选段' : '首尾各 1.2 秒'}，最长可选 26 秒。</p>
        <button type="button" onClick={reset} disabled={!changed}>
          <RotateCcw size={15} />
          还原选段
        </button>
      </div>
    </div>
  );
}
