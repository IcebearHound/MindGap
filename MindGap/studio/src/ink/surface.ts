import { Marks, project, type Brush, type Tool } from './marks.ts';

export type Settings = { tool: Tool; penOnly: boolean; color: string; size: number; busy: boolean };
type Contact = { x: number; y: number; pen: boolean };
type Events = {
  settings: () => Settings;
  state: (s: Marks['state']) => void;
  scale: (z: number) => void;
  warn: (message: string) => void;
};
type XY = { x: number; y: number };
const center = (a: XY, b: XY) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: XY, b: XY) => Math.max(12, Math.hypot(a.x - b.x, a.y - b.y));
const widths = { pen: [2.5, 4, 9], marker: [20, 38, 68], eraser: [24, 48, 92] };

export function surface(pane: HTMLDivElement, canvas: HTMLCanvasElement, callbacks: Events) {
  const marks = new Marks(canvas);
  const contacts = new Map<number, Contact>();
  let drawing: number | undefined;
  let penUntil = -1,
    zoom = 1;
  const life = new AbortController();
  const opts = { signal: life.signal, passive: false };

  function locationAt(p: XY) {
    const r = canvas.getBoundingClientRect();
    return { x: (p.x - r.left) / r.width, y: (p.y - r.top) / r.height };
  }
  function zoomTo(value: number, anchor?: XY, destination?: XY) {
    if (marks.active) return;
    const rect = pane.getBoundingClientRect();
    const focus = anchor ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const at = locationAt(focus);
    zoom = Math.max(1, Math.min(5, value));
    pane.style.setProperty('--ink-z', String(zoom));
    const r = canvas.getBoundingClientRect();
    // The sheet grows upwards on a phone. A button zoom should keep the
    // point at the old center in the center of the new viewport.
    const after = pane.getBoundingClientRect();
    const target = destination ??
      anchor ?? { x: after.left + after.width / 2, y: after.top + after.height / 2 };
    pane.scrollLeft += r.left + at.x * r.width - target.x;
    pane.scrollTop += r.top + at.y * r.height - target.y;
    callbacks.scale(zoom);
  }
  function reset() {
    if (marks.active) return;
    zoomTo(1);
    pane.scrollTo(0, 0);
  }
  function fromEvent(e: PointerEvent, rect: DOMRect) {
    return project(
      rect,
      canvas,
      e.clientX,
      e.clientY,
      e.pointerType === 'pen' && e.pressure ? e.pressure : 0.5,
    );
  }
  function finish(keep: boolean) {
    drawing = undefined;
    marks.end(keep);
    callbacks.state(marks.state);
  }
  function down(e: PointerEvent) {
    const { tool, size, color, penOnly, busy } = callbacks.settings();
    if (busy || e.button === 2) return;
    const pen = e.pointerType === 'pen';
    if (
      e.pointerType === 'touch' &&
      (performance.now() < penUntil || [...contacts.values()].some((p) => p.pen))
    )
      return;
    if (pen) {
      // A stylus takes precedence over a palm already touching the page.
      if (drawing !== undefined) finish(false);
      contacts.clear();
    }
    e.preventDefault();
    if (canvas.hasPointerCapture(e.pointerId) === false) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* Synthetic events have no active pointer. */
      }
    }
    contacts.set(e.pointerId, { x: e.clientX, y: e.clientY, pen });
    if (contacts.size >= 2) {
      if (drawing !== undefined) finish(false);
      return;
    }
    const kind = pen && (e.button === 5 || e.buttons & 32) ? 'eraser' : tool;
    if (kind === 'hand' || e.button === 1 || (penOnly && e.pointerType === 'touch')) return;
    if (marks.full) {
      callbacks.warn('这一张的笔迹已很多，请保存后另起一张。');
      return;
    }
    const brush: Brush = {
      kind,
      color,
      width: (widths[kind][size] * Math.min(canvas.width, canvas.height)) / 920,
    };
    if (marks.begin(brush, fromEvent(e, canvas.getBoundingClientRect()))) {
      drawing = e.pointerId;
      callbacks.warn('');
    }
  }
  function move(e: PointerEvent) {
    if (callbacks.settings().tool === 'eraser') {
      const r = canvas.getBoundingClientRect();
      const diameter = (widths.eraser[callbacks.settings().size] * Math.min(r.width, r.height)) / 920;
      pane.style.setProperty('--rub-left', e.clientX - r.left + 'px');
      pane.style.setProperty('--rub-top', e.clientY - r.top + 'px');
      pane.style.setProperty('--rub-size', diameter + 'px');
      pane.dataset.rubbing = 'on';
    }
    const prev = contacts.get(e.pointerId);
    if (!prev) return;
    e.preventDefault();
    const pos = { x: e.clientX, y: e.clientY, pen: prev.pen };
    contacts.set(e.pointerId, pos);
    if (contacts.size > 2) return;
    if (contacts.size === 2) {
      const other = [...contacts.values()].find((p) => p !== pos)!;
      zoomTo((zoom * distance(pos, other)) / distance(prev, other), center(prev, other), center(pos, other));
      return;
    }
    if (drawing !== e.pointerId) {
      pane.scrollBy(prev.x - pos.x, prev.y - pos.y);
      return;
    }
    const batch = e.getCoalescedEvents?.() ?? [];
    const rect = canvas.getBoundingClientRect();
    marks.append((batch.length ? batch : [e]).map((p) => fromEvent(p, rect)));
    if (marks.full) {
      finish(true);
      contacts.delete(e.pointerId);
      callbacks.warn('已达到这张纸的笔迹上限，请先保存。');
    }
  }
  function hideCursor() {
    delete pane.dataset.rubbing;
  }
  function end(e: PointerEvent) {
    if (e.pointerType !== 'mouse') hideCursor();
    if (!contacts.has(e.pointerId)) return;
    if (drawing === e.pointerId) {
      if (e.type === 'pointerup') marks.append([fromEvent(e, canvas.getBoundingClientRect())]);
      finish(true);
    }
    contacts.delete(e.pointerId);
    if (e.pointerType === 'pen') penUntil = performance.now() + 750;
  }
  function wheel(e: WheelEvent) {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoomTo(zoom * Math.exp(-e.deltaY / 440), { x: e.clientX, y: e.clientY });
  }
  function clearContacts() {
    if (drawing !== undefined) finish(true);
    contacts.clear();
  }
  canvas.addEventListener('pointerdown', down, opts);
  canvas.addEventListener('pointermove', move, opts);
  canvas.addEventListener('pointerleave', hideCursor, opts);
  canvas.addEventListener('pointerup', end, opts);
  canvas.addEventListener('pointercancel', end, opts);
  canvas.addEventListener('lostpointercapture', end, opts);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opts);
  pane.addEventListener('wheel', wheel, opts);
  window.addEventListener('blur', clearContacts, opts);
  reset();
  callbacks.state(marks.state);
  return {
    marks,
    edit(action: 'undo' | 'redo' | 'clear') {
      if (drawing !== undefined) return;
      marks.edit(action);
      callbacks.state(marks.state);
    },
    reset,
    zoom(factor: number) {
      zoomTo(zoom * factor);
    },
    dispose() {
      life.abort();
      marks.dispose();
    },
  };
}
