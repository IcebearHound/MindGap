export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };
export type Mask = Rect & { id: string; prompt: string };
export type Corner = 'nw' | 'ne' | 'sw' | 'se';
export const maxMasks = 24;
export const maxPrompt = 160;
type Bounds = { left: number; top: number; width: number; height: number };

export const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
export const point = (bounds: Bounds, p: Point): Point => ({
  x: clamp((p.x - bounds.left) / bounds.width),
  y: clamp((p.y - bounds.top) / bounds.height),
});
export function between(a: Point, b: Point): Rect {
  const x = clamp(Math.min(a.x, b.x)),
    y = clamp(Math.min(a.y, b.y));
  return { x, y, w: clamp(Math.max(a.x, b.x)) - x, h: clamp(Math.max(a.y, b.y)) - y };
}
export function move(r: Rect, dx: number, dy: number): Rect {
  const { w, h } = r;
  return { x: clamp(r.x + dx, 0, 1 - w), y: clamp(r.y + dy, 0, 1 - h), w, h };
}
export function resize(r: Rect, corner: Corner, p: Point): Rect {
  const fixed = { x: corner.endsWith('w') ? r.x + r.w : r.x, y: corner.startsWith('n') ? r.y + r.h : r.y };
  return between(fixed, p);
}

export function overlaps(a: Rect, b: Rect) {
  const eps = 1e-9;
  return (
    Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > eps &&
    Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > eps
  );
}
export function blocked(items: Mask[], box: Rect, id?: string) {
  return items.some((m) => m.id !== id && overlaps(m, box));
}
export function valid(items: Mask[]) {
  return (
    items.length <= maxMasks &&
    new Set(items.map((m) => m.id)).size === items.length &&
    items.every(
      ({ x, y, w, h, id, prompt }) =>
        id && prompt.length <= maxPrompt && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1 && y + h <= 1,
    )
  );
}

/** Visible part of the *actual* page. Keyboard creation and zooming should
 * work even when the user has panned to a small corner of a portrait PDF. */
export function visible(sheet: Bounds, viewport: Bounds) {
  return between(
    point(sheet, { x: viewport.left, y: viewport.top }),
    point(sheet, { x: viewport.left + viewport.width, y: viewport.top + viewport.height }),
  );
}
export function freeSpot(items: Mask[], view: Rect) {
  for (const size of [1, 0.6]) {
    const w = view.w * 0.32 * size,
      h = view.h * 0.16 * size;
    const steps = [0.5, 0.25, 0.75, 0.05, 0.95];
    for (const y of steps)
      for (const x of steps) {
        const candidate = {
          x: clamp(view.x + (view.w - w) * x, 0, 1 - w),
          y: clamp(view.y + (view.h - h) * y, 0, 1 - h),
          w,
          h,
        };
        if (!blocked(items, candidate)) return candidate;
      }
  }
}

export function nudge(r: Rect, key: string, size: boolean, sheet: Bounds): Rect | undefined {
  const dx = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  const dy = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
  if (!dx && !dy) return;
  const xStep = 3 / sheet.width,
    yStep = 3 / sheet.height;
  if (!size) return move(r, dx * xStep, dy * yStep);
  const { x, y } = r;
  return {
    x,
    y,
    w: clamp(r.w + dx * xStep, Math.min(r.w, 2 * xStep), 1 - x),
    h: clamp(r.h + dy * yStep, Math.min(r.h, 2 * yStep), 1 - y),
  };
}
