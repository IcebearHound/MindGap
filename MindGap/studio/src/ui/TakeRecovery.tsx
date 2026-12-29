import { useEffect, useRef, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { discardTake, player, recover, recordingCopy, usePlayer } from '../core/media.ts';
import { platform, saveAs } from '../core/native.ts';
import { sizeOf } from '../core/time.ts';
import { go, sheet, toast, ui, useUI, work } from '../core/navigation.ts';
import { openLesson } from '../core/open.ts';
import { useSpace } from '../core/vault.ts';
import { Btn, confirmAction, ErrorLine, useDismissGuard, useLayer } from './common.tsx';

let promptId: string | undefined;

export function takeRecovery() {
  if (ui().layers.some((l) => l.id === promptId)) return;
  promptId = sheet('恢复课堂录音', <TakeRecovery />, 's');
}

function Preview({ file, busy }: { file: Blob; busy: boolean }) {
  const id = useLayer();
  const active = useUI((s) => s.layers.at(-1)?.id === id);
  const ref = useRef<HTMLAudioElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const audio = ref.current!;
    const url = URL.createObjectURL(file);
    const hide = () => {
      if (document.hidden) audio.pause();
    };
    document.addEventListener('visibilitychange', hide);
    audio.src = url;
    return () => {
      document.removeEventListener('visibilitychange', hide);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
    };
  }, [file]);
  useEffect(() => {
    if (!active || busy) ref.current?.pause();
  }, [active, busy]);
  return (
    <>
      <audio
        aria-label="试听连续片段"
        preload="metadata"
        controls={!busy}
        controlsList="nodownload"
        ref={ref}
        onError={() => setError(true)}
        style={{ width: '100%' }}
      />
      {error && <small>暂时不能试听，请先另存副本。</small>}
    </>
  );
}

function TakeRecovery() {
  const [busy, setBusy] = useState<'retry' | 'copy'>();
  const [copy, setCopy] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const failure = usePlayer((s) => s.failure);
  const parts = usePlayer((s) => s.interrupted);
  const extra = !!parts?.rest.size;
  const pending = useSpace((s) => !!s.data.pending);
  useDismissGuard(() => !busy);
  async function retry() {
    setBusy('retry');
    setError('');
    try {
      await recover(parts);
      if (player().id) openLesson(player().id);
      if (extra) toast('已把零散片段存入「课堂文件」，笔记已保留。', 'info');
    } finally {
      setBusy(undefined);
    }
  }
  async function backup() {
    setBusy('copy');
    setCopy('');
    setError('');
    setProgress(0);
    try {
      const { file, name, gap, archive } = await recordingCopy();
      await saveAs(name, file, false, setProgress);
      setCopy(
        (platform === 'web' ? '已请求下载 ' : '已另存 ') +
          sizeOf(file.size) +
          '。' +
          (gap ? '只含缺口前的连续片段。' : '') +
          (archive ? '请解压核对说明和片段，再保存到课堂。' : '请核对文件能否回放，再尝试恢复到课堂。'),
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : '未能另存录音，请检查保存位置。');
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <div className="stack">
      <p>
        {failure ||
          (busy === 'retry'
            ? '正在整理课堂录音，请保持知隙开启。'
            : '检测到尚未保存的录音，请先保持知隙开启。')}
      </p>
      {parts?.file && <Preview file={parts.file} busy={!!busy} />}
      {parts && (
        <p className="small-text sub">
          {parts.file && '缺口前的声音会关联到时间轴。'}
          {extra && '剩余 ' + parts.rest.size + ' 段会存入「课堂文件」的 ZIP 附件。'}
          笔记和页码都会保留。
        </p>
      )}
      <Btn
        icon={RotateCcw}
        tone="accent"
        spin={busy === 'retry'}
        disabled={!!busy}
        onClick={() => work(retry)}
      >
        {parts ? (pending ? '保存到课堂' : '重试保存') : '尝试恢复'}
      </Btn>
      <div className="take-copy">
        <b>{parts ? '另存到其他位置' : '存储空间不足？'}</b>
        <p>
          {extra
            ? 'ZIP 包含现有声音和片段说明，零散片段不能单独播放。'
            : '可先把声音另存到其他位置，可能只保留部分录音。'}
          副本未加密，不含笔记。另存不会移除暂存片段。
        </p>
        <Btn icon={Download} disabled={!!busy} spin={busy === 'copy'} onClick={backup}>
          {extra ? '另存全部片段 ZIP' : '另存录音副本'}
        </Btn>
        {busy === 'copy' && progress > 0 && <progress aria-label="另存进度" value={progress} max={1} />}
        {copy && <p role="status">{copy}</p>}
        <ErrorLine message={error} />
      </div>
      {pending && (
        <Btn
          tone="warning"
          disabled={!!busy}
          onClick={() =>
            confirmAction(
              '放弃未保存的录音？',
              '仅移除这次未完成的声音片段，无法撤销。已保存的笔记不会被删除。',
              async () => {
                await discardTake();
                go('today');
              },
              '放弃录音',
            )
          }
        >
          放弃这次录音
        </Btn>
      )}
    </div>
  );
}
