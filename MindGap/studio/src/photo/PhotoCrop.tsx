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
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Btn, ErrorLine, useLayer } from '../ui/common.tsx';
import { close } from '../core/navigation.ts';
import { Frame } from './Frame.tsx';
import { frame, rotate, type Ratio, type Size } from './geometry.ts';
import type { Reply, Request } from './decode.ts';
import './photo.css';

type Props = { file: Blob; onUse: (result: File) => void | Promise<void> };
type Source = { image: ImageBitmap; size: Size };
type Result = { photo: Blob; size: Size; url: string };
const initial = { ratio: 'auto' as Ratio, enhance: false };

export function PhotoCrop({ file, onUse }: Props) {
  const id = useLayer();
  const worker = useRef<Worker | null>(null);
  const [source, setSource] = useState<Source>();
  const [turn, setTurn] = useState(0);
  const [points, setPoints] = useState(() => frame());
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
    setPoints(frame());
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
      setMessage('此设备无法打开框选工具，仍可保留原图。');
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
          setSource(data);
        } else {
          setReady(false);
          setPreview({ ...data, url: URL.createObjectURL(data.photo) });
        }
      };
      current.postMessage({ kind: 'open', file } satisfies Request);
    } catch {
      fail();
    }
    return () => {
      current?.terminate();
      worker.current = null;
      bitmap?.close();
    };
  }, [file]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );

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
      await onUse(new File([photo], name, { type: photo.type }));
      if (id) close(id);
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
            <Btn onClick={() => id && close(id)}>返回原图</Btn>
          </>
        ) : (
          <>
            <LoaderCircle size={22} className="spin" />
            正在读取照片…
          </>
        )}
      </div>
    );

  return (
    <div className="pc-sheet">
      {!preview ? (
        <>
          <div className="pc-tools" role="group" aria-label="调整选框">
            <Btn
              small
              icon={Crop}
              disabled={busy}
              tone={drawing ? 'soft' : 'outline'}
              aria-pressed={drawing}
              onClick={() => {
                setDrawing(!drawing);
                setMessage('');
              }}
            >
              重画
            </Btn>
            <Btn
              small
              icon={Expand}
              disabled={busy}
              onClick={() => {
                setDrawing(false);
                setPoints(frame(0));
                setMessage('');
              }}
            >
              全图
            </Btn>
            <Btn
              small
              icon={RotateCw}
              disabled={busy}
              onClick={() => {
                setPoints(rotate(points));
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
              update={setPoints}
              finish={(error) => {
                setDrawing(!!error);
                setMessage(error ?? '');
              }}
            />
          </div>
          <div className="pc-tip" role="status">
            {drawing
              ? '在照片上沿对角线拖出新选框，松手后微调四角。'
              : '拖动四角对准板面边缘，拖动框内可整体移动。'}
          </div>
          <ErrorLine message={message} />
          <div className="between pc-actions">
            <Btn tone="quiet" onClick={() => id && close(id)}>
              取消
            </Btn>
            <Btn tone="accent" spin={busy} onClick={() => render()}>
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
