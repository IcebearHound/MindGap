export type Tool = 'pen' | 'marker' | 'eraser' | 'hand';
export type Brush = { kind: Exclude<Tool, 'hand'>; color: string; width: number };
type Point = { x: number; y: number; pressure: number };
type Stroke = Brush & { points: Point[] };
type Entry = Stroke | 'clear';
type Box = { left: number; top: number; width: number; height: number };
type Size = { width: number; height: number };
const clamp = (n: number) => Math.max(0, Math.min(1, n));

// The event is relative to the full paper, never to the scroll viewport.
export function project(rect: Box, size: Size, x: number, y: number, pressure = 0.5): Point {
  return {
    x: clamp((x - rect.left) / rect.width) * size.width,
    y: clamp((y - rect.top) / rect.height) * size.height,
    pressure: clamp(pressure),
  };
}

function setup(ctx: CanvasRenderingContext2D, s: Stroke) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = s.kind === 'marker' ? 0.42 : 1;
  ctx.globalCompositeOperation = s.kind === 'eraser' ? 'destination-out' : 'source-over';
  ctx.strokeStyle = ctx.fillStyle = s.color;
}
function widthAt(s: Stroke, p: Point) {
  return s.width * (s.kind === 'pen' ? 0.45 + p.pressure * 1.1 : 1);
}
function dot(ctx: CanvasRenderingContext2D, s: Stroke, p: Point) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, widthAt(s, p) / 2, 0, 2 * Math.PI);
  ctx.fill();
}
function line(ctx: CanvasRenderingContext2D, s: Stroke, start: number) {
  setup(ctx, s);
  const points = s.points;
  if (s.kind === 'marker') {
    // Stroke the whole path once so a single pass has even translucency.
    if (points.length === 1) {
      dot(ctx, s, points[0]);
      return;
    }
    ctx.lineWidth = s.width;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
    return;
  }
  if (start === 0) dot(ctx, s, points[0]);
  for (let i = Math.max(1, start); i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    ctx.lineWidth = (widthAt(s, a) + widthAt(s, b)) / 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

export class Marks {
  private ctx: CanvasRenderingContext2D;
  private entries: Entry[] = [];
  private cursor = 0;
  private pending?: Stroke;
  private scratch?: HTMLCanvasElement;
  private markFrame = 0;
  private points = 0;
  constructor(layer: HTMLCanvasElement) {
    const ctx = layer.getContext('2d');
    if (!ctx) throw Error('无法创建画布，请重试。');
    this.ctx = ctx;
  }
  get state() {
    return {
      undo: this.cursor > 0,
      redo: this.cursor < this.entries.length,
      drawn: this.cursor > 0 && this.entries[this.cursor - 1] !== 'clear',
    };
  }
  get active() {
    return !!this.pending;
  }
  get full() {
    return this.points + (this.pending?.points.length ?? 0) >= 240000 || this.cursor >= 5000;
  }
  begin(brush: Brush, p: Point) {
    if (this.pending || this.full || (brush.kind === 'eraser' && !this.state.drawn)) return false;
    if (brush.kind === 'marker') {
      this.scratch = document.createElement('canvas');
      this.scratch.width = this.ctx.canvas.width;
      this.scratch.height = this.ctx.canvas.height;
      this.scratch.getContext('2d')!.drawImage(this.ctx.canvas, 0, 0);
    }
    this.pending = { ...brush, points: [p] };
    line(this.ctx, this.pending, 0);
    return true;
  }
  private refreshMarker() {
    if (!this.pending || !this.scratch) return;
    cancelAnimationFrame(this.markFrame);
    this.markFrame = 0;
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'copy';
    ctx.globalAlpha = 1;
    ctx.drawImage(this.scratch, 0, 0);
    line(ctx, this.pending, 0);
  }
  append(data: Point[]) {
    const s = this.pending;
    if (!s) return;
    const first = s.points.length;
    for (const p of data) {
      if (this.full) break;
      const prev = s.points.at(-1)!;
      if (Math.abs(prev.x - p.x) + Math.abs(prev.y - p.y) < 0.55) continue;
      s.points.push(p);
    }
    if (s.points.length === first) return;
    if (s.kind !== 'marker') line(this.ctx, s, first);
    else if (!this.markFrame) this.markFrame = requestAnimationFrame(() => this.refreshMarker());
  }
  end(keep = true) {
    if (!this.pending) return;
    if (this.scratch) {
      this.refreshMarker();
      this.scratch.width = this.scratch.height = 0;
      this.scratch = undefined;
    }
    if (keep) this.push(this.pending);
    else this.replay();
    this.pending = undefined;
  }
  private push(entry: Entry) {
    this.entries.length = this.cursor;
    this.entries.push(entry);
    this.cursor++;
    if (entry !== 'clear') this.points += entry.points.length;
  }
  private replay() {
    const c = this.ctx;
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    let i = this.cursor;
    while (i > 0 && this.entries[i - 1] !== 'clear') i--;
    for (; i < this.cursor; i++) {
      const s = this.entries[i];
      if (s !== 'clear') line(c, s, 0);
    }
  }
  edit(op: 'clear' | 'undo' | 'redo') {
    if (this.pending) return;
    if (op === 'clear' && this.state.drawn) this.push('clear');
    if (op === 'undo' && this.state.undo) {
      const s = this.entries[--this.cursor];
      if (s !== 'clear') this.points -= s.points.length;
    }
    if (op === 'redo' && this.state.redo) {
      const s = this.entries[this.cursor++];
      if (s !== 'clear') this.points += s.points.length;
    }
    this.replay();
  }
  hasInk() {
    // An erased last mark must not silently turn into an unannotated copy
    // of a private slide. Read the transparent ink only, in small strips.
    const { width, height } = this.ctx.canvas;
    for (let y = 0; y < height; y += 96) {
      const pixels = this.ctx.getImageData(0, y, width, Math.min(height - y, 96)).data;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) return true;
    }
    return false;
  }
  dispose() {
    cancelAnimationFrame(this.markFrame);
    if (this.scratch) this.scratch.width = this.scratch.height = 0;
    this.entries.length = 0;
    this.pending = undefined;
  }
}
