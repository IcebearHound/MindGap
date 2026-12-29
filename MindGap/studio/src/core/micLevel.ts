// Measurements are peaks relative to full scale. A missing measurement is
// never a quiet one. Keep only the clocks, not a history of sound levels.
export type MicLevel = { ms: number; peak: number };
type Stamp = { ms: number; now: number };
const floor = 0.001; // -60 dBFS; not a voice or intelligibility test.
export const quietSeconds = 12;
export const ignoreMinutes = 5;

// Amplitude relative to digital full scale, never a sound pressure reading.
// A missing measurement has no value, including while paused.
export function peakMeter(peak?: number) {
  if (peak == null || !Number.isFinite(peak) || peak < 0) return;
  if (peak < floor) return { db: -60, bars: 0, text: '接近静音，峰值低于电平条显示范围' };
  const db = Math.round(20 * Math.log10(Math.min(1, peak))) || 0;
  return {
    db,
    bars: Math.min(18, 1 + Math.floor(((db + 60) * 18) / 60)),
    text: db === 0 ? '接近满量程' : '峰值比满量程低 ' + -db + ' 分贝',
  };
}

export function androidLevel(
  s: { id?: string; running: boolean; starting: boolean; paused?: boolean; elapsed?: number; level?: number },
  take?: string,
): MicLevel | undefined {
  if (!take || s.id !== take || !s.running || s.starting || s.paused !== false) return;
  const { elapsed, level } = s;
  if (elapsed == null || !Number.isFinite(elapsed) || elapsed < 0) return;
  if (level == null || !Number.isFinite(level) || level < 0 || level > 32767) return;
  return { ms: elapsed, peak: level / 32767 };
}

export function webLevel(analyser?: AnalyserNode): MicLevel | undefined {
  if (!analyser || analyser.context.state !== 'running') return;
  const ms = analyser.context.currentTime * 1000;
  if (!Number.isFinite(ms) || ms < 0) return;
  // Byte samples quantize even a tiny negative value to one full meter
  // step. Use the same analyser at float precision and discard each frame.
  const frame = new Float32Array(analyser.fftSize).fill(NaN);
  try {
    analyser.getFloatTimeDomainData(frame);
  } catch {
    return;
  }
  let peak = 0;
  for (const sample of frame) peak = Math.max(peak, Math.abs(sample));
  if (Number.isFinite(peak)) return { ms, peak: Math.min(peak, 1) };
}

export function micWatch() {
  let last: Stamp | undefined, since: Stamp | undefined;
  let quiet = false,
    ignoreUntil = 0;
  function reset() {
    last = since = undefined;
    quiet = false;
  }
  // Both the source clock and foreground polling must keep advancing. A
  // throttled tab or a stale native snapshot cannot fill in missed ticks.
  function continuous(delta: number) {
    return delta > 0 && delta < 800;
  }
  function observe(reading?: MicLevel, now = performance.now()) {
    if (!reading) {
      reset();
      return false;
    }
    const { ms, peak } = reading;
    if (last && (!continuous(ms - last.ms) || !continuous(now - last.now))) reset();
    last = { ms, now };
    const low = peak < floor;
    if (quiet === low) since = undefined;
    else {
      since ??= last;
      // A single bump on the desk shouldn't dismiss the check mid-read.
      const needed = low ? quietSeconds * 1000 : 400;
      if (now - since.now >= needed && ms - since.ms >= needed) {
        quiet = low;
        since = undefined;
      }
    }
    return quiet && now >= ignoreUntil;
  }
  return {
    observe,
    ignore(now = performance.now()) {
      ignoreUntil = now + ignoreMinutes * 60000;
    },
  };
}
