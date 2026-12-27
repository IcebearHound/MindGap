import { useEffect, useRef, useState } from 'react';
import { Expand, Images, ScanLine } from 'lucide-react';
import type { Note } from '../core/model.ts';
import { Btn } from '../ui/common.tsx';
import { inspectBoard } from './BoardCompare.tsx';
import { PhotoPreview } from './Preview.tsx';
import { prepareBoard, readBoard, type Inspection } from './prepare.ts';
import type { Quad } from './geometry.ts';
import './board.css';

type Choice = Note['board'];
type State = { file: Blob; points?: Quad; result: Inspection | { state: 'failed' } };

export function useBoard(file: Blob | null | undefined, choice?: Choice, verify = false) {
  const [item, set] = useState<State>();
  const pending = useRef<Promise<Inspection> | null>(null);
  useEffect(() => {
    set(undefined);
    if (!file || choice === false) return;
    const ctrl = new AbortController();
    const show = (result: State['result']) => {
      if (!ctrl.signal.aborted) set({ file, points: choice, result });
    };
    const task = prepareBoard(file, ctrl.signal, choice, verify);
    pending.current = task;
    task.then(show, () => show({ state: 'failed' }));
    return () => {
      pending.current = null;
      ctrl.abort();
    };
  }, [file, choice, verify]);
  if (!file || choice === false) return;
  if (item && item.file === file && item.points === choice) return item.result;
  // A quick Save can beat the first render. Reuse the same detection,
  // but never wait for OCR, a deck search or an unresponsive worker.
  async function corners() {
    const job = pending.current;
    if (!job) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        job,
        new Promise<void>((done) => {
          timer = setTimeout(done, 1250);
        }),
      ]);
      if (result?.state === 'ready' && pending.current === job) return result.points;
    } catch {
      // The original is still a valid attachment.
    } finally {
      clearTimeout(timer);
    }
  }
  return { state: 'loading', corners } as const;
}

// A saved board is a reversible view on the original. Do not flash the
// surrounding scene while scrolling through photos or opening a note.
export function BoardThumbnail({ file, points, alt }: { file?: Blob | null; points: Quad; alt: string }) {
  const host = useRef<HTMLSpanElement>(null);
  const [shown, set] = useState<{ source: Blob; view: File | null; points: Quad }>();
  useEffect(() => {
    if (!file || !host.current) return;
    const ctrl = new AbortController();
    const update = (view: File | null) => {
      if (!ctrl.signal.aborted) set({ source: file, view, points });
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        readBoard(file, points, ctrl.signal).then(update, () => update(null));
      },
      { rootMargin: '80px' },
    );
    observer.observe(host.current);
    return () => {
      ctrl.abort();
      observer.disconnect();
    };
  }, [file, points]);
  const preview = file && shown?.source === file && shown.points === points ? shown.view : undefined;
  return (
    <span ref={host} className="board-thumbnail">
      {file === null || preview === null ? (
        <span className="sub">板面预览失败，可打开原图</span>
      ) : (
        <PhotoPreview file={preview} alt={alt} />
      )}
    </span>
  );
}

export function BoardDetail({
  file,
  alt,
  choice,
  enlarge,
}: {
  file?: Blob | null;
  alt: string;
  choice: Choice;
  enlarge: (view?: File) => void;
}) {
  // Display only what was saved. A suggestion for a legacy photo or a
  // capture saved before analysis completed belongs in the editor.
  const result = useBoard(file, choice ?? false);
  const [full, change] = useState(false);
  const corrected = result?.state === 'ready' ? result.file : undefined;
  const view = full ? undefined : corrected;
  return (
    <div className="board-detail">
      <button
        type="button"
        className="enlarge"
        onClick={() =>
          corrected && choice && file
            ? inspectBoard(corrected, { original: file, points: choice }, full)
            : enlarge(view)
        }
        aria-label={view ? '放大板面' : '查看原图'}
      >
        {!full && choice && result?.state === 'failed' ? (
          <span className="sub">板面暂时无法显示，点此查看原图</span>
        ) : (
          <PhotoPreview file={view ?? (choice && result?.state === 'loading' ? undefined : file)} alt={alt} />
        )}
        <Expand size={19} />
      </button>
      {corrected && (
        <div className="between board-detail-toggle">
          <span>
            <ScanLine size={15} /> {full ? '原图' : '已校正板面'}
          </span>
          <Btn small icon={Images} tone="quiet" onClick={() => change(!full)}>
            {full ? '看板面' : '看原图'}
          </Btn>
        </div>
      )}
    </div>
  );
}
