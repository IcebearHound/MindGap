import {
  buildPresentation,
  renderSlide,
  type PptxFiles,
  type MediaResolver,
  type PresentationData,
  type SlideData,
  type SlideRendererOptions,
} from '@aiden0z/pptx-renderer';
import { check, clean, MiB, ReaderError, sharedSource, type Page } from './common';
import { openPptx, safePart, slideParagraphs } from './pptx';
import { slideBody } from './evidence';
import type { Archive } from './archive';

function parts() {
  const xml = () => new Map<string, string>();
  return {
    contentTypes: '',
    presentation: '',
    presentationRels: '',
    tableStyles: '',
    slides: xml(),
    slideRels: xml(),
    slideLayouts: xml(),
    slideLayoutRels: xml(),
    slideMasters: xml(),
    slideMasterRels: xml(),
    themes: xml(),
    themeOverrides: xml(),
    charts: xml(),
    chartRels: xml(),
    chartStyles: xml(),
    chartColors: xml(),
    diagramDrawings: xml(),
    media: new Map<string, Uint8Array>(),
    fonts: new Map<string, Uint8Array>(),
  } satisfies PptxFiles;
}

async function load(file: File, signal: AbortSignal) {
  const { zip, paths } = await openPptx(file, signal);
  const files = parts();
  const groups: Record<string, Map<string, string>> = {
    slides: files.slides,
    'slides/_rels': files.slideRels,
    slideLayouts: files.slideLayouts,
    'slideLayouts/_rels': files.slideLayoutRels,
    slideMasters: files.slideMasters,
    'slideMasters/_rels': files.slideMasterRels,
    theme: files.themes,
    charts: files.charts,
    'charts/_rels': files.chartRels,
    diagrams: files.diagramDrawings,
  };
  // The package's OOXML model accepts a map of parts. Supply only static
  // presentation data; keep media in the original Blob until a page needs it.
  for (const part of zip.files.keys()) {
    signal.throwIfAborted();
    if (/^ppt\/fonts\/[^/]+\.fntdata$/i.test(part)) {
      files.fonts.set(part, await zip.bytes(part, 12 * MiB));
      continue;
    }
    const direct =
      part === '[Content_Types].xml'
        ? 'contentTypes'
        : part === 'ppt/presentation.xml'
          ? 'presentation'
          : part === 'ppt/_rels/presentation.xml.rels'
            ? 'presentationRels'
            : part === 'ppt/tableStyles.xml'
              ? 'tableStyles'
              : null;
    if (direct) {
      files[direct] = safePart(await zip.text(part), part);
      continue;
    }
    const match = /^ppt\/([^/]+(?:\/_rels)?)\/([^/]+\.xml(?:\.rels)?)$/.exec(part);
    if (!match || !Object.hasOwn(groups, match[1])) continue;
    const [, dir, name] = match;
    let group = groups[dir];
    if (dir === 'theme' && name.startsWith('themeOverride')) group = files.themeOverrides;
    if (dir === 'charts' && name.startsWith('style')) group = files.chartStyles;
    if (dir === 'charts' && name.startsWith('colors')) group = files.chartColors;
    const value = safePart(await zip.text(part), part);
    group.set(part, value);
    if (part.includes('%')) group.set(decodeURIComponent(part), value);
  }
  signal.throwIfAborted();
  const model = buildPresentation(files, { lazySlides: true });
  check(
    model.width > 0 && model.height > 0 && model.width <= 16384 && model.height <= 16384,
    '幻灯片尺寸无效。',
  );
  check(
    model.slides.length === paths.length && model.slides.every((s, i) => s.slidePath === paths[i]),
    '演示文稿的放映顺序与页面目录不一致，请重新导出。',
  );
  return { model, zip, slides: files.slides };
}
const lease = sharedSource<Awaited<ReturnType<typeof load>>>();

