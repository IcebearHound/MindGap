import type { Size } from './geometry.ts';

export function checkSize({ width: w, height: h }: Size) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || Math.min(w, h) < 32)
    throw Error('照片尺寸太小，无法框选。');
  if (Math.max(w, h) > 10000 || w * h > 25000000)
    throw Error('照片分辨率太高，请使用 2500 万像素以内的副本。');
}

// Read dimensions before asking the browser to allocate a full decoded image.
// The browser handles EXIF orientation. Recheck the actual bitmap afterwards.
export function dimensions(header: ArrayBuffer): Size {
  const s = new DataView(header),
    len = s.byteLength;
  const b = (i: number) => s.getUint8(i),
    u = (i: number) => s.getUint16(i);
  const tag = (i: number) => String.fromCharCode(b(i), b(i + 1), b(i + 2), b(i + 3));
  if (len >= 24) {
    if (u(0) === 0xffd8) {
      let p = 2;
      while (p + 8 < len && b(p) === 0xff) {
        while (p < len && b(p) === 0xff) p++;
        if (p + 7 >= len) break;
        const marker = b(p++);
        if (marker === 0xda || marker === 0xd9) break;
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
          return { width: u(p + 5), height: u(p + 3) };
        if (u(p) < 2) break;
        p += u(p);
      }
    }
    if (s.getUint32(0) === 0x89504e47 && tag(12) === 'IHDR')
      return { width: s.getUint32(16), height: s.getUint32(20) };
    if (tag(0) === 'GIF8') return { width: s.getUint16(6, true), height: s.getUint16(8, true) };
    if (u(0) === 0x424d && len >= 26)
      return { width: s.getInt32(18, true), height: Math.abs(s.getInt32(22, true)) };
    if (tag(0) === 'RIFF' && tag(8) === 'WEBP' && len >= 30) {
      const little = (i: number) => b(i) + 256 * b(i + 1) + 65536 * b(i + 2);
      if (tag(12) === 'VP8X') return { width: little(24) + 1, height: little(27) + 1 };
      if (tag(12) === 'VP8 ')
        return { width: s.getUint16(26, true) & 16383, height: s.getUint16(28, true) & 16383 };
      if (tag(12) === 'VP8L') {
        const packed = s.getUint32(21, true);
        return { width: (packed & 16383) + 1, height: ((packed >>> 14) & 16383) + 1 };
      }
    }
    if (tag(4) === 'ftyp') {
      let biggest: Size | undefined;
      for (let p = 8; p + 16 <= len; p++) {
        if (b(p) !== 105 || tag(p) !== 'ispe' || s.getUint32(p - 4) !== 20) continue;
        const width = s.getUint32(p + 8),
          height = s.getUint32(p + 12);
        if (!biggest || width * height > biggest.width * biggest.height) biggest = { width, height };
      }
      if (biggest) return biggest;
    }
  }
  throw Error('无法读取照片尺寸。请保留原图，或改用 JPG、PNG、WebP。');
}
