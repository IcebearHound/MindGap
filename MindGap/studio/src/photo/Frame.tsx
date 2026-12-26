import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  clamp,
  drag,
  map,
  oriented,
  project,
  rectangle,
  valid,
  type Point,
  type Quad,
  type Size,
} from './geometry.ts';

type Props = {
  image: ImageBitmap;
  size: Size;
  points: Quad;
  turn: number;
  drawing: boolean;
  update: (points: Quad) => void;
  finish: (message?: string) => void;
};
type Gesture = { id: number; start: Point; initial: Quad; corner: number };
const labels = ['左上角', '右上角', '右下角', '左下角'];

function Guides({ points }: { points: Quad }) {
  const m = project(points);
  const xy = ({ x, y }: Point) => 100 * x + ' ' + 100 * y;
  const border = points.map(xy).join('L');
  const guides = [1 / 3, 2 / 3]
    .map(
      (k) =>
        'M' + xy(map(m, 0, k)) + 'L' + xy(map(m, 1, k)) + 'M' + xy(map(m, k, 0)) + 'L' + xy(map(m, k, 1)),
    )
    .join('');
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path fill="#0c122d" opacity=".58" fillRule="evenodd" d={'M0 0H100V100H0ZM' + border + 'Z'} />
      <path
        d={guides}
        fill="none"
        stroke="white"
        opacity=".67"
        vectorEffect="non-scaling-stroke"
        strokeDasharray="5 5"
      />
      <path
        d={'M' + border + 'Z'}
        fill="none"
        stroke="#191d3c"
        strokeWidth="4"
        opacity=".44"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={'M' + border + 'Z'}
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
const inside = (q: Quad, p: Point) =>
  q.every((a, i) => {
    const b = q[(i + 1) % 4];
    return (b.x - a.x) * (p.y - a.y) >= (b.y - a.y) * (p.x - a.x);
  });
function position(e: PointerEvent<HTMLDivElement>) {
  const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
  return { x: (e.clientX - left) / width, y: (e.clientY - top) / height };
}

export function Frame({ image, size, turn, points, drawing, update, finish }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null),
    lens = useRef<HTMLCanvasElement>(null);
  const action = useRef<Gesture | null>(null);
  const [held, hold] = useState(-1);
  const active = points[held];
  const view = oriented(size, turn);
  useLayoutEffect(() => {
    const paper = canvas.current!;
    const dims = oriented(image, turn);
    paper.width = dims.width;
    paper.height = dims.height;
    const c = paper.getContext('2d')!;
    c.translate(paper.width / 2, paper.height / 2);
    c.rotate((turn * Math.PI) / 2);
    c.drawImage(image, -image.width / 2, -image.height / 2);
    return () => {
      paper.width = paper.height = 1;
    };
  }, [image, turn]);
  useLayoutEffect(() => {
    if (!active || !lens.current || !canvas.current) return;
    const c = lens.current.getContext('2d')!;
    const src = canvas.current;
    const scale = (192 * src.getBoundingClientRect().width) / (30 * src.width);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#20243a';
    c.fillRect(0, 0, 192, 192);
    c.translate(96, 96);
    c.scale(scale, scale);
    c.drawImage(src, -active.x * src.width, -active.y * src.height);
  }, [active]);
  function start(e: PointerEvent<HTMLDivElement>) {
    if (action.current || !e.isPrimary || e.button !== 0) return;
    const p = position(e),
      bounds = e.currentTarget.getBoundingClientRect();
    let corner = -1,
      distance = 30;
    if (!drawing) {
      points.forEach((q, i) => {
        const delta = Math.hypot((q.x - p.x) * bounds.width, (q.y - p.y) * bounds.height);
        if (delta < distance) {
          corner = i;
          distance = delta;
        }
      });
      if (corner < 0 && !inside(points, p)) return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    action.current = { id: e.pointerId, initial: points, start: p, corner };
    hold(corner);
  }
  function move(e: PointerEvent<HTMLDivElement>, done = false) {
    const a = action.current;
    if (!a || e.pointerId !== a.id) return;
    const p = position(e);
    let message: string | undefined;
    if (drawing) {
      const q = rectangle(a.start, { x: clamp(p.x), y: clamp(p.y) });
      if (valid(q, view)) update(q);
      else if (done) {
        update(a.initial);
        message = '选区太小，请拖出更大的矩形。';
      }
    } else update(drag(a.initial, a.corner, p.x - a.start.x, p.y - a.start.y, view));
    if (done) {
      hold(-1);
      action.current = null;
      finish(message);
    }
  }
  function cancel(e: PointerEvent<HTMLDivElement>) {
    if (action.current?.id !== e.pointerId) return;
    update(action.current.initial);
    action.current = null;
    hold(-1);
  }
  function nudge(e: KeyboardEvent<HTMLButtonElement>, corner: number) {
    const step = e.shiftKey ? 10 : 1;
    const x = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const y = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!x && !y) return;
    e.preventDefault();
    update(drag(points, corner, (x * step) / view.width, (y * step) / view.height, view));
  }
  return (
    <div className="pc-stage">
      <div
        className={'pc-image' + (drawing ? ' drawing' : '')}
        style={{ '--photo-aspect': view.width / view.height } as CSSProperties}
        onPointerDown={start}
        onPointerMove={(e) => move(e)}
        onPointerUp={(e) => move(e, true)}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        role="group"
        aria-label="框选照片区域"
      >
        <canvas ref={canvas} aria-label="原照片" />
        <Guides points={points} />
        {points.map((p, i) => (
          <button
            type="button"
            key={i}
            disabled={drawing}
            className={'pc-point' + (held === i ? ' held' : '')}
            style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }}
            aria-label={labels[i]}
            title={labels[i] + ' · 拖动或用方向键微调'}
            onKeyDown={(e) => nudge(e, i)}
          >
            <i />
          </button>
        ))}
      </div>
      {active && (
        <div className="pc-lens" style={active.x > 0.5 ? { left: 10 } : { right: 10 }} aria-hidden="true">
          <canvas width={192} height={192} ref={lens} />
          <svg viewBox="0 0 96 96">
            <path d="M23 48h19m12 0h19M48 23v19m0 12v19" stroke="#25214d" strokeWidth="3" />
            <path d="M23 48h19m12 0h19M48 23v19m0 12v19" stroke="white" strokeWidth="1.5" />
            <circle cx="48" cy="48" r="2.5" fill="#8c75ff" stroke="#fff" />
          </svg>
        </div>
      )}
    </div>
  );
}
