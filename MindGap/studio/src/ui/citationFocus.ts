import type { Lesson, Source } from '../core/model.ts';
import { toast, ui, type QuestionOrigin } from '../core/navigation.ts';
import { openLesson, openSource } from '../core/open.ts';
import { pageRanges } from '../reader/evidence.ts';
import { citationTime, type Citation } from './citation.ts';
import { slideTarget, type Fragment, type SlideTarget } from './slideText.ts';

type Mark = Range | Element;

// Replay the rendered runs against the exact field. Buttons only split text,
// bold and code hide delimiters, and a formula is one indivisible object.
// KaTeX's visual and accessibility trees must not count as two copies.
function locate(host: Element, { text, from, to }: Fragment) {
  const marks: Mark[] = [];
  let at = 0;
  let range: Range | undefined;
  function take(value: string) {
    if (!text.startsWith(value, at)) return false;
    at += value.length;
    return true;
  }
  function read(node: Node): boolean {
    const start = at;
    if (node instanceof Text) {
      if (!take(node.data)) return false;
      if (start < to && at > from && node.length) {
        if (!range) {
          range = document.createRange();
          range.setStart(node, Math.max(0, from - start));
          marks.push(range);
        }
        range.setEnd(node, Math.min(node.length, to - start));
      }
      return true;
    }
    if (!(node instanceof Element)) return node.nodeType === Node.COMMENT_NODE;
    if (node.classList.contains('rich-equation')) {
      const raw = node.querySelector('.math')?.getAttribute('aria-label');
      if (!raw || !take(raw)) return false;
      if (start < to && at > from) {
        if (from > start || to < at) return false;
        marks.push(node);
        range = undefined;
      }
      return true;
    }
    const delimiter = node.tagName === 'STRONG' ? '**' : node.tagName === 'CODE' ? '`' : '';
    if (!take(delimiter)) return false;
    for (const child of node.childNodes) if (!read(child)) return false;
    return take(delimiter);
  }
  return read(host) && at === text.length ? marks : [];
}

let cleanup: (() => void) | undefined;
export function clearCitation() {
  cleanup?.();
  cleanup = undefined;
}

function flashQuote(host: Element, target: SlideTarget) {
  const marks: Mark[] = [];
  for (const field of ['title', 'body'] as const) {
    const fragment = target[field];
    if (!fragment) continue;
    const element = host.querySelector(field === 'title' ? ':scope > .slide-h h2' : ':scope > .rich');
    const parts = element && locate(element, fragment);
    if (!parts?.length) return false;
    marks.push(...parts);
  }
  return flashMarks(host, marks);
}

function flashMarks(host: Element, marks: Mark[]) {
  const rects = marks.flatMap((m) => Array.from(m.getClientRects())).filter((r) => r.width && r.height);
  if (!rects.length) return false;
  const desk = host.closest('.desk');
  const viewport = desk && desk.scrollHeight > desk.clientHeight ? desk : host.closest('.lesson-body');
  if (viewport) {
    const bounds = viewport.getBoundingClientRect();
    // Shape order in a presentation need not be top-to-bottom.
    const first = Math.min(...rects.map((r) => r.top));
    const last = Math.max(...rects.map((r) => r.bottom));
    if (first < bounds.top || last > bounds.bottom) {
      const margin = Math.max(12, (bounds.height - (last - first)) / 3);
      viewport.scrollBy(0, first - bounds.top - margin);
    }
  }
  const ranges = marks.filter((m) => m instanceof Range);
  const equations = marks.filter((m) => m instanceof Element);
  const flash = ranges.length && CSS.highlights ? new Highlight(...ranges) : undefined;
  if (ranges.length && !flash) return false;
  if (flash) CSS.highlights.set('citation', flash);
  for (const element of equations) element.classList.add('citing');
  const timer = window.setTimeout(clearCitation, 6000);
  cleanup = () => {
    clearTimeout(timer);
    if (flash && CSS.highlights.get('citation') === flash) CSS.highlights.delete('citation');
    for (const element of equations) element.classList.remove('citing');
  };
  return true;
}

function focusOriginal(host: HTMLElement, l: Lesson, s: Source, quote: string) {
  const route = ui().route;
  // File recovery, rendering and the reader's first fit are asynchronous.
  // Observe only this slide; changing pages or view cancels the wait just
  // like it clears an existing highlight.
  const observer = new MutationObserver(ready);
  cleanup = () => observer.disconnect();
  observer.observe(host, { childList: true, subtree: true, attributeFilter: ['aria-busy', 'style'] });
  ready();

  function ready() {
    if (
      ui().route !== route ||
      !host.isConnected ||
      host.dataset.lesson !== l.id ||
      host.dataset.slide !== String(s.page)
    )
      return clearCitation();
    if (host.querySelector(':scope > .empty, .mg-reader[aria-busy="true"]')) return;
    const paper = host.querySelector('.mg-reader-window > :is(.mg-reader-pdf, .mg-reader-pptx)');
    if (paper && !paper.getBoundingClientRect().width) return;
    clearCitation();
    const ranges = paper && pageRanges(paper, quote, l.slides[s.page].text);
    if (!ranges || !flashMarks(host, ranges)) toast('原页无法准确标出这句，可点「文字」核对。', 'info');
  }
}

export function returnToCitation(l: Lesson, s: Source, result: Citation, origin?: QuestionOrigin) {
  if (result.state === 'unavailable') return;
  const previous = ui().route;
  if ((s.kind === '课件' || s.kind === '词条') && !citationTime(l, s)) {
    openLesson(l, { page: s.page, fromQuestion: origin && { ...origin, source: s } });
  } else openSource(s, origin);
  const route = ui().route;
  if (route === previous) return;
  clearCitation();
  requestAnimationFrame(() => {
    if (ui().route !== route) return;
    if (s.note) {
      document.getElementById('note-' + s.note)?.scrollIntoView({ block: 'center' });
      return;
    }
    if (s.kind === '转写') {
      const cues = Array.from(document.querySelectorAll('.lesson-room .cue.speaking'));
      const matches =
        cues.length > 1
          ? cues.filter((el) => el.querySelector('.rich')?.textContent?.includes(s.quote))
          : cues;
      if (matches.length === 1) matches[0].scrollIntoView({ block: 'center' });
      return;
    }
    if (result.state !== 'found' || s.kind !== '课件') return;
    const host = document.querySelector<HTMLElement>('.lesson-room .desk :is(.paper-slide, .example-slide)');
    if (!host) {
      const original = document.querySelector<HTMLElement>('.lesson-room .desk .slide-document');
      if (original) focusOriginal(original, l, s, result.match.quote);
      return;
    }
    if (host.dataset.lesson !== l.id || host.dataset.slide !== String(s.page)) return;
    const target = slideTarget(
      l.slides[s.page],
      result.match.quote,
      result.label === '页标题',
      host.classList.contains('example-slide'),
    );
    if (!flashQuote(host, target)) toast('已回到课件页，无法在当前排版中准确标出原句。', 'info');
  });
}
