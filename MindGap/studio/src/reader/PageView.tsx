import { useLayoutEffect, useRef, useState } from 'react';
import { check, format, messageFor, ReaderError, type Page } from './common';
import { mountPaper, selectionIn, textAt, type TermLookup } from './interact';
import { readers } from './modules';
import './reader.css';

export type PageViewProps = {
  file: File;
  /** Zero based, including across all the documents in a .lens file. */
  page: number;
  onText: (snippet: string) => void;
  lookupTerm?: TermLookup;
  onReady?: (kind: 'paper' | 'text') => void;
  onError?: (error: Error) => void;
  className?: string;
};
type Prose = { text: string; notice?: string };

async function renderPage(
  file: File,
  index: number,
  signal: AbortSignal,
  onText: PageViewProps['onText'],
): Promise<Page | Prose> {
  check(Number.isInteger(index) && index >= 0, '页码无效。');
  switch (format(file)) {
    case 'lens':
      return (await readers.lens()).lensPage(file, index, signal);
    case 'pptx':
      return (await readers.powerpoint()).pptxPage(file, index, signal, onText);
    case 'pdf':
      return (await readers.pdf()).pdfPage(file, index, signal);
    case 'txt':
    case 'md':
    case 'markdown': {
      const slide = (await (await import('./plain')).plain(file)).slides[index];
      check(slide, '文本中没有这一页。');
      return { text: slide.text };
    }
    default:
      throw new ReaderError('该文件不支持原页预览。');
  }
}

export function PageView({ file, page, onText, onReady, onError, className, lookupTerm }: PageViewProps) {
  const view = useRef<HTMLDivElement>(null);
  const reset = useRef<HTMLButtonElement>(null);
  const errors = useRef(onError);
  const ready = useRef(onReady);
  const select = useRef(onText);
  const touchSelection = useRef<number | undefined>(undefined);
  const [loadingRatio, setLoadingRatio] = useState(16 / 9);
  const [state, setState] = useState<'loading' | 'paper' | Prose | Error>('loading');
  useLayoutEffect(() => {
    errors.current = onError;
    ready.current = onReady;
    select.current = onText;
  }, [onError, onReady, onText]);
  useLayoutEffect(() => {
    const stop = new AbortController();
    const host = view.current!;
    let dispose: (() => void) | undefined;
    setState('loading');
    renderPage(file, page, stop.signal, (snippet) => select.current(snippet))
      .then((result) => {
        if (stop.signal.aborted) {
          if ('element' in result) result.dispose?.();
          return;
        }
        if ('element' in result) {
          dispose = mountPaper(host, reset.current!, result);
          setLoadingRatio(result.width / result.height);
          setState('paper');
          ready.current?.('paper');
        } else {
          check(result.text, '本页没有原稿或可读文字，请重新导出课程包。');
          setState(result);
          ready.current?.('text');
        }
      })
      .catch((cause) => {
        if (stop.signal.aborted) return;
        const error = messageFor(cause, '无法绘制原页，请切换至文本或重新导出文件。');
        setState(error);
        errors.current?.(error);
      });
    return () => {
      clearTimeout(touchSelection.current);
      stop.abort();
      dispose?.();
    };
  }, [file, page]);
  const plain = typeof state === 'object' && !(state instanceof Error);
  return (
    <div className={'mg-reader' + (className ? ' ' + className : '')} aria-busy={state === 'loading'}>
      {state === 'loading' && (
        <div
          className="mg-reader-loading"
          role="status"
          aria-label="正在绘制原页"
          style={{ aspectRatio: loadingRatio }}
        />
      )}
      {state instanceof Error && (
        <div role="alert" className="mg-reader-error">
          {state.message}
        </div>
      )}
      {plain && state.notice && <div className="mg-reader-notice">{state.notice}</div>}
      <div
        ref={view}
        className={'mg-reader-window' + (plain ? ' mg-reader-prose' : '')}
        hidden={state !== 'paper' && !plain}
        role="region"
        tabIndex={0}
        aria-label={`第 ${page + 1} 页，选中文字查看关联`}
        onTouchEnd={(event) => {
          // Native long-press selection can end without a click on Android.
          clearTimeout(touchSelection.current);
          const host = event.currentTarget;
          const snippet = selectionIn(host);
          if (snippet)
            touchSelection.current = window.setTimeout(() => {
              if (selectionIn(host) === snippet) select.current(snippet);
            }, 220);
        }}
        onClickCapture={(event) => {
          clearTimeout(touchSelection.current);
          if ((event.target as Element).closest('audio,video,.mg-reader-pptx canvas')) return;
          if ((event.target as Element).closest('a')) event.preventDefault();
          const snippet =
            selectionIn(event.currentTarget) || textAt(event.currentTarget, event.nativeEvent, lookupTerm);
          if (snippet) {
            event.stopPropagation();
            onText(snippet);
          }
        }}
        onKeyUp={(event) => {
          if (event.key === 'Shift') {
            const snippet = selectionIn(event.currentTarget);
            if (snippet) onText(snippet);
          }
        }}
      >
        {plain && state.text}
      </div>
      <button type="button" className="mg-reader-reset" hidden ref={reset} aria-label="还原页面缩放" />
    </div>
  );
}
