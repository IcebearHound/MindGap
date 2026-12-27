import { useEffect, useRef, useState } from 'react';
import { recognizePhoto } from '../perception/index.ts';
import { modelsOnDevice } from '../pwa/index.tsx';
import { isBusy } from '../core/media.ts';

type Result = { file: File; value?: string; status: string; running: boolean };

// The user can type or save immediately, even on a slow CPU. No OCR
// completion handler writes to an input, replaces an edit, or saves a note.
export function useBoardText(file?: File) {
  const [state, show] = useState<Result>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!file || isBusy() || !modelsOnDevice()) return;
    const ctrl = new AbortController();
    active.current = ctrl;
    const update = (status: string, running: boolean, value?: string) => {
      if (!ctrl.signal.aborted) show({ file, status, running, value });
    };
    const timer = setTimeout(async () => {
      if (ctrl.signal.aborted || isBusy()) return;
      update('正在识别板书…', true);
      try {
        const text = await recognizePhoto(file, {
          signal: ctrl.signal,
          onProgress: (fraction) => update('正在识别 · ' + Math.floor(fraction * 100) + '%', true),
        });
        if (text.trim().length > 15000) update('文字较多，请分区识别。', false);
        else if (text.trim()) update('已识别，请核对数字与公式。', false, text.trim());
        else update('没有读到清晰的文字。', false);
      } catch {
        update('未完成识字，可点「识别图中文字」重试。', false);
      }
    }, 260);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [file]);
  function stop() {
    active.current?.abort();
    show(undefined);
  }
  return { result: file && state?.file === file ? state : undefined, stop };
}
