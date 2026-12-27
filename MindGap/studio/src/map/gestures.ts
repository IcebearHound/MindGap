import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as Pointer,
  type MouseEvent as Click,
  type KeyboardEvent as KeyPress,
} from 'react';
import type { Graph, TreePoint } from '../core/graph.ts';
import { clamp } from '../core/time.ts';
import { anchorAt, scrollAt, type View } from './window.ts';

export function useViewport() {
  const area = useRef<HTMLDivElement>(null);
  const [view, update] = useState<View & { frameWidth: number; frameHeight: number }>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    frameWidth: 0,
    frameHeight: 0,
  });
  const read = useCallback(() => {
    const el = area.current;
    if (el)
      update({
        x: el.scrollLeft,
        y: el.scrollTop,
        width: el.clientWidth,
        height: el.clientHeight,
        frameWidth: el.offsetWidth,
        frameHeight: el.offsetHeight,
      });
  }, []);
  useLayoutEffect(() => {
    const el = area.current!;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    let frame = 0;
    function schedule() {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          read();
        });
    }
    el.addEventListener('scroll', schedule);
    read();
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', schedule);
      cancelAnimationFrame(frame);
    };
  }, [read]);
  return { area, view, read };
}

type XY = { x: number; y: number };
type Transform = { anchor: XY; point: XY; scale: number };
const distance = (a: XY, b: XY) => Math.hypot(b.x - a.x, b.y - a.y);
const middle = (a: XY, b: XY) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const min = 0.45,
  max = 1.7;

export function useBoard(g: Graph, selected: TreePoint, seek: number) {
  const { area, view, read } = useViewport();
  const [scale, set] = useState(0.89);
  const pointers = useRef(new Map<number, XY>());
  const moved = useRef(false);
  const drag = useRef<(Transform & { span: number }) | null>(null);
  const pending = useRef<Transform | null>(null);

  useLayoutEffect(() => {
    const el = area.current!;
    // Fit the small, three-column forest without sacrificing text size
    // for an overview of a long chain.
    const fit = Math.floor(100 * Math.min(el.clientWidth / g.width, el.clientHeight / g.height)) / 100;
    if (fit >= 0.78 && fit < 0.89) set(fit);
  }, [area]);

  const center = useCallback(() => {
    const box = area.current!;
    box.scrollLeft = (selected.x + 105) * scale - box.clientWidth / 2;
    box.scrollTop = (selected.y + 46) * scale - box.clientHeight / 2;
    read();
  }, [area, selected, scale, read]);
  const toWorld = useCallback(
    (pos: XY) => {
      const el = area.current!;
      return {
        x: anchorAt(el.scrollLeft, pos.x, el.clientWidth, g.width, scale),
        y: anchorAt(el.scrollTop, pos.y, el.clientHeight, g.height, scale),
      };
    },
    [area, g, scale],
  );
  const pan = useCallback(
    ({ point, anchor, scale }: Transform) => {
      const el = area.current!;
      el.scrollLeft = scrollAt(anchor.x, point.x, el.clientWidth, g.width, scale);
      el.scrollTop = scrollAt(anchor.y, point.y, el.clientHeight, g.height, scale);
    },
    [area, g],
  );

  const zoom = useCallback(
    (target: number, point?: XY, anchor?: XY) => {
      const el = area.current!;
      point ??= { x: el.clientWidth / 2, y: el.clientHeight / 2 };
      const next = {
        scale: clamp(Math.round(target * 100) / 100, min, max),
        point,
        anchor: anchor ?? toWorld(point),
      };
      if (next.scale === scale) {
        pending.current = null;
        pan(next);
      } else pending.current = next;
      set(next.scale);
    },
    [area, scale, toWorld, pan],
  );
  // Apply the anchor after React commits the scaled scroll bounds, not before.
  useLayoutEffect(() => {
    const next = pending.current;
    if (next) {
      pan(next);
      pending.current = null;
      read();
    }
  }, [scale, pan, read]);

  // Rotation can move the current question entirely off screen. Only the
  // outer size matters: a scrollbar appearing during a pinch isn't a resize.
  useLayoutEffect(() => {
    center();
    const box = area.current!;
    if (box.contains(document.activeElement)) {
      box.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus({ preventScroll: true });
    }
  }, [selected.node.id, seek, area, view.frameWidth, view.frameHeight]);

  useLayoutEffect(() => {
    const el = area.current!;
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoom(scale * Math.exp(-e.deltaY * 0.005), { x: e.clientX - rect.left, y: e.clientY - rect.top });
    }
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoom, scale, area]);

  function local(e: Pointer<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function reset() {
    const [a, b] = pointers.current.values();
    if (!a) {
      drag.current = null;
      area.current?.classList.remove('panning');
      return;
    }
    const point = b ? middle(a, b) : a;
    drag.current = { point, anchor: toWorld(point), scale, span: b ? Math.max(1, distance(a, b)) : 0 };
  }
  function down(e: Pointer<HTMLDivElement>) {
    const points = pointers.current;
    if (e.button !== 0 || points.size >= 2) return;
    if (!points.size) moved.current = false;
    points.set(e.pointerId, local(e));
    if (points.size === 2) moved.current = true;
    reset();
    // Keep the native tap on buttons. Capture the board only when dragging.
    const button = (e.target as Element).closest('button');
    (button ?? e.currentTarget).setPointerCapture(e.pointerId);
  }
  function move(e: Pointer<HTMLDivElement>) {
    const data = drag.current,
      points = pointers.current;
    if (!data || !points.has(e.pointerId)) return;
    points.set(e.pointerId, local(e));
    const [a, b] = points.values();
    if (!moved.current && distance(a, data.point) < 5) return;
    moved.current = true;
    e.currentTarget.classList.add('panning');
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
    if (b && data.span) zoom((data.scale * distance(a, b)) / data.span, middle(a, b), data.anchor);
    else pan({ ...data, point: a });
  }
  function up(e: Pointer<HTMLDivElement>) {
    if (pointers.current.delete(e.pointerId)) reset();
  }
  function block(e: Click<HTMLDivElement>) {
    if (moved.current && e.detail) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
  function keys(e: KeyPress) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') zoom(scale + 0.12);
    else if (e.key === '-') zoom(scale - 0.12);
    else if (e.key === '0') zoom(1);
    else if (e.key.toLowerCase() === 'f') center();
    else return;
    e.preventDefault();
  }
  return {
    scale,
    min,
    max,
    area,
    center,
    zoom,
    view,
    events: {
      onPointerDown: down,
      onPointerMove: move,
      onPointerUp: up,
      onPointerCancel: up,
      onLostPointerCapture: (e: Pointer<HTMLDivElement>) => {
        if (e.target === e.currentTarget) up(e);
      },
      onClickCapture: block,
      onKeyDown: keys,
    },
  };
}
