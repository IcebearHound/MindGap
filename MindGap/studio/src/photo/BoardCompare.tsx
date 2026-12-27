import { useLayoutEffect, useRef, useState } from 'react';
import { LoaderCircle, ZoomIn, ZoomOut } from 'lucide-react';
import { sheet } from '../core/navigation.ts';
import { Btn, Segments } from '../ui/common.tsx';
import type { Quad } from './geometry.ts';
import { PhotoPreview } from './Preview.tsx';

type Selection = { original: Blob; points: Quad };
type Inspection = { photo: Blob; selection?: Selection; originalFirst?: boolean };

// Inspect the exact saved / proposed corners. This sheet deliberately has
// no callback to the editor: looking at the source must not change the
// chosen photo, interrupt recognition or undo a high-confidence page pin.
export function inspectBoard(photo: Blob, selection?: Selection, originalFirst?: boolean) {
  sheet(
    selection ? '核对取景' : '查看照片',
    <BoardCompare photo={photo} selection={selection} originalFirst={originalFirst} />,
    'xl',
  );
}

function BoardCompare({ photo, selection, originalFirst }: Inspection) {
  const [source, select] = useState(!!originalFirst);
  const [width, zoom] = useState(0);
  const [reserve, setReserve] = useState(0);
  const [visible, ready] = useState<boolean>();
  const windowRef = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const mask = source && selection && selection.points.map(({ x, y }) => `${x * 1000},${y * 1000}`).join(' ');
  useLayoutEffect(() => {
    const view = windowRef.current;
    if (!view) return;
    view.scrollLeft = width ? (view.scrollWidth - view.clientWidth) / 2 : 0;
    view.scrollTop = width ? (view.scrollHeight - view.clientHeight) / 2 : 0;
  }, [width, source]);
  return (
    <div className="board-compare">
      <div className="board-compare-controls">
        {selection && (
          <Segments
            label="核对取景"
            value={source ? 'source' : 'board'}
            options={[
              { id: 'board', label: '校正后' },
              { id: 'source', label: '原图选区' },
            ]}
            onChange={(id) => {
              const next = id === 'source';
              if (next !== source) {
                // Hold the inspected photo's space during decode. A mask
                // belongs to just one bitmap, never to a loading placeholder.
                if (!width) setReserve(windowRef.current?.clientHeight ?? 0);
                ready(undefined);
                select(next);
              }
              zoom(0);
            }}
          />
        )}
        <Btn
          small
          tone="quiet"
          disabled={!visible}
          icon={width ? ZoomOut : ZoomIn}
          onClick={() => {
            if (!width) setReserve(windowRef.current?.clientHeight ?? 0);
            zoom(width ? 0 : (picture.current?.clientWidth ?? 0) * 2);
          }}
        >
          {width ? '适应' : '放大'}
        </Btn>
      </div>
      <div
        className="board-compare-window"
        ref={windowRef}
        aria-busy={visible === undefined}
        style={reserve ? { minHeight: 'min(var(--picture-limit), ' + reserve + 'px)' } : undefined}
        tabIndex={width ? 0 : undefined}
        role="region"
        aria-label="照片细节"
        onPointerDown={(e) => {
          if (!width || e.pointerType !== 'mouse' || e.button !== 0) return;
          // Touch scrolling stays native. Mouse users can drag the enlarged
          // photo instead of hunting for a horizontal scrollbar.
          e.preventDefault();
          const view = e.currentTarget;
          view.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX + view.scrollLeft, y: e.clientY + view.scrollTop };
        }}
        onPointerMove={(e) => {
          const start = drag.current;
          if (start?.id !== e.pointerId) return;
          e.currentTarget.scrollLeft = start.x - e.clientX;
          e.currentTarget.scrollTop = start.y - e.clientY;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        {visible === undefined && (
          <span className="board-reading" role="status">
            <LoaderCircle size={21} className="spin" />
            {source ? '正在读取原图…' : '正在读取照片…'}
          </span>
        )}
        <div
          className={'board-compare-image' + (width ? ' zoomed' : '')}
          ref={picture}
          style={width ? { width } : undefined}
        >
          <PhotoPreview
            key={source ? 'source' : 'photo'}
            file={source && selection ? selection.original : photo}
            onReady={ready}
            alt={mask ? '框线内为选中的板面' : selection ? '校正后的板面' : '课堂照片'}
          />
          {visible && mask && (
            <svg className="board-mask" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
              <path fillRule="evenodd" fill="#080f23a6" d={`M0 0H1000V1000H0Z M${mask}Z`} />
              <polygon
                points={mask}
                fill="none"
                stroke="#0d2a3e"
                strokeWidth="4"
                vectorEffect="non-scaling-stroke"
              />
              <polygon
                points={mask}
                fill="none"
                stroke="#78f4d5"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
        </div>
      </div>
      {selection && <small className="sub">仅供核对，切换视图不会更改保存范围。</small>}
    </div>
  );
}
