import { useEffect, useRef, useState } from 'react';
import { FileArchive, HardDrive, KeyRound, RefreshCw, RotateCcw, ShieldAlert } from 'lucide-react';
import { priorLessons, resolveRecovery, useSpace, type RecoveryChoice } from '../core/vault.ts';
import ExportBackup from './ExportBackup.tsx';
import { locked, unpack, mergeWorkspace } from '../core/handoff.ts';
import { blank } from '../core/model.ts';
import { pick } from '../core/navigation.ts';
import { sizeOf } from '../core/time.ts';
import { Btn, Field } from '../ui/common.tsx';
import { useVisibleViewport } from '../ui/viewport.ts';
import { savedTime } from './LocalCopy.tsx';
import { useProtection } from './state.ts';
import './phone.css';

type Check = { choice: RecoveryChoice; title: string; explanation: string; label: string };
export default function RecoveryScreen() {
  useVisibleViewport();
  const { copy, phase } = useProtection();
  const blocked = useSpace((s) => s.save === 'broken');
  const old = blocked ? undefined : priorLessons();
  const [exporting, exportFile] = useState(false);
  const [check, confirm] = useState<Check>();
  const [password, unlock] = useState<File>();
  const [error, warn] = useState('');
  const [busy, task] = useState('');
  const [amount, progress] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const failed = phase === 'failed';
  const title = exporting
    ? '另存加密学习包'
    : blocked
      ? '暂时无法打开资料库'
      : check?.title ||
        (password
          ? '解锁学习包'
          : failed
            ? '暂时无法检查副本'
            : old != null
              ? '请选择要保留的资料'
              : '未读到原来的课堂');

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'nearest' });
  }, [title]);
  function home() {
    warn('');
    exportFile(false);
    unlock(undefined);
    confirm(undefined);
  }
  async function run(label: string, job: (signal: AbortSignal) => Promise<void>, local = false) {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    task(label);
    warn('');
    progress(0);
    try {
      await job(abort.signal);
    } catch (e) {
      if (abort.signal.aborted) return;
      const reason = e instanceof Error ? e.message : '';
      warn(
        e instanceof DOMException && e.name === 'QuotaExceededError'
          ? '手机空间不足，请在知隙以外腾出空间后再试。请勿清除知隙的应用数据。'
          : local
            ? '未能完整核对或写入副本，原资料未替换。请检查手机空间后重试，也可使用完整学习包。'
            : reason && reason.length <= 110 && /[\u4e00-\u9fa5]/.test(reason)
              ? reason
              : '未能完成恢复，原资料未替换。请检查学习包和手机空间。',
      );
    } finally {
      controller.current = null;
      task('');
    }
  }
  function apply(choice: RecoveryChoice) {
    void run(
      choice === 'local' ? '正在核对课堂和附件' : '正在保存资料',
      (signal) => resolveRecovery(choice, progress, signal),
      choice === 'local',
    );
  }
  function choose(file: File, key?: string) {
    return run('正在检查学习包', async (signal) => {
      if (key == null && (await locked(file))) {
        signal.throwIfAborted();
        unlock(file);
        return;
      }
      const packet = await unpack(file, key || '', progress, signal);
      signal.throwIfAborted();
      const next = mergeWorkspace(blank(), packet, 'restore');
      unlock(undefined);
      confirm({
        choice: next,
        title: '用这份学习包恢复？',
        label: '恢复完整备份',
        explanation:
          file.name +
          ' 含 ' +
          next.workspace.lessons.length +
          ' 节课堂、' +
          next.files.size +
          ' 个附件。将恢复课堂、日程、日报和画像。设备提醒需重新开启。',
      });
    });
  }
  const caution = old != null || copy ? '确认后，未选的资料将被替换，无法撤销。' : '确认前不会改写本机资料。';
  function localCopy() {
    if (old == null) return apply('local');
    confirm({
      choice: 'local',
      title: '恢复这份本机副本？',
      label: '确认恢复副本',
      explanation: '将用 ' + savedTime(copy!.at) + ' 的副本替换当前资料库中的 ' + old + ' 节课堂和相关记录。',
    });
  }
  return (
    <main className="recovery-screen scroll">
      <div>
        <div className="recovery-brand">
          <img alt="" width="32" src="./logo.svg" /> 知隙 · MindGap
        </div>
        <section className="recovery-card surface" aria-labelledby="recovery-title">
          <h1 id="recovery-title" ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {exporting && copy ? (
            <ExportBackup copy={copy} prior={old} back={home} />
          ) : busy ? (
            <div className="recovery-task">
              <p role="status">
                {busy}
                {amount > 0 ? ' · ' + Math.floor(100 * amount) + '%' : '…'}
              </p>
              <progress value={amount || undefined} max={1} aria-label="恢复进度" />
              {amount < 1 && <Btn onClick={() => controller.current?.abort()}>取消</Btn>}
            </div>
          ) : (
            <>
              {error && (
                <p className="recovery-error" role="alert">
                  {error}
                </p>
              )}
              {check ? (
                <>
                  <p>{check.explanation}</p>
                  <p className="sub">{caution}</p>
                  <Btn
                    tone={check.choice === 'new' && copy ? 'warning' : 'accent'}
                    onClick={() => apply(check.choice)}
                  >
                    {check.label}
                  </Btn>
                  <Btn onClick={home}>返回选择</Btn>
                </>
              ) : password ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void choose(password, String(new FormData(event.currentTarget).get('key')));
                  }}
                >
                  <p className="sub">{password.name}</p>
                  <Field label="导出口令">
                    <input
                      type="password"
                      autoComplete="off"
                      required
                      name="key"
                      placeholder="输入导出时设置的口令"
                    />
                  </Field>
                  <Btn icon={KeyRound} tone="accent" type="submit">
                    查看内容
                  </Btn>
                  <Btn onClick={home}>返回选择</Btn>
                </form>
              ) : (
                <>
                  <p>
                    {blocked
                      ? '请先将本机副本另存为加密学习包，再检查手机空间并重新打开知隙。'
                      : failed
                        ? '请先检查手机空间后重新打开。不要卸载知隙或清除应用数据。'
                        : old != null
                          ? '本机副本的保存记录与当前资料库不同。请核对后再继续。'
                          : copy
                            ? '手机里还有一份本机副本。恢复前会逐一检查课堂和附件，未完成的更改可能不在其中。'
                            : phase === 'damaged'
                              ? '本机副本不完整。请保留应用数据，尝试用之前导出的完整学习包恢复。'
                              : '这台手机上没有可用的本机副本。如果曾备份过，请选择「备份全部」导出的学习包。'}
                  </p>
                  {copy && (
                    <>
                      <div className="recovery-note">
                        <HardDrive aria-hidden size={22} />
                        <span>
                          <b>本机副本 · {copy.lessons} 节课堂</b>
                          <small>{savedTime(copy.at)}</small>
                          <small>
                            {copy.count} 个附件 · 共 {sizeOf(copy.bytes)}
                          </small>
                        </span>
                      </div>
                      {!blocked && (
                        <Btn tone="accent" icon={RotateCcw} onClick={localCopy}>
                          恢复本机副本
                        </Btn>
                      )}
                      <Btn
                        tone={blocked ? 'accent' : 'outline'}
                        icon={HardDrive}
                        onClick={() => exportFile(true)}
                      >
                        另存加密学习包
                      </Btn>
                    </>
                  )}
                  {!failed && !blocked && (
                    <>
                      <Btn
                        tone={copy ? 'outline' : 'accent'}
                        icon={FileArchive}
                        onClick={() => pick('.mgpack', (file) => choose(file))}
                      >
                        选择完整学习包
                      </Btn>
                      {old != null ? (
                        <Btn
                          onClick={() =>
                            confirm({
                              title: '保留当前资料库？',
                              choice: 'keep',
                              label: '保留当前资料',
                              explanation: '继续使用当前的 ' + old + ' 节课堂，并据此更新本机副本。',
                            })
                          }
                        >
                          保留当前的 {old} 节课堂
                        </Btn>
                      ) : (
                        <Btn
                          tone="quiet"
                          onClick={() =>
                            confirm({
                              choice: 'new',
                              title: '使用空资料库？',
                              label: '确认从空白开始',
                              explanation: '会建立一个空资料库。以后仍可在「资料接力」中接收你另存的学习包。',
                            })
                          }
                        >
                          从空资料库开始
                        </Btn>
                      )}
                    </>
                  )}
                  <Btn tone={failed ? 'accent' : 'quiet'} icon={RefreshCw} onClick={() => location.reload()}>
                    重新打开
                  </Btn>
                </>
              )}
            </>
          )}
        </section>
        <p className="recovery-hint">
          <ShieldAlert size={16} aria-hidden />
          {copy ? '卸载或清除应用数据会一并删除副本。' : '确认资料齐全前，请保留原应用和学习包。'}
        </p>
      </div>
    </main>
  );
}
