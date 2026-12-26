import { useLayoutEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  FilePenLine,
  Hand,
  Highlighter,
  LoaderCircle,
  Minus,
  NotebookPen,
  PenLine,
  Plus,
  Redo2,
  ShieldCheck,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { Lesson } from '../core/model.ts';
import { clock } from '../core/time.ts';
import { originalFile } from '../core/vault.ts';
import { close, toast, ui } from '../core/navigation.ts';
import {
  Badge,
  Btn,
  IconBtn,
  Segments,
  ErrorLine,
  confirmAction,
  useDismissGuard,
  useLayer,
} from '../ui/common.tsx';
import { blank, compose, release, snapshot, type Paper } from './paper.ts';
import type { Tool } from './marks.ts';
import { surface } from './surface.ts';
import './ink.css';

const tools = [
  { id: 'pen', label: '钢笔', icon: PenLine },
  { id: 'marker', label: '荧光笔', icon: Highlighter },
  { id: 'eraser', label: '橡皮', icon: Eraser },
  { id: 'hand', label: '移动', icon: Hand },
] as const;
const inks = [
  ['碳黑', '#242347'],
  ['紫色', '#604bde'],
  ['绿色', '#0c927e'],
  ['红色', '#df414e'],
  ['橙色', '#e58029'],
];
const markers = [
  ['明黄', '#ffcf00'],
  ['薄荷绿', '#25d39b'],
  ['天蓝', '#36afff'],
  ['粉红', '#ff6599'],
  ['浅紫', '#a36aff'],
];
type Props = {
  lesson: Lesson;
  place: { page: number; time: number };
  onSave: (file: File, annotated: boolean) => void;
};

export function Sketch({ lesson, place, onSave }: Props) {
  const id = useLayer();
  const pad = useRef<ReturnType<typeof surface> | null>(null);
  const ink = useRef<HTMLCanvasElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const job = useRef<AbortController | null>(null);
  const [paper, setPaper] = useState<Paper>(blank);
  const [tool, setTool] = useState<Tool>('pen');
  const [penOnly, protect] = useState(false);
  const [pen, setPen] = useState(0),
    [marker, setMarker] = useState(0);
  const [sizes, resize] = useState({ pen: 1, marker: 1, eraser: 1, hand: 0 });
  const [state, history] = useState({ undo: false, redo: false, drawn: false });
  const [scale, zoom] = useState(1);
  const [busy, setBusy] = useState<'' | 'page' | 'png'>('');
  const [error, warn] = useState('');
  const hasPage =
    !!lesson.deck && lesson.files.some((f) => f.id === lesson.deck && /\.(pptx|pdf|lens)$/i.test(f.name));
  const palette = tool === 'marker' ? markers : inks;
  const selected = tool === 'marker' ? marker : pen;
  const settings = useRef({ tool, penOnly, size: sizes[tool], color: palette[selected][1], busy: !!busy });
  settings.current = { tool, penOnly, size: sizes[tool], color: palette[selected][1], busy: !!busy };

  useLayoutEffect(() => {
    const board = surface(view.current!, ink.current!, {
      state: history,
      warn,
      scale: zoom,
      settings: () => settings.current,
    });
    pad.current = board;
    return () => {
      board.dispose();
      release(paper);
      pad.current = null;
    };
  }, [paper]);
  useLayoutEffect(() => () => job.current?.abort(), []);
  useLayoutEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        ui().layers.at(-1)?.id !== id ||
        !(e.ctrlKey || e.metaKey) ||
        settings.current.busy
      )
        return;
      const key = e.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        e.preventDefault();
        pad.current?.edit(key === 'y' || e.shiftKey ? 'redo' : 'undo');
      }
    }
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [id]);
  const dirty = () => !!pad.current && (pad.current.marks.active || pad.current.marks.state.undo);
  useLayoutEffect(() => {
    function leaving(e: BeforeUnloadEvent) {
      if (!dirty()) return;
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener('beforeunload', leaving);
    return () => window.removeEventListener('beforeunload', leaving);
  }, []);
  useDismissGuard(
    () => {
      if (busy === 'png') {
        toast('正在保存图片，请稍候。', 'info');
        return false;
      }
      if (!dirty()) return true;
      confirmAction('放弃手写笔记？', '还没保存的笔迹会丢失。', () => close(id), '放弃笔迹');
      return false;
    },
    () => busy === 'png' || dirty(),
  );

  async function changePaper(page: boolean) {
    if (job.current || !pad.current) return;
    warn('');
    if (!page) {
      setPaper(blank);
      setTool('pen');
      return;
    }
    const ctrl = new AbortController();
    job.current = ctrl;
    setBusy('page');
    try {
      const file = await originalFile(lesson, lesson.deck!);
      ctrl.signal.throwIfAborted();
      const next = await snapshot(file, place.page, ctrl.signal);
      if (ctrl.signal.aborted) release(next);
      else {
        setPaper(next);
        setTool('pen');
      }
    } catch (e) {
      if (!ctrl.signal.aborted) warn(e instanceof Error ? e.message : '无法打开课件原页。');
    } finally {
      if (job.current === ctrl) {
        job.current = null;
        setBusy('');
      }
      ctrl.abort();
    }
  }
  function select(page: boolean) {
    if (!!paper.image === page || job.current || pad.current?.marks.active) return;
    if (dirty())
      confirmAction(
        '更换底纸？',
        '底纸的尺寸不同。更换成功后将清空当前笔迹，原课件不变。',
        () => {
          void changePaper(page);
        },
        '更换并清空',
      );
    else void changePaper(page);
  }
  async function save() {
    const drawing = pad.current;
    if (!drawing || job.current || drawing.marks.active) return;
    const ctrl = new AbortController();
    job.current = ctrl;
    setBusy('png');
    warn('');
    try {
      if (!drawing.marks.hasInk()) {
        warn('笔迹已擦除，请先写下内容。');
        return;
      }
      const blob = await compose(paper, ink.current!);
      if (ctrl.signal.aborted) return;
      const prefix = paper.image ? '批注-P' + (place.page + 1) : '手写';
      const file = new File([blob], prefix + '-' + clock(place.time).replaceAll(':', '-') + '.png', {
        type: 'image/png',
      });
      onSave(file, !!paper.image);
      close(id);
    } catch (e) {
      if (!ctrl.signal.aborted) warn(e instanceof Error ? e.message : '图片保存失败，请再试一次。');
    } finally {
      if (job.current === ctrl) {
        job.current = null;
        setBusy('');
      }
    }
  }
  const label = tool === 'eraser' ? '橡皮大小' : '笔迹粗细';
  const size = ['细', '中', '粗'][sizes[tool]];
  const pageNo = 'P' + (place.page + 1);
  return (
    <div className="mgink" aria-busy={!!busy}>
      <div className="mgink-header">
        {hasPage ? (
          <div className="segments" role="group" aria-label="底纸">
            <button type="button" disabled={!!busy} aria-pressed={!paper.image} onClick={() => select(false)}>
              空白纸
            </button>
            <button type="button" disabled={!!busy} aria-pressed={!!paper.image} onClick={() => select(true)}>
              <FilePenLine size={15} />
              批注本页
            </button>
          </div>
        ) : (
          <span className="row sub">
            <NotebookPen size={18} />
            点阵纸
          </span>
        )}
        <Badge tone={lesson.tone}>
          {pageNo} · {clock(place.time)}
        </Badge>
      </div>
      <div className="mgink-tools">
        <Segments<Tool> label="手写工具" value={tool} onChange={setTool} options={tools} />
        <div className="mgink-style">
          {tool === 'hand' ? (
            <span className="sub">放大后拖动纸面</span>
          ) : (
            <>
              {tool !== 'eraser' ? (
                <div className="ink-pens" role="group" aria-label="颜色">
                  {palette.map(([name, color], i) => (
                    <button
                      type="button"
                      key={name}
                      title={name}
                      aria-label={name}
                      aria-pressed={i === selected}
                      style={{ background: color }}
                      onClick={() => (tool === 'marker' ? setMarker(i) : setPen(i))}
                    />
                  ))}
                </div>
              ) : (
                <span className="sub">只擦除笔迹</span>
              )}
              <button
                type="button"
                className="mgink-weight"
                title={label + '：' + size + '，点击切换'}
                aria-label={label + '：' + size + '，点击切换'}
                onClick={() => resize({ ...sizes, [tool]: (sizes[tool] + 1) % 3 })}
              >
                <i style={{ height: [2, 4, 7][sizes[tool]] }} />
                {size}
              </button>
            </>
          )}
        </div>
        <button
          type="button"
          className="mgink-shield"
          title="防误触：开启后手指只移动纸面，使用手写笔落笔"
          aria-pressed={penOnly}
          onClick={() => protect(!penOnly)}
        >
          <ShieldCheck size={17} />
          防误触
        </button>
      </div>
      {penOnly && <small className="sub">防误触已开启，手指只移动纸面，请用手写笔书写。</small>}
      <div ref={view} className="mgink-viewport" data-tool={tool}>
        <div
          className={'mgink-paper' + (paper.image ? '' : ' dotted')}
          style={
            {
              aspectRatio: paper.width + '/' + paper.height,
              '--ink-ratio': paper.width / paper.height,
            } as React.CSSProperties
          }
        >
          {paper.image && <img src={paper.image.src} draggable="false" alt={pageNo + ' 课件原页'} />}
          <canvas
            key={paper.image?.src || 'blank'}
            width={paper.width}
            height={paper.height}
            ref={ink}
            className="ink-canvas"
            aria-label="手写画布"
          />
        </div>
      </div>
      {busy === 'page' && (
        <div role="status" className="mgink-wait">
          <LoaderCircle className="spin" size={18} />
          正在准备 {pageNo}…
          <Btn
            small
            onClick={() => {
              job.current?.abort();
              job.current = null;
              setBusy('');
            }}
          >
            取消
          </Btn>
        </div>
      )}
      <ErrorLine message={error} />
      <div className="mgink-foot">
        <div className="mgink-group">
          <IconBtn
            label="撤销上一笔"
            icon={Undo2}
            disabled={!state.undo || !!busy}
            onClick={() => pad.current?.edit('undo')}
          />
          <IconBtn
            label="重做"
            icon={Redo2}
            disabled={!state.redo || !!busy}
            onClick={() => pad.current?.edit('redo')}
          />
          <IconBtn
            label="清空画布"
            icon={Trash2}
            disabled={!state.drawn || !!busy}
            onClick={() =>
              confirmAction(
                '清空画布？',
                '只清除笔迹，底纸不变。清空后仍可撤销。',
                () => pad.current?.edit('clear'),
                '清空',
              )
            }
          />
        </div>
        <div className="mgink-group">
          <IconBtn
            size={17}
            label="缩小画布"
            icon={Minus}
            disabled={scale <= 1}
            onClick={() => pad.current?.zoom(1 / 1.4)}
          />
          <button
            type="button"
            className="mgink-zoom"
            title="还原缩放"
            aria-label="还原缩放"
            onClick={() => pad.current?.reset()}
          >
            {Math.round(scale * 100)}%
          </button>
          <IconBtn
            size={17}
            label="放大画布"
            icon={Plus}
            disabled={scale >= 5}
            onClick={() => pad.current?.zoom(1.4)}
          />
        </div>
        <Btn
          icon={Check}
          tone="accent"
          spin={busy === 'png'}
          onClick={save}
          disabled={!state.drawn || !!busy}
        >
          保存笔迹
        </Btn>
      </div>
    </div>
  );
}
