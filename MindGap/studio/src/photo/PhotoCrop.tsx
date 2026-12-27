import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Crop,
  Expand,
  LoaderCircle,
  RotateCcw,
  RotateCw,
  ScanLine,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Btn, ErrorLine, useLayer } from '../ui/common.tsx';
import { close } from '../core/navigation.ts';
import { Frame } from './Frame.tsx';
import { frame, original, rotate, type Quad, type Ratio, type Size } from './geometry.ts';
import { turned } from './tapFrame.ts';
import { suggestFrame } from './autoFrame.ts';
import type { Reply, Request } from './decode.ts';
import './photo.css';

type Props = { file: Blob; start?: Quad | false } & (
  | { boardOnly?: false; onRetake?: never; onUse: (result: File) => void | Promise<void> }
  | { boardOnly: true; onRetake?: () => void; onUse: (result: File, points: Quad) => void | Promise<void> }
);
type Source = { image: ImageBitmap; size: Size; hints: Quad[] };
type Result = { photo: Blob; size: Size; url: string; points?: Quad };
const initial = { ratio: 'auto' as Ratio, enhance: false };

export function PhotoCrop({ file, start, boardOnly, onUse, onRetake }: Props) {
  const id = useLayer();
  const dismiss = () => (onRetake ? onRetake() : id && close(id));
  const worker = useRef<Worker | null>(null);
  const [source, setSource] = useState<Source>();
  const [turn, setTurn] = useState(0);
  const [points, setPoints] = useState(() => frame());
  const [previous, setPrevious] = useState<Quad>();
  const [showHints, setHints] = useState(false);
  const [notice, setNotice] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [message, setMessage] = useState('');
  const [options, setOptions] = useState(initial);
  const [preview, setPreview] = useState<Result>();
  const [zoom, toggleZoom] = useState(false);
  const [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const view = useRef<HTMLDivElement>(null);

  function reset() {
    setHints(false);
    setPoints(frame());
    setPrevious(undefined);
    setNotice('');
    setTurn(0);
    setDrawing(false);
    setOptions(initial);
    setMessage('');
    setPreview(undefined);
    toggleZoom(false);
  }
  useEffect(() => {
    let current: Worker | undefined, bitmap: ImageBitmap | undefined;
    reset();
    setSource(undefined);
    setBusy(false);
    const fail = () => {
      setMessage(boardOnly ? '此设备无法打开框选工具。' : '此设备无法打开框选工具，仍可保留原图。');
      setBusy(false);
      setPreview(undefined);
      setSource(undefined);
      current?.terminate();
    };
    try {
      current = new Worker(new URL('./crop.worker.ts', import.meta.url), { type: 'module' });
      worker.current = current;
      current.onerror = fail;
      current.onmessageerror = fail;
      current.onmessage = ({ data }: MessageEvent<Reply>) => {
        setBusy(false);
        if (data.kind === 'error') {
          setMessage(data.message);
          setPreview(undefined);
        } else if (data.kind === 'opened') {
          bitmap = data.image;
          const suggested = start ?? data.suggestion;
          if (Array.isArray(suggested)) {
            setPrevious(frame());
            setPoints(suggested);
            setNotice(boardOnly ? '拖动四角，避开旁人和无关内容。' : '已自动框选。拖动四角可微调。');
          } else if (data.hints.length) {
            setHints(true);
          } else if (suggested === 'several') {
            setNotice('画面里有多个边框，请手动框选。');
          }
          setSource(data);
        } else if (data.kind === 'result') {
          setReady(false);
          setPreview({ ...data, url: URL.createObjectURL(data.photo) });
        }
      };
      current.postMessage({
        kind: 'open',
        file,
        suggest: start === undefined,
        hints: !start,
      } satisfies Request);
    } catch {
      fail();
    }
    return () => {
      current?.terminate();
      worker.current = null;
      bitmap?.close();
    };
  }, [file, start, boardOnly]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );

  function pick(q: Quad) {
    setPrevious(points);
    setHints(false);
    setPoints(q);
    setDrawing(false);
    setMessage('');
    setNotice(boardOnly ? '请核对框内人物和文字，拖动四角可调整。' : '已选中边框。拖动四角可微调。');
  }
  function locate() {
    if (!source || busy) return;
    setMessage('');
    if (previous) {
      setPoints(previous);
      setPrevious(undefined);
      setDrawing(false);
      setHints(source.hints.length > 0);
      setNotice('已恢复找框前的选区。');
      return;
    }
    try {
      const found = suggestFrame(source.image, turn);
      if (typeof found === 'string' || source.hints.length > 1) {
        const several = found === 'several' || source.hints.length > 1;
        const why = several ? '有多个边框' : '边框不够清晰';
        setDrawing(false);
        setHints(source.hints.length > 0);
        setNotice(why + '，已保留原框。' + (source.hints.length ? '' : '请手动框选。'));
      } else pick(found);
    } catch {
      setNotice('找框失败，已保留原框。请手动框选。');
    }
  }
  function render(next = options) {
    if (!worker.current || busy || saving) return;
    setOptions(next);
    setMessage('');
    setBusy(true);
    toggleZoom(false);
    worker.current.postMessage({ kind: 'render', points, turn, ...next } satisfies Request);
  }
  async function use() {
    if (!preview || !ready || busy || saving) return;
    setSaving(true);
    setMessage('');
    const photo = preview.photo;
    try {
      const name = photo.type === 'image/png' ? '框选照片.png' : '框选照片.jpg';
      const result = new File([photo], name, { type: photo.type });
      if (boardOnly) {
        // Compare against the exact selection rendered by the worker, in
        // the original image's coordinates and upper-left-first order.
        if (!preview.points) throw Error('无法核对选区，请重新框选。');
        const quad = original(preview.points, turn);
        await onUse(result, [...quad.slice(turn), ...quad.slice(0, turn)] as Quad);
      } else await onUse(result);
      // An embedded selection returns to the send preview in the same sheet.
      if (id && !onRetake) close(id);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '未能采用这张照片，请重试。');
    } finally {
      setSaving(false);
    }
  }
  if (!source)
    return (
      <div className="pc-opening">
        {message ? (
          <>
            <ErrorLine message={message} />
            <Btn onClick={dismiss}>{onRetake ? '重新选图' : boardOnly ? '返回' : '返回原图'}</Btn>
          </>
        ) : (
          <>
            <LoaderCircle size={22} className="spin" />
            正在读取照片…
          </>
        )}
      </div>
    );

  // In "only send board", the default inset is a drawing aid, not
  // evidence that the owner selected a safe area of the original.
  const unselected =
    boardOnly &&
    !previous &&
    frame().every((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y) < 1e-6);
  const hints = showHints && !drawing ? source.hints.map((q) => turned(q, turn)) : [];
  return (
    <div className="pc-sheet" data-board-only={boardOnly}>
      {!preview ? (
        <>
          <div className="pc-tools" role="group" aria-label="调整选框">
            <Btn small icon={previous ? Undo2 : ScanLine} tone="soft" disabled={busy} onClick={locate}>
              {previous ? '撤销找框' : '找边框'}
            </Btn>
            <Btn
              small
              icon={Crop}
              disabled={busy}
              tone={drawing ? 'soft' : 'outline'}
              aria-pressed={drawing}
              onClick={() => {
                setDrawing(!drawing);
                setNotice('');
                setMessage('');
              }}
            >
              重画
            </Btn>
            {!boardOnly && (
              <Btn
                small
                icon={Expand}
                disabled={busy}
                onClick={() => {
                  setDrawing(false);
                  setHints(false);
                  setPoints(frame(0));
                  setPrevious(undefined);
                  setNotice('');
                  setMessage('');
                }}
              >
                全图
              </Btn>
            )}
            <Btn
              small
              icon={RotateCw}
              disabled={busy}
              onClick={() => {
                setPoints(rotate(points));
                if (previous) setPrevious(rotate(previous));
                setNotice('');
                setTurn((turn + 1) % 4);
                setDrawing(false);
                setMessage('');
              }}
            >
              旋转
            </Btn>
            <span className="grow" />
            <Btn small icon={RotateCcw} disabled={busy} tone="quiet" onClick={reset}>
              复位
            </Btn>
          </div>
          <div className={busy ? 'pc-loading' : ''}>
            <Frame
              image={source.image}
              size={source.size}
              points={points}
              turn={turn}
              drawing={drawing}
              hints={hints}
              pick={pick}
              update={(next) => {
                setHints(false);
                setNotice('');
                setPoints(next);
              }}
              finish={(error) => {
                if (drawing && !error) setPrevious(undefined);
                setDrawing(!!error);
                setMessage(error ?? '');
              }}
            />
          </div>
          <div className="pc-tip" role="status">
            {hints.length
              ? notice + '点虚线框或编号，也可拖动四角。'
              : notice ||
                (drawing
                  ? '沿对角线拖出选框，松手后可微调四角。'
                  : unselected
                    ? '请拖动四角或重画选框，再预览要发送的板面。'
                    : '拖动四角对准板面，拖动框内可整体移动。')}
          </div>
          <ErrorLine message={message} />
          <div className="between pc-actions">
            <Btn tone="quiet" onClick={dismiss}>
              {onRetake ? '重新选图' : '取消'}
            </Btn>
            <Btn tone="accent" spin={busy} disabled={!!unselected} onClick={() => render()}>
              {busy ? '正在矫正' : '预览矫正'}
              {!busy && <ArrowRight size={17} />}
            </Btn>
          </div>
        </>
      ) : (
        <>
          <div className="pc-settings">
            <label>
              比例
              <select
                aria-label="输出比例"
                value={options.ratio}
                disabled={busy || saving}
                onChange={(e) => render({ ...options, ratio: e.target.value as Ratio })}
              >
                <option value="auto">自动估计</option>
                <option value="screen">16 : 9</option>
                <option value="slide">4 : 3</option>
                <option value="paper">A4 竖版</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={options.enhance}
                disabled={busy || saving}
                onChange={(e) => render({ ...options, enhance: e.target.checked })}
              />
              增强字迹
            </label>
          </div>
          <div
            className={'pc-result' + (zoom ? ' enlarged' : '')}
            style={{ aspectRatio: preview.size.width / preview.size.height }}
            aria-busy={busy}
          >
            <div ref={view} className={'pc-preview' + (zoom ? ' enlarged' : '')}>
              <img
                src={preview.url}
                alt="矫正后预览"
                draggable={false}
                onLoad={() => setReady(true)}
                onError={() => {
                  setPreview(undefined);
                  setMessage('预览失败，请重新框选。');
                }}
              />
            </div>
            {busy && (
              <span className="pc-working" role="status">
                <LoaderCircle size={22} className="spin" />
                正在处理…
              </span>
            )}
          </div>
          <div className="between pc-meta">
            <span className="pc-tip">
              {preview.size.width} × {preview.size.height} 像素
            </span>
            <Btn
              tone="quiet"
              small
              icon={zoom ? ZoomOut : ZoomIn}
              disabled={busy || !ready}
              onClick={() => {
                toggleZoom(!zoom);
                if (!zoom)
                  requestAnimationFrame(() => {
                    const el = view.current;
                    if (el) {
                      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
                      el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
                    }
                  });
              }}
            >
              {zoom ? '适合窗口' : '查看原尺寸'}
            </Btn>
          </div>
          <ErrorLine message={message} />
          <div className="between pc-actions">
            <Btn
              tone="quiet"
              icon={ArrowLeft}
              disabled={busy || saving}
              onClick={() => {
                setPreview(undefined);
                toggleZoom(false);
                setMessage('');
              }}
            >
              继续调整
            </Btn>
            <Btn
              tone="accent"
              icon={Check}
              disabled={busy || !ready}
              spin={saving}
              onClick={() => void use()}
            >
              使用这张
            </Btn>
          </div>
        </>
      )}
    </div>
  );
}
