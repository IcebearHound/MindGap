import { useLayoutEffect, useRef, useState } from 'react';

// Short captions keep all buttons. Long captions reserve the skipped rows with
// padding, so native touch scrolling and keyboard jumps share one scroll range.
const limit = 160;
const margin = 4;
function rows(length: number, cols: number, pitch: number, height: number, y: number) {
  const total = Math.ceil(length / cols);
  const row = Math.max(0, Math.min(total - 1, Math.floor(y / pitch)));
  const start = length <= limit ? 0 : Math.max(0, row - margin);
  const end = length <= limit ? total : Math.min(total, row + margin + 1 + Math.ceil(height / pitch));
  return {
    from: start * cols,
    to: Math.min(length, end * cols),
    first: row * cols,
    top: start * pitch,
    bottom: (total - end) * pitch,
  };
}

export function useLetters(length: number) {
  const box = useRef<HTMLDivElement>(null);
  const layout = useRef({ cols: 1, pitch: 0, width: 0, height: 0 });
  const anchor = useRef({ first: 0, bottom: false });
  const pending = useRef<{ y?: number; focus?: number }>({});
  const [view, show] = useState(() => ({
    from: 0,
    to: length <= limit ? length : 72,
    first: 0,
    top: 0,
    bottom: 0,
  }));

  function syncView() {
    const el = box.current;
    const { cols, pitch, height, width } = layout.current;
    if (
      !el ||
      !pitch ||
      width !== el.clientWidth ||
      height !== el.clientHeight ||
      pending.current.y !== undefined
    )
      return;
    const next = rows(length, cols, pitch, height, el.scrollTop);
    anchor.current = {
      first: next.first,
      bottom: el.scrollTop > 0 && el.scrollHeight - height - el.scrollTop < 2,
    };
    if (length > limit)
      show((prev) =>
        prev.first === next.first && prev.from === next.from && prev.to === next.to ? prev : next,
      );
  }

  function measure() {
    const el = box.current!,
      grid = el.firstElementChild!;
    const width = el.clientWidth,
      height = el.clientHeight;
    if (!width || !grid.firstElementChild) return;
    const css = getComputedStyle(grid);
    const cols = css.gridTemplateColumns.split(' ').length;
    const pitch = parseFloat(css.gridAutoRows) + parseFloat(css.rowGap);
    const last = layout.current;
    if (last.cols === cols && last.pitch === pitch && last.height === height && last.width === width) return;
    layout.current = { cols, pitch, height, width };
    // On rotation the browser may clamp scrollTop before we can read it.
    // Restore the previous first glyph or the very end *after* resizing the spacers.
    const { first, bottom } = anchor.current;
    const y = bottom ? Math.ceil(length / cols) * pitch : Math.floor(first / cols) * pitch;
    if (length <= limit) {
      if (last.pitch) el.scrollTop = y;
      return;
    }
    pending.current.y = y;
    show(rows(length, cols, pitch, height, y));
  }

  // showModal can receive a key before the first ResizeObserver callback.
  // Read the actual grid once in that frame rather than assuming one column.
  function columns() {
    const el = box.current!;
    if (!layout.current.pitch || layout.current.width !== el.clientWidth) measure();
    return layout.current.cols;
  }

  useLayoutEffect(() => {
    const el = box.current!,
      grid = el.firstElementChild!;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    observer.observe(el);
    return () => observer.disconnect();
  }, [length]);

  useLayoutEffect(() => {
    const el = box.current!;
    if (pending.current.y !== undefined) {
      el.scrollTop = pending.current.y;
      pending.current.y = undefined;
      syncView();
    }
    const at = pending.current.focus;
    if (at === undefined || at < view.from || at >= view.to) return;
    pending.current.focus = undefined;
    (el.firstElementChild!.children[at - view.from] as HTMLElement).focus();
  }, [view]);

  function focusAt(at: number) {
    const el = box.current!;
    if (pending.current.y === undefined && at >= view.from && at < view.to) {
      (el.firstElementChild!.children[at - view.from] as HTMLElement).focus();
    } else {
      const { cols, pitch, height } = layout.current;
      const y = Math.floor(at / cols) * pitch;
      // The first batch can still be shorter than the final viewport. Keep
      // the destination if a scrollbar appears in the same frame as End.
      anchor.current = { first: at, bottom: at === length - 1 };
      pending.current = { focus: at, y };
      show(rows(length, cols, pitch, height, y));
    }
  }
  return { box, view, syncView, focusAt, columns };
}
