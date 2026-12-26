import { clean, type Page } from './common';

let segmenter: Intl.Segmenter | undefined;
export type TermLookup = (text: string, offset: number) => string;
function wordIn(text: string, offset: number) {
  const start = text.lastIndexOf('\n', offset - 1) + 1;
  const end = text.indexOf('\n', offset);
  const line = text.slice(start, end < 0 ? text.length : end).trim();
  // Preserve short standalone labels such as "二叉搜索树" or "B+ 树".
  if (line.length <= 14 && !/[。！？：；，,;\n]/.test(line)) return line;
  const at = Math.min(offset, text.length - 1);
  const words = (segmenter ??= new Intl.Segmenter('zh-CN', { granularity: 'word' })).segment(text);
  let part = words.containing(at);
  if (!part?.isWordLike) part = words.containing(at - 1);
  return part?.isWordLike ? part.segment : '';
}

// PDF glyphs and PowerPoint runs may split one concept at a font change.
// Join only adjacent short runs on the same baseline, never separate columns.
function wordAt(node: Node, offset: number, lookup?: TermLookup) {
  let text = node.textContent ?? '';
  const run = node.parentElement;
  if (run?.tagName === 'SPAN' && run.childNodes.length === 1 && text.length <= 5) {
    for (const before of [true, false]) {
      let current: Element = run;
      for (let i = 0; i < 10; i++) {
        const sibling = before ? current.previousElementSibling : current.nextElementSibling;
        if (sibling?.tagName !== 'SPAN') break;
        const next = sibling.textContent ?? '';
        if (!next.trim() || text.length + next.length > 48) break;
        const a = current.getBoundingClientRect(),
          b = sibling.getBoundingClientRect();
        const unit = Math.min(a.height, b.height);
        const gap = before ? a.left - b.right : b.left - a.right;
        if (Math.abs(a.bottom - b.bottom) > unit * 0.35 || Math.abs(gap) > unit * 0.25) break;
        text = before ? next + text : text + next;
        if (before) offset += next.length;
        current = sibling;
      }
    }
  }
  return lookup?.(text, offset) || wordIn(text, offset);
}

export function selectionIn(root: HTMLElement) {
  const sel = document.getSelection();
  return sel && !sel.isCollapsed && root.contains(sel.anchorNode) && root.contains(sel.focusNode)
    ? clean(sel.toString())
    : '';
}

export function textAt(root: HTMLElement, event: MouseEvent, lookup?: TermLookup) {
  if (!(event.target instanceof Element)) return '';
  const mark = event.target.closest<HTMLElement>('.mg-reader-hit');
  if (mark) return clean(mark.dataset.term);
  const { clientX: x, clientY: y } = event;
  const caret = document.caretRangeFromPoint(x, y);
  if (caret?.startContainer.nodeType === Node.TEXT_NODE && root.contains(caret.startContainer)) {
    const node = caret.startContainer;
    const check = caret.cloneRange();
    check.selectNodeContents(node);
    for (const box of check.getClientRects()) {
      if (x >= box.left - 1 && x <= box.right + 1 && y >= box.top - 1 && y <= box.bottom + 1) {
        return wordAt(node, caret.startOffset, lookup);
      }
    }
  }
  // SVG text and some Android WebViews don't expose a text caret.
  return clean(event.target.closest('span,text,tspan')?.textContent).slice(0, 120);
}

type Point = { x: number; y: number };
const distance = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** Keep the same document point under the gesture midpoint even as its span
 * changes. At 1x single-finger scroll is deliberately owned by the parent. */
