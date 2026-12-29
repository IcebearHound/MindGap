import { useRef, useState } from 'react';
import { HardDriveDownload } from 'lucide-react';
import { pack, snapshot } from '../core/handoff.ts';
import { readFile, previousWorkspace } from '../core/vault.ts';
import { saveAs } from '../core/native.ts';
import { today } from '../core/time.ts';
import { Btn, Field } from '../ui/common.tsx';
import { recoverCopy } from './phone.ts';
import type { Copy } from './state.ts';

// Deliberately independent of the live database: a damaged WebView profile
// may fail even to open an IDB connection. Never export an unprotected pack.
export default function ExportBackup({
  copy,
  prior,
  back,
}: {
  copy: Copy;
  prior?: number;
  back: () => void;
}) {
  const [source, change] = useState('local');
  const [stage, show] = useState('');
  const [fraction, progress] = useState(0);
  const [error, warn] = useState('');
  const [finished, done] = useState('');
  const active = useRef<AbortController | null>(null);
  const writing = useRef(false);

  async function save(fd: FormData) {
    if (active.current) return;
    const key = String(fd.get('key') || '');
    if (key.length < 8 || !key.trim()) return warn('请设置至少 8 位的导出口令。');
    if (key !== fd.get('again')) return warn('两次输入的口令不一致。');
    const ctrl = new AbortController();
    active.current = ctrl;
    warn('');
    progress(0);
    show('正在核验');
    try {
      const stored =
        source === 'local' ? await recoverCopy(copy, (n) => progress(n * 0.4), ctrl.signal) : undefined;
      const workspace = stored ? stored.workspace : previousWorkspace();
      const name = '知隙-' + (stored ? '本机副本' : '原资料库') + '-' + today() + '.mgpack';
      show('正在加密学习包');
      const file = await pack(
        snapshot({ ...workspace, pending: undefined }),
        async (id) => {
          if (!stored) return readFile(id);
          const blob = stored.files.get(id);
          if (!blob) throw Error('附件不完整，已停止导出。');
          return blob;
        },
        key,
        (n) => progress(0.4 + n * 0.38),
        ctrl.signal,
      );
      ctrl.signal.throwIfAborted();
      writing.current = true;
      show('请选择保存位置');
      await saveAs(name, file, false, (n) => progress(0.78 + n * 0.22));
      done(name);
    } catch (e) {
      if (!ctrl.signal.aborted)
        warn(
          e instanceof Error && e.message.length <= 100 && /[一-龥]/.test(e.message)
            ? e.message
            : '学习包未保存。请检查手机空间和副本是否完整。',
        );
    } finally {
      active.current = null;
      writing.current = false;
      show('');
    }
  }
  if (finished)
    return (
      <>
        <p role="status">已保存「{finished}」。本机资料未更改。</p>
        <p className="sub">请保管好口令。在其他设备打开「资料接力 → 接收学习包」即可核对内容。</p>
        <Btn onClick={back}>返回选择</Btn>
      </>
    );
  if (stage)
    return (
      <div className="recovery-task">
        <p role="status">
          {stage} · {Math.floor(fraction * 100)}%
        </p>
        <progress value={fraction} max={1} aria-label="导出进度" />
        {!writing.current && <Btn onClick={() => active.current?.abort()}>取消</Btn>}
      </div>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(new FormData(e.currentTarget));
      }}
    >
      <p>把资料另存到应用外，不改动当前记录。未结束的录音片段需在原手机上恢复。</p>
      {error && (
        <p role="alert" className="recovery-error">
          {error}
        </p>
      )}
      {prior != null ? (
        <Field label="选择要保留的内容">
          <select value={source} onChange={(e) => change(e.target.value)}>
            <option value="local">本机副本 · {copy.lessons} 节课堂</option>
            <option value="primary">当前资料库 · {prior} 节课堂</option>
          </select>
        </Field>
      ) : (
        <b>本机副本 · {copy.lessons} 节课堂</b>
      )}
      <Field label="导出口令">
        <input
          type="password"
          name="key"
          autoComplete="new-password"
          placeholder="至少 8 位"
          minLength={8}
          maxLength={150}
          required
        />
      </Field>
      <Field label="再次输入" hint="请记住口令，忘记后无法找回。">
        <input type="password" name="again" autoComplete="new-password" maxLength={150} required />
      </Field>
      <Btn icon={HardDriveDownload} tone="accent" type="submit">
        保存加密学习包
      </Btn>
      <Btn onClick={back}>返回选择</Btn>
    </form>
  );
}
