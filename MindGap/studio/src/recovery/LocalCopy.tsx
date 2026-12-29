import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ShieldCheck, ShieldAlert } from 'lucide-react';
import { manageCopy } from '../core/vault.ts';
import { sizeOf } from '../core/time.ts';
import { toast, work } from '../core/navigation.ts';
import { Btn, confirmAction, task } from '../ui/common.tsx';
import { verifyCopy } from './verify.ts';
import { useProtection } from './state.ts';
import './phone.css';

export const savedTime = (at: number) =>
  new Date(at).toLocaleString('zh-CN', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
export default function LocalCopy() {
  const { phase, copy, progress } = useProtection();
  const trouble = phase === 'failed' || phase === 'damaged';
  const [open, set] = useState(trouble);
  const [verified, setVerified] = useState('');
  function review() {
    if (!copy) return;
    setVerified('');
    const source = copy;
    task(
      '核验本机副本',
      (progress, signal) => verifyCopy(source, progress, signal),
      ({ names, repair }) => {
        if (!names.length) {
          setVerified(source.id);
          return toast('核验完成，课堂与附件一致。');
        }
        confirmAction(
          '从副本修复 ' + names.length + ' 个附件？',
          <div className="stack">
            <p>
              以下文件在资料库中缺失或内容不同。确认后，仅用已核验的本机副本替换这些文件。笔记、进度和其他附件会保留。
            </p>
            <ul className="repair-names">
              {names.map((name, i) => (
                <li key={i}>
                  <bdi>{name}</bdi>
                </li>
              ))}
            </ul>
          </div>,
          async () => {
            await repair();
            toast('已修复 ' + names.length + ' 个附件。');
            setVerified(source.id);
          },
          '修复附件',
          false,
        );
      },
    );
  }
  const off = phase === 'off';
  const Icon = trouble ? ShieldAlert : ShieldCheck;
  const expanded = open || trouble;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!expanded) return;
    // The summary is often the last visible row above the mobile tab bar.
    // Reveal the actions once, without jumping again as progress changes.
    const frame = requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [expanded]);
  if (phase === 'absent') return null;
  const label = {
    off: '已关闭',
    changing: '正在更改设置…',
    updating: '正在更新' + (progress ? ' · ' + Math.floor(progress * 100) + '%' : '…'),
    failed: '未能更新，请检查剩余空间',
    damaged: '副本不完整，请先导出学习包',
    ready: copy ? savedTime(copy.at) + ' · ' + sizeOf(copy.bytes) : '正在准备…',
  }[phase];
  return (
    <section className="surface local-copy" ref={panel}>
      <button type="button" aria-expanded={expanded} onClick={() => set(!expanded)} disabled={trouble}>
        <Icon size={22} className={trouble ? 'copy-alert' : off ? 'sub' : 'brand-ink'} aria-hidden />
        <span>
          <b>本机恢复副本</b>
          <small className={trouble ? 'copy-alert' : ''}>{label}</small>
        </span>
        {!trouble && <ChevronDown aria-hidden size={18} />}
      </button>
      {expanded && (
        <div className="copy-details">
          {copy && (phase === 'updating' || trouble) && (
            <p>
              上次完成于 {savedTime(copy.at)} · {sizeOf(copy.bytes)}
            </p>
          )}
          {off ? (
            <p>开启后，手机会额外保存最近一次完成的课堂、附件和进度，供资料库异常时恢复。</p>
          ) : trouble ? (
            <p>请先「备份全部」。检查剩余空间和当前课堂的附件，再处理本机副本。</p>
          ) : (
            <p>只在这部手机上保留最近一份课堂、附件和进度。资料库意外变空时，重新打开可选择恢复。</p>
          )}
          {phase === 'damaged' && (
            <p>请先核对另存的学习包。如需重建，可关闭并清除副本，再用当前资料库重新开启。</p>
          )}
          {!trouble && <p>卸载、清除数据或换机前，请「备份全部」，将学习包存到应用外。</p>}
          {phase === 'ready' && copy && (
            <p role="status" className={verified === copy.id ? 'good' : ''}>
              {verified === copy.id
                ? '已核验 ' + copy.lessons + ' 节课堂、' + copy.count + ' 个附件。'
                : copy.lessons + ' 节课堂、' + copy.count + ' 个附件。核验后可修复异常附件。'}
            </p>
          )}
          <div className="actions">
            {phase === 'ready' && copy && (
              <Btn tone="soft" small onClick={review}>
                核验副本
              </Btn>
            )}
            {phase === 'failed' && (
              <Btn small onClick={() => work(() => manageCopy('retry'))}>
                重新检查
              </Btn>
            )}
            {off ? (
              <Btn tone="soft" small onClick={() => work(() => manageCopy('enable'))}>
                开启本机副本
              </Btn>
            ) : (
              <Btn
                small
                disabled={phase === 'changing'}
                onClick={() =>
                  confirmAction(
                    '关闭并清除本机副本？',
                    '当前资料库和已导出的学习包会保留。删除副本后，如果本机资料库损坏，只能用另存的备份等方式恢复。',
                    () => manageCopy('disable'),
                    '关闭并清除',
                  )
                }
              >
                关闭并清除副本
              </Btn>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
