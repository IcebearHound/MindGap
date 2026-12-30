import { useId, useMemo } from 'react';
import { clamp } from '../core/time.ts';
import { waveform } from '../ui/waveform.ts';

export function Trace({
  bars,
  position = 0,
  region,
}: {
  bars: number[];
  position?: number;
  region?: { from: number; to: number; focus?: { from: number; to: number } };
}) {
  const id = useId().replace(/[^a-z0-9_-]/gi, '');
  const path = useMemo(() => waveform(bars, 88), [bars]);
  const at = clamp(position, 0, 1) * 352;
  return (
    <svg className="ls-trace" viewBox="0 0 352 40" preserveAspectRatio="none" fill="none" aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <rect width={at} height="40" />
        </clipPath>
      </defs>
      {region && (
        <g fill="currentColor">
          <rect
            x={region.from * 352}
            width={(region.to - region.from) * 352}
            height="40"
            rx="4"
            opacity=".15"
          />
          <rect x={region.from * 352} width="1.5" height="40" />
          <rect x={region.to * 352 - 1.5} width="1.5" height="40" />
        </g>
      )}
      {region?.focus && (
        <rect
          className="ls-change"
          x={region.focus.from * 352}
          y="1"
          width={Math.max(1.5, (region.focus.to - region.focus.from) * 352)}
          height="38"
          rx="1"
          fill="currentColor"
          fillOpacity=".22"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      )}
      <g stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
        <path d={path} transform="translate(0,4)" opacity=".68" />
        <path d={path} transform="translate(0,4)" clipPath={'url(#' + id + ')'} />
        {at > 0 && at < 352 && <path d={'M' + at + ' 1V39'} strokeWidth="1.6" />}
      </g>
    </svg>
  );
}
