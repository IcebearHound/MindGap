import { archive, type Archive } from './archive';
import {
  check,
  clean,
  fileTitle,
  maxPages,
  MiB,
  progress,
  source,
  type Course,
  type ReadOptions,
} from './common';

const presentation = 'ppt/presentation.xml';
const relPath = (path: string) => path.replace(/\/([^/]+)$/, '/_rels/$1.rels');
const nodes = (root: Document | Element, name: string) => Array.from(root.getElementsByTagNameNS('*', name));

function parse(raw: string) {
  check(!/<!DOCTYPE|<!ENTITY/i.test(raw), '无法打开包含外部声明的演示文稿。');
  const doc = new DOMParser().parseFromString(raw, 'application/xml');
  check(!nodes(doc, 'parsererror').length, '幻灯片 XML 损坏，请重新导出 PPTX。');
  return doc;
}
function rels(raw: string) {
  const doc = parse(raw);
  for (const rel of nodes(doc, 'Relationship')) {
    const target = rel.getAttribute('Target') ?? '';
    const mode = rel.getAttribute('TargetMode');
    // Strip all external refs before constructing the model, including video,
    // linked pictures, audio and click actions. Never dereference OPC URLs.
    if (
      (mode && mode.toLowerCase() !== 'internal') ||
      /[:\\?#]|^\/\//.test(target) ||
      rel.getAttribute('Type')?.endsWith('/hyperlink')
    ) {
      rel.remove();
    }
  }
  return doc;
}
export function safePart(raw: string, part: string) {
  check(!/<!DOCTYPE|<!ENTITY/i.test(raw), '无法打开包含外部声明的演示文稿。');
  if (part.endsWith('.rels')) return new XMLSerializer().serializeToString(rels(raw));
  return raw;
}
function targetPath(from: string, target: string, zip: Archive) {
  const path = new URL(target, 'https://parts.invalid/' + from).pathname.slice(1);
  return zip.files.has(path) ? path : decodeURIComponent(path);
}
async function relationships(zip: Archive, path: string) {
  const result = new Map<string, { kind: string; path: string }>();
  const rel = relPath(path);
  if (!zip.files.has(rel)) return result;
  for (const r of nodes(rels(await zip.text(rel)), 'Relationship')) {
    const id = r.getAttribute('Id');
    const kind = r.getAttribute('Type')?.split('/').pop();
    const target = r.getAttribute('Target');
    if (id && kind && target) result.set(id, { kind, path: targetPath(path, target, zip) });
  }
  return result;
}

export async function openPptx(file: File, signal?: AbortSignal) {
  const zip = await archive(file, signal);
  check(zip.files.has(presentation), '这不是可读取的 PPTX 演示文稿。');
  let total = 0;
  for (const [name, entry] of zip.files) {
    if (name.startsWith('ppt/') && /\.(xml|rels|fntdata)$/i.test(name)) total += entry.uncompressedSize;
  }
  check(total <= 64 * MiB, '演示文稿的文字与排版数据过大，请按章节拆分。');
  const rel = await relationships(zip, presentation);
  const list = nodes(parse(await zip.text(presentation)), 'sldIdLst')[0];
  check(list, '此演示文稿没有幻灯片。');
  const paths = nodes(list, 'sldId').map((item) => {
    const id = Array.from(item.attributes).find((a) => a.localName === 'id' && a.namespaceURI);
    const slide = rel.get(id?.value ?? '');
    check(
      slide?.kind === 'slide' && /^ppt\/slides\/[^/]+\.xml$/.test(slide.path) && zip.files.has(slide.path),
    );
    return slide.path;
  });
  check(
    paths.length && paths.length <= maxPages && paths.length === new Set(paths).size,
    '幻灯片目录重复、为空或页数过多。',
  );
  return { zip, paths };
}

function paragraphs(scope: Document | Element) {
  return nodes(scope, 'p')
    .map((p) =>
      nodes(p, '*')
        .map((n) => (n.localName === 't' ? n.textContent : n.localName === 'br' ? '\n' : ''))
        .join('')
        .trim(),
    )
    .filter(Boolean);
}
export function slideParagraphs(xml: string) {
  return paragraphs(parse(xml)).join('\n');
}
function notes(doc: Document) {
  return nodes(doc, 'sp')
    .filter((sp) => {
      const type = nodes(sp, 'ph')[0]?.getAttribute('type');
      return !type || type === 'body';
    })
    .flatMap(paragraphs);
}
function chartText(doc: Document) {
  const lines = nodes(doc, 'title').flatMap(paragraphs);
  for (const data of nodes(doc, 'ser')) {
    const values = ['tx', 'cat', 'val', 'xVal', 'yVal']
      .map((name) => {
        const series = nodes(data, name)[0];
        return series
          ? nodes(series, 'v')
              .map((n) => n.textContent)
              .join('、')
          : '';
      })
      .filter(Boolean);
    if (values.length) lines.push(values.join(' · '));
  }
  return lines;
}

export async function readPptx(file: File, options: ReadOptions): Promise<Course> {
  progress(options, 0.04, '正在读取幻灯片目录');
  const { zip, paths } = await openPptx(file, options.signal);
  const title = fileTitle(file),
    slides = [];
  for (const [index, path] of paths.entries()) {
    progress(
      options,
      0.1 + (0.88 * index) / paths.length,
      `正在整理第 ${index + 1} / ${paths.length} 页与演讲者备注`,
    );
    const doc = parse(await zip.text(path));
    const label = nodes(doc, 'ph').find((n) => ['title', 'ctrTitle'].includes(n.getAttribute('type') ?? ''));
    const shape = label?.parentElement?.parentElement;
    const heading = shape ? paragraphs(shape).join(' ') : '';
    const lines = paragraphs(doc);
    const remarks: string[] = [];
    for (const rel of (await relationships(zip, path)).values()) {
      if (!zip.files.has(rel.path)) continue;
      if (rel.kind === 'notesSlide' && rel.path.startsWith('ppt/notesSlides/')) {
        remarks.push(...notes(parse(await zip.text(rel.path))));
      } else if (rel.kind === 'chart' && rel.path.startsWith('ppt/charts/')) {
        lines.push(...chartText(parse(await zip.text(rel.path))));
      } else if (rel.kind === 'diagramData' && rel.path.startsWith('ppt/diagrams/')) {
        lines.push(...paragraphs(parse(await zip.text(rel.path))));
      }
    }
    const at = source(title, index + 1);
    const caption = clean(heading) || lines[0] || at;
    if (remarks.length) lines.push('演讲者备注：', ...remarks);
    slides.push({ title: caption.slice(0, 80), text: lines.join('\n'), source: at });
  }
  return { title, slides, terms: [] };
}
