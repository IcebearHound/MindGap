import { stripMetadata } from '../link/photoMetadata.ts';
import { checkSize } from '../photo/limits.ts';
import { check, MiB, ReaderError } from '../reader/common.ts';
import { openPptx, safePart } from '../reader/pptx.ts';

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const emuPerPixel = 9525; // 914400 EMU per inch, at 96 CSS px/in.
const complex = '版式较复杂，无法确认图片的可见范围。请用原稿导出 PDF 后识别。';
const hidden = '幻灯片或图片已隐藏，已跳过。';
const unsupported = '只支持课件内嵌的静态 PNG 或 JPG 图片。';
const cropError = '裁剪范围不明确，请用原稿导出 PDF 后识别。';

function parse(raw: string, path: string) {
  // Same declaration checks and external relationship filtering as the reader.
  const doc = new DOMParser().parseFromString(safePart(raw, path), 'application/xml');
  check(!doc.getElementsByTagNameNS('*', 'parsererror').length, '幻灯片 XML 损坏。');
  return doc.documentElement;
}

function child(node: Element, ns: string, name: string) {
  const match = Array.from(node.children).filter((el) => el.namespaceURI === ns && el.localName === name);
  check(match.length === 1, complex);
  return match[0];
}

// Allow only understood direct children, at most one of each. In particular,
// never descend into groups, AlternateContent fallbacks or shape masks.
function only(node: Element, ns: string, ...names: string[]) {
  const allowed = new Set(names);
  for (const el of node.children) check(el.namespaceURI === ns && allowed.delete(el.localName), complex);
}

function number(node: Element, name: string, fallback = '') {
  const raw = node.getAttribute(name) ?? fallback;
  check(/^\d+$/.test(raw) && Number.isSafeInteger(+raw), complex);
  return +raw;
}
const off = (node: Element, name: string) => ['0', 'false'].includes(node.getAttribute(name) ?? '0');
const edges = (node: Element) => ['l', 't', 'r', 'b'].map((key) => number(node, key, '0'));

function singlePicture(slide: Element) {
  check(slide.namespaceURI === P && slide.localName === 'sld', complex);
  check(['1', 'true'].includes(slide.getAttribute('show') ?? '1'), hidden);
  only(slide, P, 'cSld', 'clrMapOvr', 'transition', 'extLst');
  const common = child(slide, P, 'cSld');
  only(common, P, 'bg', 'spTree', 'extLst');
  const tree = child(common, P, 'spTree');
  const objects = Array.from(tree.children).filter(
    (el) => !['nvGrpSpPr', 'grpSpPr', 'extLst'].includes(el.localName),
  );
  check(
    objects.length === 1 && objects[0].localName === 'pic',
    '仅识别单张图片页。多图、叠放或空白页请先导出 PDF。',
  );
  only(tree, P, 'nvGrpSpPr', 'grpSpPr', 'pic', 'extLst');
  const group = tree.getElementsByTagNameNS(P, 'grpSpPr')[0];
  if (group) {
    only(group, A, 'xfrm');
    const transform = group.firstElementChild;
    if (transform) {
      only(transform, A, 'off', 'ext', 'chOff', 'chExt');
      for (const part of [transform, ...transform.children]) {
        check(
          Array.from(part.attributes).every((a) => a.value === '0' || a.value === 'false'),
          complex,
        );
      }
    }
  }
  for (const node of tree.getElementsByTagNameNS(P, 'cNvPr')) check(off(node, 'hidden'), hidden);

  const pic = objects[0];
  only(pic, P, 'nvPicPr', 'blipFill', 'spPr');
  const nv = child(pic, P, 'nvPicPr');
  child(nv, P, 'cNvPr');
  check(!child(nv, P, 'nvPr').childElementCount, complex); // media posters and placeholders
  return pic;
}

function picture(pic: Element, size: Element) {
  const shape = child(pic, P, 'spPr');
  only(shape, A, 'xfrm', 'prstGeom', 'noFill', 'ln');
  const line = shape.getElementsByTagNameNS(A, 'ln')[0];
  if (line) {
    only(line, A, 'noFill');
    check(line.firstElementChild, complex);
  }
  check(child(shape, A, 'prstGeom').getAttribute('prst') === 'rect', complex);
  const transform = child(shape, A, 'xfrm');
  check(!number(transform, 'rot', '0') && off(transform, 'flipH') && off(transform, 'flipV'), complex);
  const origin = child(transform, A, 'off');
  const extent = child(transform, A, 'ext');
  const w = number(extent, 'cx'),
    h = number(extent, 'cy');
  check(
    w && h && number(origin, 'x') + w <= number(size, 'cx') && number(origin, 'y') + h <= number(size, 'cy'),
    cropError,
  );

  const fill = child(pic, P, 'blipFill');
  only(fill, A, 'blip', 'srcRect', 'stretch');
  const blip = child(fill, A, 'blip');
  const id = blip.getAttributeNS(R, 'embed');
  check(id && !blip.hasAttributeNS(R, 'link'), unsupported);
  only(blip, A, 'extLst');
  // PowerPoint adds useLocalDpi to ordinary screenshots. Reject SVG
  // alternates, artistic effects and all other image overrides.
  for (const el of blip.getElementsByTagNameNS('*', '*')) {
    check(
      (el.namespaceURI === A && ['extLst', 'ext'].includes(el.localName)) ||
        (el.namespaceURI === 'http://schemas.microsoft.com/office/drawing/2010/main' &&
          el.localName === 'useLocalDpi'),
      complex,
    );
  }
  const stretch = child(fill, A, 'stretch');
  only(stretch, A, 'fillRect');
  check(!stretch.firstElementChild || !edges(stretch.firstElementChild).some(Boolean), cropError);
  const rect = fill.getElementsByTagNameNS(A, 'srcRect')[0];
  const [l, t, r, b] = rect ? edges(rect) : [0, 0, 0, 0];
  check(l + r < 100000 && t + b < 100000, cropError);
  return { id, w, h, l, t, r, b };
}