export function mountPaper(view: HTMLElement, reset: HTMLButtonElement, sheet: Page) {
  const { element, width, height } = sheet;
  view.style.aspectRatio = width + ' / ' + height;
  Object.assign(element.style, { width: width + 'px', height: height + 'px', position: 'absolute' });
  view.append(element);
  const stop = new AbortController();
  const signal = stop.signal;
  let zoom = 1,
    x = 0,
    y = 0;
  function draw() {
    const fit = view.clientWidth / width;
    x = clamp(x, (1 - zoom) * view.clientWidth, 0);
    y = clamp(y, (1 - zoom) * view.clientHeight, 0);
    element.style.transform = `translate(${x}px,${y}px) scale(${fit * zoom})`;
    reset.hidden = zoom === 1;
    reset.textContent = Math.round(zoom * 100) + '% · 还原';
    view.classList.toggle('mg-reader-zoomed', zoom > 1);
  }
  function local(clientX: number, clientY: number) {
    const box = view.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  }
  function move(from: Point, to: Point, multiple = 1) {
    const next = clamp(zoom * multiple, 1, 5);
    x = to.x - ((from.x - x) * next) / zoom;
    y = to.y - ((from.y - y) * next) / zoom;
    zoom = next;
    draw();
  }
  const home = () => {
    zoom = 1;
    draw();
  };
  const resize = new ResizeObserver(draw);
  resize.observe(view);
  draw();
  reset.addEventListener('click', home, { signal });
  view.addEventListener(
    'dblclick',
    (event) => {
      if ((event.target as Element).closest('span, text, button, audio, video') || selectionIn(view)) return;
      const point = local(event.clientX, event.clientY);
      if (zoom > 1) home();
      else move(point, point, 2);
    },
    { signal },
  );
  view.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const point = local(event.clientX, event.clientY);
      move(point, point, Math.exp(-event.deltaY * 0.003));
    },
    { signal, passive: false },
  );
  view.addEventListener(
    'keydown',
    (event) => {
      if (event.target !== view || event.ctrlKey || event.metaKey || event.altKey) return;
      const point = { x: view.clientWidth / 2, y: view.clientHeight / 2 };
      if (['+', '=', '-'].includes(event.key)) move(point, point, event.key === '-' ? 0.8 : 1.25);
      else if (zoom > 1 && (event.key === '0' || event.key === 'Escape')) home();
      else return;
      event.preventDefault();
      event.stopPropagation();
    },
    { signal },
  );
  let last: Point | undefined,
    span = 0;
  function touch(event: TouchEvent) {
    const [first, second] = event.touches;
    if (!first) {
      last = undefined;
      span = 0;
      return;
    }
    const next = second ? distance(first, second) : 0;
    const center = second
      ? local((first.clientX + second.clientX) / 2, (first.clientY + second.clientY) / 2)
      : local(first.clientX, first.clientY);
    if (event.type === 'touchmove' && last && (second || zoom > 1)) {
      if (event.cancelable) event.preventDefault();
      move(last, center, span && next ? next / span : 1);
    }
    last = center;
    span = next;
  }
  for (const event of ['touchstart', 'touchend', 'touchcancel', 'touchmove'] as const)
    view.addEventListener(event, touch, { signal, passive: event !== 'touchmove' });

  let drag: Point | undefined;
  view.addEventListener(
    'pointerdown',
    (e) => {
      if (
        e.pointerType !== 'mouse' ||
        e.button !== 0 ||
        zoom === 1 ||
        (e.target as Element).closest('span, text, button, video, audio')
      )
        return;
      drag = local(e.clientX, e.clientY);
      view.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    { signal },
  );
  view.addEventListener(
    'pointermove',
    (e) => {
      if (!drag || !view.hasPointerCapture(e.pointerId)) return;
      const point = local(e.clientX, e.clientY);
      move(drag, point);
      drag = point;
    },
    { signal },
  );
  view.addEventListener(
    'lostpointercapture',
    () => {
      drag = undefined;
    },
    { signal },
  );
  return () => {
    stop.abort();
    resize.disconnect();
    reset.hidden = true;
    view.classList.remove('mg-reader-zoomed');
    element.remove();
    sheet.dispose?.();
  };
}
