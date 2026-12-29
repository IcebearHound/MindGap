import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type ButtonHTMLAttributes,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Database,
  FunctionSquare,
  GitFork,
  Info,
  LoaderCircle,
  StickyNote,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { close, requestClose, sheet, toast, ui, useUI, work } from '../core/navigation.ts';
import type { Lesson, Tone } from '../core/model.ts';

export type IconType = LucideIcon;
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: IconType;
  tone?: 'accent' | 'quiet' | 'soft' | 'outline' | 'warning' | 'glass' | 'inverted';
  spin?: boolean;
  small?: boolean;
};
export function Btn({
  icon: Icon,
  tone = 'outline',
  spin = false,
  small = false,
  children,
  className = '',
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || spin}
      className={`btn btn-${tone} ${small ? 'small' : ''} ${className}`}
    >
      {spin ? <LoaderCircle className="spin" size={17} /> : Icon ? <Icon size={small ? 16 : 18} /> : null}
      {children}
    </button>
  );
}
export function IconBtn({
  icon: Icon,
  label,
  className = '',
  size = 19,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  icon: IconType;
  label: string;
  size?: number;
}) {
  return (
    <button type="button" aria-label={label} title={label} {...props} className={'ico-btn ' + className}>
      <Icon size={size} />
    </button>
  );
}
export function Badge({
  children,
  tone = 'iris',
  icon: Icon,
  className = '',
}: {
  children: ReactNode;
  tone?: Tone | 'gray';
  icon?: IconType;
  className?: string;
}) {
  return (
    <span className={'badge tone-' + tone + ' ' + className}>
      {Icon && <Icon size={13} />}
      {children}
    </span>
  );
}
export function CourseIcon({
  lesson,
  size = 43,
}: {
  lesson: Pick<Lesson, 'tone' | 'sample' | 'course'>;
  size?: number;
}) {
  const Icon =
    lesson.sample === 'sql' || /数据[库表]|SQL/.test(lesson.course)
      ? Database
      : lesson.sample === 'calc' || /数学|代数|微分/.test(lesson.course)
        ? FunctionSquare
        : lesson.sample === 'search' || /结构|算法/.test(lesson.course)
          ? GitFork
          : BookOpen;
  return (
    <span className={'course-icon tone-' + lesson.tone} style={{ '--sz': size + 'px' } as CSSProperties}>
      <Icon size={Math.ceil(size * 0.5)} />
    </span>
  );
}
export function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" aria-hidden="true">
      {name ? (
        <b>{Array.from(name)[0]}</b>
      ) : (
        <svg viewBox="0 0 44 44" fill="none">
          <path d="M6 45c1-13 8-18 16-18s16 5 17 18" fill="#5645c7" />
          <path d="M9 21C8 9 17 6 25 7s12 8 11 16c-1 6-6 10-13 10-8 1-14-5-14-12" fill="#fff9ee" />
          <path
            d="M9 23C6 11 13 6 20 6c5-2 10 0 10 2 5-1 8 4 6 8-5 3-11 0-14-3-4 5-9 4-13 10Z"
            fill="#332859"
          />
          <path d="M19 21v2m10-2v2m-7 4q2 2 4 0" stroke="#332859" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M12 18c-4 1-5 7-1 10" stroke="#9a80f5" strokeWidth="4" strokeLinecap="round" />
          <path d="M11 19C9 3 32 0 35 16" stroke="#9a80f5" strokeWidth="2.4" />
          <circle cx="16" cy="25" r="2.5" fill="#ffc3aa" />
        </svg>
      )}
    </span>
  );
}
export function PageHeader({
  kicker,
  title,
  sub,
  children,
}: {
  kicker?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        {kicker && <div className="kicker">{kicker}</div>}
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {children && <div className="heading-actions">{children}</div>}
    </header>
  );
}
export function Section({
  title,
  count,
  icon: Icon,
  children,
}: {
  title: ReactNode;
  count?: number;
  icon?: IconType;
  children?: ReactNode;
}) {
  return (
    <div className="section-title">
      <h2>
        {Icon && <Icon size={20} />}
        {title}
        {count != null && <small className="count">{count}</small>}
      </h2>
      {children}
    </div>
  );
}
export function More({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className="more" type="button" onClick={onClick}>
      {children}
      <ChevronRight size={15} />
    </button>
  );
}
export function Empty({
  title,
  detail,
  icon: Icon = StickyNote,
  children,
}: {
  title: string;
  detail?: string;
  icon?: IconType;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={25} />
      </span>
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {children}
    </div>
  );
}
export function Field({
  label,
  hint,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={'field ' + className}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Toggle({
  checked,
  onChange,
  title,
  sub,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  sub?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="toggle">
      <span>
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
        disabled={disabled}
      />
      <i />
    </label>
  );
}
export function Segments<T extends string>({
  value,
  onChange,
  options,
  label,
  className = '',
}: {
  value: T;
  onChange: (t: T) => void;
  options: readonly (T | { id: T; label: string; icon?: IconType })[];
  label: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={'segments ' + className}>
      {options.map((it) => {
        const item = typeof it === 'string' ? { id: it, label: it, icon: undefined } : it;
        const Icon = item.icon;
        return (
          <button
            type="button"
            aria-pressed={value === item.id}
            key={item.id}
            onClick={() => onChange(item.id)}
          >
            {Icon && <Icon size={16} />}
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
export function Row({
  title,
  sub,
  icon: Icon,
  lead,
  side,
  onClick,
  className = '',
  active = false,
}: {
  title: ReactNode;
  sub?: ReactNode;
  icon?: IconType;
  lead?: ReactNode;
  side?: ReactNode;
  onClick: () => void;
  className?: string;
  active?: boolean;
}) {
  return (
    <button type="button" className={'item-row ' + (active ? 'selected ' : '') + className} onClick={onClick}>
      {lead ??
        (Icon && (
          <span className="row-icon">
            <Icon size={19} />
          </span>
        ))}
      <span className="item-text">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      {side ?? <ChevronRight size={17} className="dim" />}
    </button>
  );
}
export function ErrorLine({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div className="error-line" role="alert">
      <AlertCircle size={17} />
      <span>{message}</span>
    </div>
  );
}
export function Callout({
  children,
  icon: Icon = Info,
  tone = 'iris',
}: {
  children: ReactNode;
  icon?: IconType;
  tone?: Tone | 'gray';
}) {
  return (
    <div className={'callout tone-' + tone}>
      <Icon size={18} />
      <div>{children}</div>
    </div>
  );
}

const LayerId = createContext('');
export const useLayer = () => useContext(LayerId);
// The title-bar button, Android Back, Escape and backdrop must agree.
export function useDismissGuard(fn: () => boolean, hasWork?: () => boolean) {
  const id = useLayer(),
    latest = useRef(fn);
  const pending = useRef(hasWork);
  pending.current = hasWork;
  latest.current = fn;
  useLayoutEffect(() => {
    if (!id) return;
    const layer = ui().layers.find((l) => l.id === id);
    if (!layer) return;
    const guard = () => latest.current();
    layer.guard = guard;
    layer.dirty = () => pending.current?.() ?? false;
    return () => {
      if (layer.guard === guard) {
        delete layer.guard;
        delete layer.dirty;
      }
    };
  }, [id]);
}
function Layer({ layer, active }: { layer: ReturnType<typeof ui>['layers'][number]; active: boolean }) {
  const root = useRef<HTMLDialogElement>(null);
  const name = useId();
  useEffect(() => {
    const el = root.current!;
    const opener = document.activeElement;
    const parent = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog.sheet[open]')).at(-1);
    el.showModal();
    const input = el.querySelector<HTMLElement>('[data-focus]');
    const focus =
      input && matchMedia('(min-width: 741px) and (pointer: fine)').matches
        ? requestAnimationFrame(() => input.focus())
        : 0;
    return () => {
      cancelAnimationFrame(focus);
      el.close();
      // React may already have detached the dialog. In that case close()
      // cannot return focus to the opener. Don't steal it from a newer sheet.
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        const active = document.querySelector<HTMLDialogElement>('dialog[open]:not(.behind)');
        if (active !== (parent ?? null)) return;
        if (
          opener instanceof HTMLElement &&
          opener !== document.body &&
          opener.isConnected &&
          opener.closest('dialog') === active
        )
          opener.focus({ preventScroll: true });
        // A completed task may have replaced or disabled its own button.
        // Keep the keyboard in the original sheet, on its result if available.
        if (active && document.activeElement === document.body) {
          const result = active.querySelector<HTMLElement>('[data-return-focus]');
          const close = active.querySelector<HTMLButtonElement>('.sheet-in > header > button');
          (result ?? close)?.focus({ preventScroll: true });
        }
      });
    };
  }, []);
  return (
    <LayerId.Provider value={layer.id}>
      <dialog
        ref={root}
        className={'sheet sheet-' + layer.width + (active ? '' : ' behind')}
        aria-labelledby={name}
        onCancel={(e) => {
          e.preventDefault();
          requestClose();
        }}
        onMouseDown={(e) => {
          if (e.target === root.current && active) requestClose();
        }}
      >
        <div className="sheet-in">
          <header>
            <h2 id={name}>{layer.title}</h2>
            <IconBtn icon={X} label="关闭" onClick={requestClose} />
          </header>
          <div className="sheet-content">{layer.children}</div>
        </div>
        <span id={'flash-' + layer.id} className="flash-host" />
      </dialog>
    </LayerId.Provider>
  );
}
export function Overlays() {
  const list = useUI((s) => s.layers),
    notice = useUI((s) => s.toast);
  const [mount, setMount] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setMount(list.length ? document.getElementById('flash-' + list.at(-1)!.id) : document.body);
  }, [list]);
  const Icon = notice?.kind === 'error' ? XCircle : notice?.kind === 'info' ? Info : CheckCircle2;
  return (
    <>
      {list.map((l, i) => (
        <Layer layer={l} active={i === list.length - 1} key={l.id} />
      ))}
      {notice &&
        mount &&
        createPortal(
          <div className={'toast toast-' + notice.kind} role="status" key={notice.id}>
            <Icon size={18} />
            <span>{notice.message}</span>
            {notice.action ? (
              <button
                type="button"
                onClick={() => {
                  useUI.setState({ toast: undefined });
                  notice.action!.fn();
                }}
              >
                {notice.action.label}
                <ArrowRight size={14} />
              </button>
            ) : null}
            <IconBtn
              icon={X}
              size={15}
              label="收起提示"
              onClick={() => useUI.setState({ toast: undefined })}
            />
          </div>,
          mount,
        )}
    </>
  );
}
export function Form({
  children,
  onSubmit,
  label = '保存',
  icon = Check,
  disabled = false,
  danger = false,
  extra,
  className = '',
  protect = false,
  dirty = false,
}: {
  children: ReactNode;
  onSubmit: (data: FormData, form: HTMLFormElement) => unknown;
  label?: string;
  icon?: IconType;
  disabled?: boolean;
  danger?: boolean;
  extra?: ReactNode;
  className?: string;
  protect?: boolean;
  dirty?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const errorEl = useRef<HTMLDivElement>(null);
  const id = useLayer();
  const edited = useRef(false),
    submitting = useRef(false);
  useDismissGuard(
    () => {
      if (submitting.current) {
        toast('正在保存，请稍候。', 'info');
        return false;
      }
      if (!protect || (!edited.current && !dirty)) return true;
      confirmAction(
        '放弃这次编辑？',
        '尚未保存的内容会丢失。关闭此提示可继续编辑。',
        () => close(id),
        '放弃更改',
      );
      return false;
    },
    () => submitting.current || (protect && (dirty || edited.current)),
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current || disabled) return;
    const form = e.currentTarget;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await onSubmit(new FormData(form), form);
      if (result !== false && id) close(id);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : '没能完成操作，请重试。');
      requestAnimationFrame(() => errorEl.current?.scrollIntoView({ block: 'nearest' }));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={submit}
      onInputCapture={(e) => {
        if (e.target instanceof HTMLInputElement && e.target.hasAttribute('data-playhead')) return;
        if (error) setError('');
        edited.current = true;
      }}
      className={'mg-form ' + className}
      aria-busy={busy}
    >
      {children}
      <div ref={errorEl} hidden={!error}>
        <ErrorLine message={error} />
      </div>
      <footer className="form-actions">
        {extra || <span />}
        <Btn type="submit" disabled={disabled} spin={busy} tone={danger ? 'warning' : 'accent'} icon={icon}>
          {label}
        </Btn>
      </footer>
    </form>
  );
}
export function confirmAction(
  title: string,
  info: ReactNode,
  fn: () => unknown,
  label = '确认删除',
  danger = true,
) {
  return sheet(
    title,
    <Form label={label} danger={danger} onSubmit={fn}>
      <div className="confirm-copy">{info}</div>
    </Form>,
    's',
  );
}
export function explain(title: string, body: ReactNode, width: 's' | 'm' | 'l' = 's') {
  return sheet(title, <div className="guide">{body}</div>, width);
}
export type Progress = (n: number, msg?: string) => void;
export function task<T>(
  title: string,
  fn: (onProgress: Progress, signal: AbortSignal) => Promise<T>,
  success?: (value: T) => void,
  canCancel = true,
) {
  const controller = new AbortController();
  function Task() {
    const [p, setP] = useState({ rate: 0, message: '正在准备…' }),
      [error, setError] = useState('');
    const id = useLayer();
    useDismissGuard(
      () => {
        if (canCancel || error) return true;
        toast('操作还在进行，完成后将自动关闭。', 'info');
        return false;
      },
      () => !error,
    );
    useEffect(() => {
      let live = true;
      Promise.resolve()
        .then(() =>
          fn((rate, msg) => {
            if (live)
              setP((prev) => ({ rate: Math.min(1, Math.max(0, rate || 0)), message: msg || prev.message }));
          }, controller.signal),
        )
        .then((value) => {
          if (!live || controller.signal.aborted) return;
          close(id);
          work(() => success?.(value));
        })
        .catch((e) => {
          if (!live || controller.signal.aborted) return;
          if (e instanceof DOMException && e.name === 'AbortError') {
            close(id);
            toast('已取消。', 'info');
            return;
          }
          setError(e instanceof Error ? e.message : '处理失败，请稍后重试。');
        });
      return () => {
        live = false;
        controller.abort();
      };
    }, []);
    return (
      <div className="task">
        <ErrorLine message={error} />
        {!error && (
          <>
            <div className="task-head">
              <LoaderCircle size={20} className="spin" />
              <span>{p.message}</span>
              <b>{Math.round(p.rate * 100)}%</b>
            </div>
            <progress value={p.rate} max={1} />
          </>
        )}
        <div className="end">
          {(canCancel || error) && <Btn onClick={() => close(id)}>{error ? '知道了' : '取消'}</Btn>}
        </div>
      </div>
    );
  }
  return sheet(title, <Task />, 's');
}
