// 40 points, 8 base-32 digits each. Each holds an offset *within the clip*
// and just the direction of the stronger changes in 18 frequency bands.
// No absolute time, title, identifiers, text, file name, URL or audio.
export const prefix = 'MG-EAR1.';
export const width = 40;
export const bins = [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14, 16, 17, 18, 20, 21, 22];
export interface Point {
  frame: number;
  mask: number;
  signs: number;
}
export interface Bookmark {
  ticks: number;
  points: Point[];
  rhythm: string;
}

function digits(n: number, width: number) {
  return n.toString(32).toUpperCase().padStart(width, '0');
}

// CRC-16 detects accidental edits to copied text. It does not certify origin.
function check(text: string) {
  let n = 0xffff;
  for (let i = 0; i < text.length; i++) {
    n ^= text.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) n = ((n << 1) ^ (n & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return digits(n, 4);
}
const base = 3 ** bins.length;
// Relative loudness in eighty equal cells. No amplitude values are stored.
// This catches a pause substituted for a word even where there is no anchor.
export function rhythm(data: Int8Array) {
  const values = Array.from({ length: 80 }, (_, i) => {
    const a = Math.floor((data.length * i) / 80);
    const b = Math.floor((data.length * (i + 1)) / 80);
    if (b <= a) return -120;
    let max = -120;
    for (let j = a; j < b; j++) max = Math.max(max, data[j]);
    return max;
  });
  const sorted = values.slice().sort((a, b) => a - b);
  const cut = sorted[37];
  let result = '';
  for (let i = 0; i < 80; i += 5) {
    let value = 0;
    for (let j = 0; j < 5; j++) value = value * 2 + Number(values[i + j] > cut);
    result += digits(value, 1);
  }
  return result;
}
export function follows(expected: string, data: Int8Array) {
  const observed = rhythm(data);
  const errors = Array.from(expected, (c, i) => {
    let x = parseInt(c, 32) ^ parseInt(observed[i], 32);
    let n = 0;
    while (x) {
      n += x & 1;
      x >>>= 1;
    }
    return n;
  });
  const absolute = errors.reduce((a, b) => a + b, 0);
  if (absolute > 23) return false;
  for (let i = 0; i < 14; i++) {
    if (errors[i] + errors[i + 1] + errors[i + 2] >= 10) return false;
  }
  return true;
}

export function pack({ ticks, points, rhythm }: Bookmark) {
  let result = prefix + digits(ticks, 2);
  for (const { frame, mask, signs } of points) {
    let ternary = 0;
    for (const band of bins) {
      ternary = ternary * 3 + (!(mask & (1 << band)) ? 0 : signs & (1 << band) ? 2 : 1);
    }
    result += digits(frame * base + ternary, 8);
  }
  result += rhythm;
  return result + check(result);
}

export function readBookmark(text: string): Bookmark {
  const invalid = '书签不完整或已损坏，请重新扫码或粘贴完整内容。';
  if (!text.startsWith(prefix)) throw Error('请使用知隙的声音书签。');
  const content = text.slice(0, -4);
  if (
    text.length !== prefix.length + 2 + 8 * width + 16 + 4 ||
    !/^[0-9A-V]+$/.test(text.slice(prefix.length)) ||
    check(content) !== text.slice(-4)
  )
    throw Error(invalid);
  const ticks = parseInt(content.slice(prefix.length, prefix.length + 2), 32);
  if (ticks < 30 || ticks > 260) throw Error(invalid);
  const points: Point[] = [];
  const unique = new Set<number>();
  let previous = 3;
  for (let i = prefix.length + 2; i < content.length - 16; i += 8) {
    let v = parseInt(content.slice(i, i + 8), 32);
    const frame = Math.floor(v / base);
    if (frame <= previous || frame >= ticks * 5 - 1) throw Error(invalid);
    previous = frame;
    v %= base;
    unique.add(v);
    let mask = 0,
      signs = 0,
      count = 0;
    for (let b = bins.length - 1; b >= 0; b--) {
      const x = v % 3;
      if (x) {
        count++;
        mask |= 1 << bins[b];
        if (x === 2) signs |= 1 << bins[b];
      }
      v = Math.floor(v / 3);
    }
    if (count < 4) throw Error(invalid);
    points.push({ frame, mask, signs });
  }
  if (unique.size < 22) throw Error(invalid);
  return { ticks, points, rhythm: content.slice(-16) };
}