async function visibleImage(
  bytes: Uint8Array<ArrayBuffer>,
  box: ReturnType<typeof picture>,
  signal: AbortSignal,
) {
  const file = new File([bytes], 'picture');
  let info;
  try {
    // Validate a single frame and bound decoded memory before allocation.
    // stripMetadata edits the temporary byte buffer, never the course file.
    info = stripMetadata(file, bytes.buffer);
    checkSize(info);
  } catch {
    throw new ReaderError('无法读取图片，请使用 2500 万像素以内的静态 PNG 或 JPG。');
  }
  const { width, height, turn, clean } = info;
  check(clean.type === 'image/jpeg' || clean.type === 'image/png', unsupported);
  check(turn === 1, complex);
  // Round each inset inward. Crop *before* resampling so even a filter tap
  // at the edge cannot pull pixels from the discarded part of the image.
  const x = Math.ceil((width * box.l) / 100000),
    y = Math.ceil((height * box.t) / 100000);
  const w = width - x - Math.ceil((width * box.r) / 100000);
  const h = height - y - Math.ceil((height * box.b) / 100000);
  check(w > 0 && h > 0, cropError);
  const scale = Math.min(w / box.w, h / box.h, 2 / emuPerPixel, Math.sqrt(4000000 / (box.w * box.h)));
  const outW = Math.floor(box.w * scale),
    outH = Math.floor(box.h * scale);
  check(Math.min(outW, outH) >= 32, '图片在原页上太小，已跳过。');
  const bitmap = await createImageBitmap(file, x, y, w, h).catch(() => {
    throw new ReaderError('图片解码失败，请检查课件原件。');
  });
  const canvas = new OffscreenCanvas(outW, outH);
  try {
    signal.throwIfAborted();
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    check(ctx, '无法绘制图片，请升级系统 WebView。');
    ctx.drawImage(bitmap, 0, 0, outW, outH);
    // Never flatten a transparent foreground onto a guessed background.
    const rgba = ctx.getImageData(0, 0, outW, outH).data;
    for (let i = 3; i < rgba.length; i += 4)
      if (rgba[i] !== 255) throw new ReaderError('图片含透明区域，请先导出 PDF。');
    const image = await canvas.convertToBlob();
    signal.throwIfAborted();
    const ratio = Math.min(1, 960 / Math.max(outW, outH));
    const thumb = new OffscreenCanvas(Math.round(outW * ratio), Math.round(outH * ratio));
    const preview = thumb.getContext('2d');
    check(preview);
    preview.drawImage(canvas, 0, 0, thumb.width, thumb.height);
    return { image, preview: await thumb.convertToBlob({ type: 'image/jpeg', quality: 0.9 }) };
  } finally {
    bitmap.close();
    canvas.width = 0;
  }
}

export async function openSlideImages(file: File, signal: AbortSignal) {
  const { zip, paths } = await openPptx(file, signal);
  const main = 'ppt/presentation.xml';
  const size = child(parse(await zip.text(main), main), P, 'sldSz');
  check(
    ['cx', 'cy'].every((key) => number(size, key) <= 16384 * emuPerPixel),
    '幻灯片尺寸无效。',
  );
  return async (page: number) => {
    const path = paths[page];
    check(path, '演示文稿中没有这一页。');
    const box = picture(singlePicture(parse(await zip.text(path), path)), size);
    const rels = path.replace(/\/([^/]+)$/, '/_rels/$1.rels');
    check(zip.files.has(rels), unsupported);
    const matches = Array.from(parse(await zip.text(rels), rels).children).filter(
      (r) => r.namespaceURI === RELS && r.localName === 'Relationship' && r.getAttribute('Id') === box.id,
    );
    check(matches.length === 1 && matches[0].getAttribute('Type') === R + '/image', unsupported);
    const target = matches[0].getAttribute('Target') ?? '';
    check(/^(?:\.\.\/|\/ppt\/)media\/[^/\\:?#]+\.(?:png|jpe?g)$/i.test(target), unsupported);
    const media = target.replace(/^(?:\.\.\/|\/ppt\/)/, 'ppt/');
    check(zip.files.has(media), '课件缺少内嵌图片。');
    return visibleImage(await zip.bytes(media, 32 * MiB), box, signal);
  };
}
