import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as Pointer,
  type Ref,
} from 'react';
import { PageView } from '../reader/index.ts';
import {
  between,
  blocked,
  clamp,
  freeSpot,
  move,
  nudge,
  point,
  resize,
  visible,
  type Corner,
  type Mask,
  type Point,
  type Rect,
} from './geometry.ts';

export type Tool = 'edit' | 'pan' | 'review';
export type PaperControls = {
  zoom: (scale: number) => void;
  add: () => void;
  focus: (id: string) => void;
};
type Props = {
  ref: Ref<PaperControls>;
  file: File;
  page: number;
  items: Mask[];
  active?: string;
  tool: Tool;
  open: ReadonlySet<string>;
  onScale: (zoom: number) => void;
  onReady: () => void;
  onSelect: (id: string, reveal: boolean) => void;
  onPut: (box: Rect, id?: string) => void;
  onRemove: (id: string) => void;
  onNotice: (text: string) => void;
};

type Drag = {
  from: Point;
  mode: 'draw' | 'pan' | 'move' | Corner;
  box?: Mask;
  scroll: Point;
  travelled: boolean;
};
type Anchor = { position: Point; client: Point };
type Pinch = { anchor: Point; distance: number; scale: number };
type Preview = { box: Rect; id?: string };
const corners: Corner[] = ['nw', 'ne', 'sw', 'se'];
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const coords = (e: Pointer) => ({ x: e.clientX, y: e.clientY });
const style = ({ x, y, w, h }: Rect) => ({
  left: 100 * x + '%',
  top: 100 * y + '%',
  width: 100 * w + '%',
  height: 100 * h + '%',
});
const center = (bounds: DOMRect) => ({
  x: bounds.left + bounds.width / 2,
  y: bounds.top + bounds.height / 2,
});

function dragBox(d: Drag, to: Point, page: DOMRect) {
  if (d.mode === 'pan') return;
  if (!d.box || d.mode === 'draw') return between(point(page, d.from), point(page, to));
  const dx = (to.x - d.from.x) / page.width,
    dy = (to.y - d.from.y) / page.height;
  if (d.mode === 'move') return move(d.box, dx, dy);
  return resize(d.box, d.mode, {
    x: d.box.x + (d.mode.endsWith('e') ? d.box.w : 0) + dx,
    y: d.box.y + (d.mode.startsWith('s') ? d.box.h : 0) + dy,
  });
}

