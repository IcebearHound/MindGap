import { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Eye,
  Hand,
  Minus,
  Plus,
  RotateCcw,
  Scan,
  SquareDashed,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Btn, IconBtn } from '../ui/common.tsx';
import { blocked, valid, maxMasks, maxPrompt, type Mask, type Rect } from './geometry.ts';
import { Paper, type PaperControls, type Tool } from './Paper.tsx';
import './occlusion.css';

export type OcclusionProps = {
  file: File;
  /** Zero-based index, including across all groups of a .lens file. */
  page: number;
  initial: Mask[];
  start: 'edit' | 'review';
  onSave: (items: Mask[]) => void;
  onRecall?: (prompt: string, selected: Mask) => void;
};

type Snapshot = { items: Mask[]; active?: string };
export function Occlusion(props: OcclusionProps) {
  const { file, page, initial } = props;
  if (!valid(initial))
    return (
      <div className="oc-error" role="alert">
        区域数据无效，请检查是否对应这份原稿。
      </div>
    );
  return <Session key={[file.name, file.lastModified, file.size, page].join('/')} {...props} />;
}

function Session({ file, page, initial, start, onSave, onRecall }: OcclusionProps) {
  const paper = useRef<PaperControls>(null);
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState(initial);
  const [tool, setTool] = useState<Tool>(initial.length ? start : 'edit');
  const [selected, setSelected] = useState<string | undefined>(initial[0]?.id);
  const [zoom, setZoom] = useState(1);
  const [open, setOpen] = useState(new Set<string>());
  const [notice, setNotice] = useState('');
  const history = useRef<Snapshot[]>([]);
  const editing = useRef<string | undefined>(undefined);
  const active = items.find((m) => m.id === selected) ?? items[0];
  const index = items.indexOf(active);
  const progress = items.length && open.size / items.length;
  const review = tool === 'review';
  const shown = !!active && open.has(active.id);
  const atLimit = items.length >= maxMasks;
  const complete = items.length > 0 && open.size === items.length;

  function select(id: string, reveal = false) {
    setNotice('');
    setSelected(id);
    if (reveal)
      setOpen((old) => {
        const next = new Set(old);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
  }
  function jump(offset: number, focus = false) {
    const m = items[(index + offset + items.length) % items.length];
    select(m.id);
    if (focus) paper.current?.focus(m.id);
  }
  function commit(next: Mask[], id?: string, typing = false, undo = false) {
    try {
      onSave(next);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : '区域未能保存，请重试。');
      return;
    }
    if (undo) history.current.pop();
    else if (!typing || editing.current !== id) {
      history.current.push({ items, active: active?.id });
      if (history.current.length > 40) history.current.shift();
    }
    editing.current = typing ? id : undefined;
    setNotice('');
    setItems(next);
    setSelected(id);
  }
  function put(box: Rect, id?: string) {
    if (!id && atLimit) {
      setNotice('每页最多可以遮住 ' + maxMasks + ' 处。');
      return;
    }
    if (blocked(items, box, id)) {
      setNotice('区域不能重叠，请在旁边框选。');
      return;
    }
    if (id) {
      const old = items.find((m) => m.id === id);
      if (!old || (old.x === box.x && old.y === box.y && old.w === box.w && old.h === box.h)) return;
      commit(
        items.map((m) => (m.id === id ? { ...m, ...box } : m)),
        id,
      );
    } else {
      const item = { ...box, id: crypto.randomUUID(), prompt: '' };
      commit([...items, item], item.id);
      setTool('edit');
      requestAnimationFrame(() => paper.current?.focus(item.id));
    }
  }
  function remove(id: string) {
    const at = items.findIndex((m) => m.id === id);
    const rest = items.filter((m) => m.id !== id);
    commit(rest, rest[Math.min(at, rest.length - 1)]?.id);
  }
  function undo() {
    const prev = history.current.at(-1);
    if (prev) commit(prev.items, prev.active, false, true);
  }
  function begin() {
    setNotice('');
    setTool('review');
    setSelected(items[0].id);
    setOpen(new Set());
    requestAnimationFrame(() => paper.current?.focus(items[0].id));
  }
  function advance() {
    if (!shown) {
      select(active.id, true);
      return;
    }
    if (complete) {
      begin();
      return;
    }
    const rest = [...items.slice(index + 1), ...items.slice(0, index)];
    const next = rest.find((m) => !open.has(m.id));
    if (next) select(next.id);
  }
  function recall() {
    try {
      onRecall?.(
        active.prompt.trim() || '第 ' + (page + 1) + ' 页第 ' + (index + 1) + ' 处遮住的内容是什么？',
        active,
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : '操作未完成，请重试。');
    }
  }
  const nav = active && (
    <div className="oc-nav" role="group" aria-label="切换区域">
      {items.length > 1 && <IconBtn icon={ChevronLeft} label="选择上一处" onClick={() => jump(-1)} />}
      <button
        type="button"
        aria-label={'定位到第 ' + (index + 1) + ' 处'}
        onClick={() => paper.current?.focus(active.id)}
      >
        {items.length > 1 ? (
          <>
            {index + 1}
            <span> / {items.length}</span>
          </>
        ) : (
          <>第 1 处</>
        )}
      </button>
      {items.length > 1 && <IconBtn icon={ChevronRight} label="选择下一处" onClick={() => jump(1)} />}
    </div>
  );

  return (
    <section
      className="oc-studio"
      aria-label={'第 ' + (page + 1) + ' 页局部挖空'}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !review && !e.shiftKey) {
          e.preventDefault();
          undo();
        } else if (review && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey) {
          e.preventDefault();
          jump(e.key === 'ArrowLeft' ? -1 : 1, (e.target as HTMLElement).hasAttribute('data-mask'));
        }
      }}
    >
      {ready && (
        <div className="oc-tools">
          {review ? (
            <>
              <Btn
                tone="quiet"
                onClick={() => {
                  setTool('edit');
                  setNotice('');
                }}
                icon={ArrowLeft}
              >
                编辑
              </Btn>
              <div className="oc-progress" role="status">
                <span>
                  已翻开 {open.size} / {items.length}
                </span>
                <div>
                  <i style={{ width: progress * 100 + '%' }} />
                </div>
              </div>
            </>
          ) : (
            <div className="oc-modes" role="group" aria-label="编辑工具">
              <button
                type="button"
                aria-label="框选区域"
                aria-pressed={tool === 'edit'}
                onClick={() => setTool('edit')}
                title="框选区域"
              >
                <SquareDashed size={17} />
                <span>框选</span>
              </button>
              <button
                type="button"
                aria-label="移动页面"
                aria-pressed={tool === 'pan'}
                onClick={() => setTool('pan')}
                title="移动页面"
              >
                <Hand size={17} />
                <span>移页</span>
              </button>
            </div>
          )}
          <div className="oc-zoom" role="group" aria-label="页面缩放">
            <IconBtn
              icon={Minus}
              label="缩小"
              size={17}
              disabled={zoom <= 1}
              onClick={() => paper.current?.zoom(zoom - 0.5)}
            />
            <button
              type="button"
              aria-label="还原页面缩放"
              title="还原页面缩放"
              onClick={() => paper.current?.zoom(1)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <IconBtn
              icon={Plus}
              label="放大"
              size={17}
              disabled={zoom >= 5}
              onClick={() => paper.current?.zoom(zoom + 0.5)}
            />
          </div>
          {!review && (
            <Btn tone="accent" icon={Eye} onClick={begin} disabled={!items.length}>
              开始复习
            </Btn>
          )}
        </div>
      )}
      <Paper
        ref={paper}
        file={file}
        page={page}
        items={items}
        active={active?.id}
        tool={tool}
        open={open}
        onReady={() => setReady(true)}
        onSelect={select}
        onPut={put}
        onNotice={setNotice}
        onRemove={remove}
        onScale={setZoom}
      />
      {ready &&
        (review ? (
          <div className="oc-question">
            {nav}
            <p aria-live="polite">{active.prompt.trim() || '回想第 ' + (index + 1) + ' 处遮住的内容。'}</p>
            <div className="oc-controls">
              {shown && onRecall && (
                <Btn icon={BookmarkPlus} tone="soft" onClick={recall}>
                  加入复习
                </Btn>
              )}
              <Btn tone="accent" icon={shown ? (complete ? RotateCcw : ArrowRight) : Eye} onClick={advance}>
                {shown ? (complete ? '再来一轮' : '下一处') : '翻开核对'}
              </Btn>
            </div>
          </div>
        ) : (
          <>
            <div className="oc-editbar">
              {active ? (
                <>
                  {nav}
                  <input
                    type="text"
                    className="oc-prompt"
                    maxLength={maxPrompt}
                    aria-label={'第 ' + (index + 1) + ' 处的回忆提示'}
                    placeholder="写个回忆提示，例如：斜率怎么算？"
                    value={active.prompt}
                    onBlur={() => {
                      editing.current = undefined;
                    }}
                    onChange={(e) =>
                      commit(
                        items.map((m) => (m === active ? { ...m, prompt: e.target.value } : m)),
                        active.id,
                        true,
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) paper.current?.focus(active.id);
                    }}
                  />
                </>
              ) : (
                <p className="oc-invite">
                  <Scan size={20} />
                  {tool === 'edit' ? '拖出一个框，遮住要回忆的内容。' : '拖动原页，找到要遮住的内容。'}
                </p>
              )}
              <div className="oc-controls">
                {active ? (
                  <IconBtn
                    icon={Plus}
                    label="添加区域"
                    disabled={atLimit}
                    className="active"
                    onClick={() => paper.current?.add()}
                  />
                ) : (
                  <Btn icon={Plus} tone="soft" onClick={() => paper.current?.add()}>
                    添加区域
                  </Btn>
                )}
                {(active || history.current.length > 0) && (
                  <IconBtn icon={Undo2} label="撤销" disabled={!history.current.length} onClick={undo} />
                )}
                {active && (
                  <IconBtn
                    icon={Trash2}
                    label="删除当前区域"
                    className="warn"
                    onClick={() => remove(active.id)}
                  />
                )}
              </div>
            </div>
            {active && !notice && (
              <div className="oc-help">
                {tool === 'pan' ? (
                  '拖动原页查看其他位置。切回框选可继续编辑。'
                ) : (
                  <>
                    <span>拖动区域移位，拖四角调整大小。</span>
                    <span>方向键微调，Shift + 方向键缩放。</span>
                    <span>双指缩放或移页。</span>
                  </>
                )}
              </div>
            )}
          </>
        ))}
      {notice && (
        <div role="alert" className="oc-notice">
          {notice}
        </div>
      )}
    </section>
  );
}
