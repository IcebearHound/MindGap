import { dimensions } from '../photo/limits.ts';

const invalid = () => Error('照片格式异常');
const pngData = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'sBIT',
  'bKGD',
  'pHYs',
  'cICP',
]);

// Read only Orientation in TIFF IFD0, never the GPS, camera or thumbnail directories.
// JPEG wraps the TIFF in Exif\0\0; PNG and WebP can contain a bare TIFF instead.
function orientation(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tiff = view.getUint32(0) === 0x45786966 && view.getUint16(4) === 0 ? 6 : 0;
  const little = view.getUint16(tiff) === 0x4949;
  const u16 = (p: number) => view.getUint16(p, little);
  const u32 = (p: number) => view.getUint32(p, little);
  if ((!little && u16(tiff) !== 0x4d4d) || u16(tiff + 2) !== 42) throw invalid();
  const dir = tiff + u32(tiff + 4);
  const count = u16(dir);
  if (dir < tiff + 8 || dir + 2 + count * 12 > data.length) throw invalid();
  for (let p = dir + 2, i = 0; i < count; i++, p += 12) {
    if (u16(p) !== 0x112) continue;
    if (u16(p + 2) !== 3 || u32(p + 4) !== 1 || u16(p + 8) > 8) throw invalid();
    return u16(p + 8) || 1;
  }
  return 1;
}

// Compact a private copy of the selected file, retaining only image data and
// display parameters. Never include trailers (e.g. a phone's motion video).
export function stripMetadata(file: File, buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const tag = (p: number) => String.fromCharCode(...bytes.subarray(p, p + 4));
  const type =
    view.getUint16(0) === 0xffd8
      ? 'image/jpeg'
      : view.getUint32(0) === 0x89504e47
        ? 'image/png'
        : tag(0) === 'RIFF' && tag(8) === 'WEBP'
          ? 'image/webp'
          : '';
  if (!type || bytes.length !== file.size) throw invalid();
  const { width, height } = dimensions(buffer);
  let used = 0,
    turn = 1,
    blocks = 0;
  let headerChanged = false;
  function keep(start: number, end: number) {
    if (start !== used) bytes.copyWithin(used, start, end);
    used += end - start;
  }
  function bounds(end: number, limit: number) {
    if (end > limit || ++blocks > 65536) throw invalid();
  }
  function exif(start: number, end: number) {
    const value = orientation(bytes.subarray(start, end));
    if (turn !== 1 && value !== turn) throw invalid();
    turn = value;
  }

  function jpeg() {
    keep(0, 2);
    let p = 2,
      frame = false,
      scan = false;
    while (p < bytes.length) {
      const start = p;
      if (bytes[p] !== 0xff) throw invalid();
      while (bytes[p] === 0xff) p++;
      const marker = bytes[p++];
      if (marker === 0xd9 && scan) {
        keep(start, p);
        return;
      }
      const n = view.getUint16(p);
      if (n < 2) throw invalid();
      const body = p + 2;
      p += n;
      bounds(p, bytes.length);
      if (marker === 0xe1 && n >= 8 && tag(body) === 'Exif') exif(body, p);
      // Allow the short JFIF / Adobe colour headers, but not embedded thumbnails.
      const jfif = marker === 0xe0 && n === 16 && tag(body) === 'JFIF' && view.getUint16(body + 12) === 0;
      const adobe = marker === 0xee && n === 14 && tag(body) === 'Adob' && bytes[body + 4] === 101;
      if (marker === 0xfe || (marker >= 0xe0 && marker <= 0xef && !jfif && !adobe)) continue;
      if (marker >= 0xc0 && marker <= 0xc2) {
        if (frame || n < 11) throw invalid();
        frame = true;
      } else if (marker === 0xda) {
        if (!frame || n < 8) throw invalid();
        scan = true;
        // Progressive JPEG may have more metadata between scans. Distinguish
        // real markers from escaped FF bytes and restart markers in each scan.
        while (p < bytes.length) {
          if (bytes[p] !== 0xff) p++;
          else if (bytes[p + 1] === 0 || (bytes[p + 1] >= 0xd0 && bytes[p + 1] <= 0xd7)) p += 2;
          else break;
        }
      } else if (!jfif && !adobe && ![0xc4, 0xdb, 0xdd].includes(marker)) throw invalid();
      keep(start, p);
    }
    throw invalid();
  }

  function png() {
    if (view.getUint32(4) !== 0x0d0a1a0a) throw invalid();
    keep(0, 8);
    let image = false;
    for (let p = 8; p < bytes.length;) {
      const n = view.getUint32(p),
        name = tag(p + 4),
        end = p + 12 + n;
      bounds(end, bytes.length);
      if (name === 'IHDR' && (p !== 8 || n !== 13)) throw invalid();
      if (name === 'IDAT' && n) image = true;
      if (name === 'eXIf') exif(p + 8, end - 4);
      if (name === 'acTL' || (!pngData.has(name) && !(bytes[p + 4] & 32))) throw invalid();
      if (pngData.has(name)) keep(p, end);
      if (name === 'IEND') {
        if (!image || n) throw invalid();
        return;
      }
      p = end;
    }
    throw invalid();
  }

  function webp() {
    const size = view.getUint32(4, true) + 8;
    if (size > bytes.length) throw invalid();
    keep(0, 12);
    let image = false;
    for (let p = 12; p < size;) {
      const name = tag(p),
        n = view.getUint32(p + 4, true),
        body = p + 8;
      const end = body + n + (n & 1);
      bounds(end, size);
      if (name === 'EXIF') exif(body, body + n);
      if (name === 'VP8X') {
        if (p !== 12 || n !== 10 || bytes[body] & 2) throw invalid();
        // The EXIF, XMP and ICC chunks are gone. Only the alpha flag remains.
        headerChanged = (bytes[body] & ~0x10) !== 0;
        bytes[body] &= 0x10;
      }
      if (name === 'VP8 ' || name === 'VP8L') {
        if (image) throw invalid();
        image = true;
        // Do not trust a smaller canvas size declared in VP8X.
        if (name === 'VP8 ') {
          if (
            n < 10 ||
            (view.getUint16(body + 6, true) & 16383) !== width ||
            (view.getUint16(body + 8, true) & 16383) !== height
          )
            throw invalid();
        } else {
          const packed = view.getUint32(body + 1, true);
          if (n < 5 || (packed & 16383) + 1 !== width || ((packed >>> 14) & 16383) + 1 !== height)
            throw invalid();
        }
      }
      if (['VP8X', 'ALPH', 'VP8 ', 'VP8L'].includes(name)) keep(p, end);
      p = end;
    }
    if (!image) throw invalid();
    view.setUint32(4, used - 8, true);
  }

  if (type === 'image/jpeg') jpeg();
  else if (type === 'image/png') png();
  else webp();
  const clean =
    used === file.size && !headerChanged && file.type === type
      ? file
      : new File([bytes.subarray(0, used)], file.name, { type });
  return { clean, turn, width, height };
}