export function Paper({
  ref,
  file,
  page,
  items,
  active,
  open,
  tool,
  onSelect,
  onPut,
  onRemove,
  onNotice,
  onScale,
  onReady,
}: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const touches = useRef(new Map<number, Point>());
  const drag = useRef<Drag | null>(null);
  const pinch = useRef<Pinch | null>(null);
  const [ratio, setRatio] = useState(0);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [scale, setScale] = useState(1);
  const pending = useRef<Anchor | null>(null);
  const review = tool === 'review';
  const ready = !!ratio && !error;

  // PageView deliberately owns rendering and resource lifetime. Its fixed
  // window only appears after loading; reflowed text has no stable coordinates.
  // Keep the page invisible until the masks and the paper can paint together.
  useLayoutEffect(() => {
    const node = sheet.current!;
    const watch = new MutationObserver(inspect);
    function inspect() {
      const ui = node.querySelector('.mg-reader[aria-busy="false"]');
      if (!ui) return;
      watch.disconnect();
      if (ui.querySelector('.mg-reader-error')) return;
      const win = ui.querySelector<HTMLElement>('.mg-reader-window');
      if (!win || win.classList.contains('mg-reader-prose')) {
        setError('这页只有文字，没有固定版式的原页。请换一页，或使用附带原稿的课程包。');
        return;
      }
      const [w, h] = win.style.aspectRatio.split('/').map(Number);
      if (!w || !h) {
        setError('无法确定本页尺寸，请重新导入原稿。');
        return;
      }
      setRatio(w / h);
    }
    watch.observe(node, { attributes: true, attributeFilter: ['aria-busy'], childList: true, subtree: true });
    inspect();
    return () => watch.disconnect();
  }, []);

  const report = useRef(onReady);
  report.current = onReady;
  useLayoutEffect(() => {
    if (ready) report.current();
  }, [ready]);

  function anchor(a: Anchor) {
    const el = viewport.current!,
      r = sheet.current!.getBoundingClientRect();
    el.scrollLeft += r.left + a.position.x * r.width - a.client.x;
    el.scrollTop += r.top + a.position.y * r.height - a.client.y;
  }
  function zoomTo(next: number, a: Anchor) {
    next = clamp(next, 1, 5);
    if (scale === next) {
      anchor(a);
      return;
    }
    pending.current = a;
    setScale(next);
  }
  const notify = useRef(onScale);
  notify.current = onScale;
  useLayoutEffect(() => {
    if (pending.current) {
      anchor(pending.current);
      pending.current = null;
    }
    notify.current(scale);
  }, [scale]);

  function locate(id: string) {
    const node = buttons.current.get(id);
    if (!node) return;
    const viewportBox = viewport.current!.getBoundingClientRect();
    const r = node.getBoundingClientRect();
    if (
      r.left < viewportBox.left + 8 ||
      r.right > viewportBox.right - 8 ||
      r.top < viewportBox.top + 8 ||
      r.bottom > viewportBox.bottom - 8
    ) {
      const c = center(viewportBox);
      viewport.current!.scrollLeft += r.left - c.x + Math.min(r.width, viewportBox.width - 32) / 2;
      viewport.current!.scrollTop += r.top - c.y + Math.min(r.height, viewportBox.height - 32) / 2;
    }
  }
  useLayoutEffect(() => {
    if (!ready || !active) return;
    if (!drag.current) locate(active);
    const el = viewport.current!;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (Math.abs(el.clientWidth - width) < 3) return;
      width = el.clientWidth;
      if (!drag.current && !pinch.current) locate(active);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ready, active, tool]);
  useImperativeHandle(ref, () => ({
    zoom(next) {
      if (!ready) return;
      const focus = active && items.find((m) => m.id === active);
      const client = center(viewport.current!.getBoundingClientRect());
      const position = focus
        ? { x: focus.x + focus.w / 2, y: focus.y + focus.h / 2 }
        : point(sheet.current!.getBoundingClientRect(), client);
      zoomTo(next, { position, client });
    },
    add() {
      if (!ready) return;
      const view = visible(sheet.current!.getBoundingClientRect(), viewport.current!.getBoundingClientRect());
      const box = freeSpot(items, view);
      if (!box) {
        onNotice('可见范围内没有空位。请移到空白处，或直接拖出小框。');
        return;
      }
      onPut(box);
    },
    focus(id) {
      buttons.current.get(id)?.focus({ preventScroll: true });
      locate(id);
    },
  }));

  useLayoutEffect(() => {
    if (!ready) return;
    const el = viewport.current!;
    // The page handles touch exclusively through pointer capture. Consume
    // the parallel native sequence on the page only, or Android can swallow
    // the next toolbar tap as the end of a fling after a manual pan.
    const touch = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchstart', touch, { passive: false });
    return () => el.removeEventListener('touchstart', touch);
  }, [ready]);
  useLayoutEffect(() => {
    if (!ready) return;
    const el = viewport.current!;
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey || touches.current.size) return;
      e.preventDefault();
      const client = { x: e.clientX, y: e.clientY };
      zoomTo(scale * Math.exp(-e.deltaY * 0.002), {
        position: point(sheet.current!.getBoundingClientRect(), client),
        client,
      });
    }
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  function cancel() {
    touches.current.clear();
    pinch.current = null;
    drag.current = null;
    setPreview(undefined);
  }
  function start(e: Pointer<HTMLDivElement>) {
    if (!ready || e.button > 1 || touches.current.size >= 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = coords(e);
    touches.current.set(e.pointerId, from);
    if (touches.current.size === 2) {
      drag.current = null;
      setPreview(undefined);
      const [a, b] = [...touches.current.values()];
      pinch.current = {
        anchor: point(sheet.current!.getBoundingClientRect(), midpoint(a, b)),
        distance: Math.max(1, distance(a, b)),
        scale,
      };
      return;
    }
    const target = e.target as HTMLElement;
    const id = target.closest<HTMLElement>('[data-mask]')?.dataset.mask;
    const box = items.find((m) => m.id === id);
    const corner = target.dataset.corner as Corner | undefined;
    const pan = tool !== 'edit' || e.button === 1 || !sheet.current!.contains(target);
    drag.current = {
      from,
      box,
      mode: pan ? 'pan' : box ? (corner ?? 'move') : 'draw',
      scroll: { x: e.currentTarget.scrollLeft, y: e.currentTarget.scrollTop },
      travelled: false,
    };
    if (box && !pan) onSelect(box.id, false);
    if (!box) e.currentTarget.focus({ preventScroll: true });
  }

  function update(e: Pointer<HTMLDivElement>) {
    if (!touches.current.has(e.pointerId)) return;
    const p = coords(e);
    touches.current.set(e.pointerId, p);
    const both = pinch.current;
    if (both) {
      const [a, b] = [...touches.current.values()];
      zoomTo((both.scale * distance(a, b)) / both.distance, {
        position: both.anchor,
        client: midpoint(a, b),
      });
      return;
    }
    const d = drag.current;
    if (!d) return;
    d.travelled ||= distance(d.from, p) >= 4;
    if (!d.travelled) return;
    if (d.mode === 'pan') {
      e.currentTarget.scrollLeft = d.scroll.x + d.from.x - p.x;
      e.currentTarget.scrollTop = d.scroll.y + d.from.y - p.y;
      return;
    }
    const box = dragBox(d, p, sheet.current!.getBoundingClientRect());
    if (box) setPreview({ box, id: d.box?.id });
  }

  function end(e: Pointer<HTMLDivElement>) {
    if (!touches.current.has(e.pointerId)) return;
    const d = drag.current;
    cancel();
    if (!d) return;
    const p = coords(e);
    if (!d.travelled && distance(d.from, p) < 4) {
      if (d.box && review) onSelect(d.box.id, true);
      return;
    }
    const bounds = sheet.current!.getBoundingClientRect();
    const box = dragBox(d, p, bounds);
    if (!box) return;
    if (d.mode !== 'move' && (box.w * bounds.width < 7 || box.h * bounds.height < 7)) {
      onNotice('区域太小。请放大原页，再拖出一个框。');
      return;
    }
    onPut(box, d.box?.id);
  }

  const collision = preview && blocked(items, preview.box, preview.id);
  return (
    <>
      {error && (
        <div className="oc-error" role="alert">
          {error}
        </div>
      )}
      <div
        className={'oc-viewport oc-' + tool}
        ref={viewport}
        hidden={!!error}
        role="region"
        aria-label={review ? '回忆区，点按遮挡翻开核对' : '课件第 ' + (page + 1) + ' 页，拖动框选区域'}
        tabIndex={ready ? 0 : -1}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (active) onSelect(active, review);
          }
        }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={start}
        onPointerMove={update}
        onPointerUp={end}
        onPointerCancel={cancel}
        onLostPointerCapture={(e) => {
          if (e.target === e.currentTarget && touches.current.has(e.pointerId)) cancel();
        }}
      >
        {!ready && (
          <div className="oc-loading" role="status">
            正在打开原页…
          </div>
        )}
        <div
          className="oc-sheet"
          ref={sheet}
          style={
            {
              visibility: ready ? 'visible' : 'hidden',
              '--oc-zoom': scale,
              '--oc-aspect': ratio > 1 ? ratio : 10,
            } as CSSProperties
          }
        >
          <div inert aria-hidden="true">
            <PageView file={file} page={page} onText={() => {}} onError={(e) => setError(e.message)} />
          </div>
          {ready &&
            items.map((item, i) => {
              const shown = open.has(item.id);
              const chosen = active === item.id;
              const draft = preview?.id === item.id;
              const description = review ? (shown ? '重新遮住' : '翻开核对') : '编辑';
              return (
                <button
                  type="button"
                  key={item.id}
                  data-mask={item.id}
                  className={
                    'oc-box ' +
                    (review ? (shown ? 'oc-shown' : 'oc-hidden') : 'oc-tint') +
                    (chosen ? ' oc-chosen' : '') +
                    (draft && collision ? ' oc-blocked' : '')
                  }
                  ref={(el) => {
                    if (el) buttons.current.set(item.id, el);
                    else buttons.current.delete(item.id);
                  }}
                  style={style(draft ? preview.box : item)}
                  aria-label={description + '第 ' + (i + 1) + ' 处' + (item.prompt ? '：' + item.prompt : '')}
                  aria-pressed={review ? shown : chosen}
                  onFocus={(e) => {
                    if (!chosen && e.currentTarget.matches(':focus-visible')) onSelect(item.id, false);
                  }}
                  onClick={(e) => {
                    if (e.detail === 0) onSelect(item.id, review);
                  }}
                  onKeyDown={(e) => {
                    if (review || e.altKey || e.ctrlKey || e.metaKey) return;
                    if (e.key === 'Delete' || e.key === 'Backspace') {
                      e.preventDefault();
                      onRemove(item.id);
                      return;
                    }
                    const box = nudge(item, e.key, e.shiftKey, sheet.current!.getBoundingClientRect());
                    if (!box) return;
                    e.preventDefault();
                    onPut(box, item.id);
                    requestAnimationFrame(() => locate(item.id));
                  }}
                >
                  {(!review || !shown) && (
                    <span aria-hidden="true">
                      <b>{i + 1}</b>
                    </span>
                  )}
                  {chosen &&
                    tool === 'edit' &&
                    corners.map((c) => <i aria-hidden="true" key={c} data-corner={c} />)}
                </button>
              );
            })}
          {ready && preview && !preview.id && (
            <div
              className={'oc-box oc-draft' + (collision ? ' oc-blocked' : '')}
              style={style(preview.box)}
            />
          )}
        </div>
      </div>
    </>
  );
}
