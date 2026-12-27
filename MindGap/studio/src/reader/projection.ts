import type { PresentationData, SlideData } from '@aiden0z/pptx-renderer';
import { inlineSlide } from '../ink/paper.ts';
import { stripMetadata } from '../link/photoMetadata.ts';
import { check, messageFor, MiB, type Page } from './common.ts';
import { pptxPage } from './powerpoint.ts';

const presentation = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const relationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const unsupported = '无法确认本页的可见画面，请将课件另存为 PDF 后再试。';
const hidden = '此页或其中的对象已隐藏，已跳过。';

function child(parent: Element, name: string) {
  const matches = parent.querySelectorAll(':scope > ' + name);
  check(matches.length === 1, unsupported);
  return matches[0];
}

function zeroes(node: Element) {
  return Array.from(node.attributes).every(
    (a) => a.value === '0' || (a.value === 'false' && ['flipH', 'flipV'].includes(a.localName)),
  );
}

// Drawing the reader's composite preserves stacking and transparency. Do not
// inline source pixels from cropped, masked or partly off-page pictures.
function picture(pic: Element, model: PresentationData, rels: SlideData['rels']) {
  const shape = child(pic, 'spPr');
  check(child(shape, 'prstGeom').getAttribute('prst') === 'rect', unsupported);
  check(
    !pic.querySelector('ph, custGeom, effectLst > *, effectDag, tile, videoFile, audioFile, media'),
    unsupported,
  );
  const transform = child(shape, 'xfrm');
  check(zeroes(transform), unsupported);
  const off = child(transform, 'off'),
    size = child(transform, 'ext');
  for (const axis of ['x', 'y']) {
    const start = off.getAttribute(axis) ?? '',
      length = size.getAttribute('c' + axis) ?? '';
    const max = (axis === 'x' ? model.width : model.height) * 9525; // EMU
    check(
      /^\d+$/.test(start) && /^\d+$/.test(length) && +length && +start + +length <= Math.round(max),
      unsupported,
    );
  }
  const fill = child(pic, 'blipFill');
  child(fill, 'stretch');
  for (const el of fill.querySelectorAll('*')) {
    check(
      ['blip', 'srcRect', 'stretch', 'fillRect', 'extLst', 'ext', 'useLocalDpi'].includes(el.localName),
      unsupported,
    );
    if (el.localName === 'srcRect' || el.localName === 'fillRect') check(zeroes(el), unsupported);
  }
  const blip = child(fill, 'blip');
  const id = blip.getAttributeNS(relationship, 'embed');
  const rel = id && rels.get(id);
  check(
    rel &&
      rel.type === relationship + '/image' &&
      !blip.hasAttributeNS(relationship, 'link') &&
      !blip.hasAttribute('embed'),
    unsupported,
  );
  check(/^(?:\.\.\/|\/ppt\/)media\/[^/\\:?#%]+\.(?:png|jpe?g)$/i.test(rel.target), unsupported);
  return rel.target;
}

function inspect(model: PresentationData, slide: SlideData, xml: string, targets: string[]) {
  function scene(root: Element | undefined, rels: SlideData['rels']) {
    check(root?.namespaceURI === presentation && !root.querySelector('parsererror'), unsupported);
    check(['1', 'true'].includes(root.getAttribute('show') ?? '1'), hidden);
    for (const el of root.querySelectorAll('[hidden]'))
      check(['0', 'false'].includes(el.getAttribute('hidden')!), hidden);
    check(!root.querySelector('AlternateContent, scene3d, sp3d'), unsupported);
    // PowerPoint can emit an empty timing tree even on a static page.
    // No targets, builds or animation actions may be present.
    for (const el of root.querySelectorAll('timing *'))
      check(
        el.namespaceURI === presentation && ['tnLst', 'par', 'cTn', 'childTnLst'].includes(el.localName),
        unsupported,
      );
    const tree = child(child(root, 'cSld'), 'spTree');
    check(tree.childElementCount <= 512, unsupported);
    for (const el of tree.querySelectorAll('grpSpPr *')) check(zeroes(el), unsupported);
    let count = 0;
    for (const el of tree.children) {
      check(
        el.namespaceURI === presentation &&
          ['nvGrpSpPr', 'grpSpPr', 'sp', 'cxnSp', 'pic', 'extLst'].includes(el.localName),
        unsupported,
      );
      if (el.localName === 'pic') {
        targets.push(picture(el, model, rels));
        count++;
      }
    }
    // Backgrounds, texture fills and image bullets don't follow p:pic rules.
    check(root.querySelectorAll('blip').length === count && targets.length <= 32, unsupported);
  }
  check(xml.length <= 2 * MiB && !model.embeddedFonts?.length, unsupported);
  const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
  check(root.localName === 'sld', unsupported);
  scene(root, slide.rels);
  const layout = model.layouts.get(slide.layoutIndex);
  const master = model.masters.get(model.layoutToMaster.get(slide.layoutIndex) ?? '');
  check(layout && master, unsupported);
  for (const part of [layout, master]) scene(part.spTree.element?.ownerDocument.documentElement, part.rels);

  // Cap both encoded and decoded image costs before the browser sees a
  // single frame. The resolver runs prepare only once per distinct entry.
  let pixels = 0;
  return {
    targets,
    maxBytes: 8 * MiB,
    async prepare(data: Uint8Array<ArrayBuffer>) {
      const { width, height, turn, clean } = stripMetadata(new File([data], 'slide'), data.buffer);
      pixels += width * height;
      check(turn === 1 && ['image/jpeg', 'image/png'].includes(clean.type), unsupported);
      check(width && height && Math.max(width, height) <= 8192 && pixels <= 8_388_608, unsupported);
      return new Uint8Array(await clean.arrayBuffer());
    },
  };
}

/** Read a single static slide. The caller releases the returned canvas. */
export async function pptxProjection(
  file: File,
  index: number,
  signal: AbortSignal,
): Promise<HTMLCanvasElement> {
  signal.throwIfAborted();
  // Release each reader lease even if a long scan shares one outer signal.
  const stop = new AbortController();
  const cancel = () => stop.abort(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  let page: Page | undefined;
  const canvas = document.createElement('canvas');
  try {
    const targets: string[] = [];
    page = await pptxPage(
      file,
      index,
      stop.signal,
      () => {},
      (model, slide, xml) => inspect(model, slide, xml, targets),
    );
    check(
      page.element.childElementCount && page.element.querySelectorAll('img').length === targets.length,
      unsupported,
    );
    const k = 640 / Math.max(page.width, page.height);
    canvas.width = Math.round(page.width * k);
    canvas.height = Math.round(page.height * k);
    check(Math.min(canvas.width, canvas.height) >= 64, unsupported);
    const image = await inlineSlide(page, signal, canvas);
    signal.throwIfAborted();
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    check(ctx, unsupported);
    ctx.drawImage(image, 0, 0);
    // Some engines taint or silently omit SVG foreignObject. The reader's
    // page always has a solid background, even on an otherwise blank slide.
    check(ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3] === 255, unsupported);
    return canvas;
  } catch (error) {
    canvas.width = 0;
    signal.throwIfAborted();
    throw messageFor(error, unsupported);
  } finally {
    // The reader revokes its blob URLs. Removing src on already decoded,
    // detached images can keep the whole slide alive in Chromium.
    page?.dispose?.();
    stop.abort();
    signal.removeEventListener('abort', cancel);
  }
}