// A visual search may restrict the reader's input further. Run these checks
// before handing any media to the renderer, including master/layout media.
type MediaLimits = {
  targets: string[];
  maxBytes: number;
  prepare: (data: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>;
};
function pageMedia(
  zip: Archive,
  signal: AbortSignal,
  failed: (e: unknown) => void,
  limits?: MediaLimits,
): MediaResolver {
  const pending = new Map<string, Promise<Uint8Array>>();
  let total = 0;
  return {
    async resolve(target) {
      try {
        signal.throwIfAborted();
        if (limits) check(limits.targets.includes(target), '无法确认本页的图片范围。');
        const m = target.match(/(?:^|\/)media\/(.+)$/);
        if (!m) return;
        const raw = 'ppt/media/' + m[1];
        const mediaPath = zip.files.has(raw) ? raw : decodeURIComponent(raw);
        const entry = zip.files.get(mediaPath);
        check(entry, '演示文稿缺少引用的媒体文件，请重新嵌入媒体或导出 PDF。');
        let bytes = pending.get(mediaPath);
        if (!bytes) {
          total += entry.uncompressedSize;
          check(
            total <= 96 * MiB && (!limits || total <= limits.maxBytes),
            '单页媒体资源过大，请压缩演示文稿中的图片。',
          );
          const data = zip.bytes(mediaPath, 32 * MiB, signal);
          bytes = limits ? data.then(limits.prepare) : data;
          pending.set(mediaPath, bytes);
        }
        return { mediaPath, data: await bytes };
      } catch (e) {
        failed(e);
        return undefined;
      }
    },
  };
}

export async function pptxPage(
  file: File,
  index: number,
  signal: AbortSignal,
  onText: (snippet: string) => void,
  inspect?: (model: PresentationData, slide: SlideData, xml: string) => MediaLimits,
): Promise<Page> {
  const { model, zip, slides } = await lease(file, '', (lifetime) => load(file, lifetime), signal);
  signal.throwIfAborted();
  const slide = model.slides[index];
  check(slide, '演示文稿中没有这一页。');
  let failure: unknown;
  const fail = (e: unknown) => {
    failure ??= e;
  };
  const xml = slides.get(slide.slidePath);
  const mediaResolver = pageMedia(zip, signal, fail, inspect?.(model, slide, xml ?? ''));
  const chartInstances: NonNullable<SlideRendererOptions['chartInstances']> = new Set();
  // Shallow-copy the lazy node holder: the library materializes it in-place.
  // Previous pages' shapes can then be collected on a long phone session.
  const handle = renderSlide(
    { ...model, mediaResolver },
    { ...slide },
    {
      externalMedia: 'block',
      chartInstances,
      pdfjs: false,
      onNodeError: (_, reason) => fail(reason),
    },
  );
  const dispose = () => handle.dispose();
  signal.addEventListener('abort', dispose, { once: true });
  // Auto-fit and chart layout run on the next animation frame and require
  // a connected element with intrinsic dimensions, not a display:none host.
  const measure = document.createElement('div');
  Object.assign(measure.style, {
    position: 'fixed',
    left: '-30000px',
    top: '0',
    visibility: 'hidden',
    pointerEvents: 'none',
    contain: 'layout paint',
  });
  try {
    const element = handle.element;
    element.classList.add('mg-reader-pptx');
    if (xml) slideBody.set(element, () => slideParagraphs(xml));
    measure.append(element);
    document.body.append(measure);
    await handle.ready;
    signal.throwIfAborted();
    if (failure)
      throw failure instanceof ReaderError
        ? failure
        : new ReaderError('部分幻灯片对象无法绘制，请查看文本或导入 PDF。', { cause: failure });
    for (const chart of chartInstances) {
      // Keep chart values interactive without a second floating HTML tooltip.
      chart.setOption({ tooltip: { show: false } });
      chart.on('click', (point) => {
        if (signal.aborted || point.componentType !== 'series') return;
        const series = clean(point.seriesName);
        const label = clean(point.name);
        const values = Array.isArray(point.value) ? point.value : [point.value];
        const value = values.filter((v) => typeof v === 'number' || typeof v === 'string').join('，');
        const text = [/^series\s*\d+$/i.test(series) ? '' : series, label, value].filter(Boolean).join(' · ');
        if (text) onText(text);
      });
    }
    element.querySelectorAll('a').forEach((a) => a.removeAttribute('href'));
    await Promise.all(Array.from(element.querySelectorAll('img'), (img) => img.decode()));
    signal.throwIfAborted();
    return { element, width: model.width, height: model.height, dispose };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    measure.remove();
    signal.removeEventListener('abort', dispose);
  }
}
