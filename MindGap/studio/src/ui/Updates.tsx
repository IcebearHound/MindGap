import { useEffect } from 'react';
import { create } from 'zustand';
import { ArrowUpCircle, Check, Download, ExternalLink, RefreshCw } from 'lucide-react';
import { isBusy } from '../core/media.ts';
import { call, isAndroid, platform, label } from '../core/native.ts';
import { close, sheet, toast, useUI, work } from '../core/navigation.ts';
import { saveBeforeExit } from '../core/shutdown.ts';
import { sizeOf, today } from '../core/time.ts';
import { Badge, Btn, Callout, Row, Toggle, confirmAction } from './common.tsx';

declare const __MINDGAP_VERSION__: string;
type Release = { current: string; version?: string; summary: string; size: number };
type Status = {
  phase: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'installing' | 'current';
  release?: Release;
  percent: number;
  problem?: string;
  hint?: string;
  automatic: boolean;
  skipped: string;
  prompt?: string;
};
const key = 'mindgap.update.';
function read(field: string) {
  try {
    return localStorage.getItem(key + field) || '';
  } catch {
    return '';
  }
}
function remember(field: string, value: string) {
  try {
    localStorage.setItem(key + field, value);
  } catch {
    if (field !== 'checked') toast('此设备未能保存更新偏好。', 'error');
  }
}
const useStatus = create<Status>(() => ({
  phase: 'idle',
  percent: 0,
  automatic: read('automatic') !== 'off',
  skipped: read('skip'),
}));
const set = useStatus.setState;
const get = useStatus.getState;
const message = (error: unknown) => (error instanceof Error ? error.message : '操作失败，请稍后再试。');

async function check(auto = false) {
  const { phase, automatic } = get();
  if (
    ['checking', 'downloading', 'installing'].includes(phase) ||
    (auto && (!automatic || read('checked') === today() || phase === 'ready'))
  )
    return;
  set({ phase: 'checking', problem: undefined, hint: undefined, release: undefined, prompt: undefined });
  try {
    const release = await call<Release>('update.check', {}, 30000);
    remember('checked', today());
    set({
      release,
      phase: release.version ? 'available' : 'current',
      prompt: auto && release.version !== get().skipped && get().automatic ? release.version : undefined,
    });
  } catch (error) {
    set({ phase: 'idle', problem: message(error) });
  }
}

let cancelling = false;
async function download(version: string) {
  if (get().phase !== 'available') return;
  cancelling = false;
  set({ phase: 'downloading', percent: 0, problem: undefined, hint: undefined });
  const progress = (e: Event) => set({ percent: (e as CustomEvent).detail.percent });
  window.addEventListener('mg-update', progress);
  try {
    await call('update.download', { version }, 910000);
    set({ phase: cancelling ? 'available' : 'ready' });
  } catch (error) {
    set({ phase: 'available', problem: cancelling ? undefined : message(error) });
  } finally {
    window.removeEventListener('mg-update', progress);
  }
}

async function install(version: string) {
  if (get().phase !== 'ready') return;
  set({ phase: 'installing', problem: undefined, hint: undefined });
  try {
    if ((await saveBeforeExit()) !== 'saved') throw Error('请先结束录音、保存编辑并完成传输，再安装更新。');
    const result = await call<{ permission?: boolean }>('update.install', { version }, 120000);
    if (isAndroid)
      set({
        phase: 'ready',
        hint: result.permission
          ? '请允许知隙安装应用，返回后再点「安装更新」。'
          : '请在系统安装窗口确认。若取消，可在这里重试。',
      });
  } catch (error) {
    set({ phase: 'ready', problem: message(error) });
  }
}

function automatic(enabled: boolean) {
  const change = () => {
    remember('automatic', enabled ? 'on' : 'off');
    set({ automatic: enabled, prompt: undefined });
  };
  if (enabled) change();
  else
    confirmAction(
      '关闭自动检查？',
      '关闭后可能错过功能修复和安全更新。仍可在「版本与更新」中手动检查或重新开启。',
      change,
      '关闭自动检查',
      false,
    );
}

function Panel() {
  const { phase, release, automatic: enabled, percent, problem, hint, skipped } = useStatus();
  const version = release?.version;
  const busy = phase === 'downloading' || phase === 'installing';
  const skip = () => {
    if (!version) return;
    remember('skip', version);
    set({ skipped: version });
    close();
    toast('已跳过 ' + version + '，下个版本仍会提醒。', 'info');
  };
  return (
    <div className="stack native-updates">
      <div className="between wrap">
        <div className="row">
          <img src="./logo.svg" width={40} alt="" />
          <div>
            <h3>知隙 · MindGap</h3>
            <small className="sub">
              {label} · 当前 {__MINDGAP_VERSION__}
            </small>
          </div>
        </div>
        {phase === 'current' && (
          <Badge tone="jade" icon={Check}>
            已是最新版
          </Badge>
        )}
      </div>
      {version && (
        <div className="box stack">
          <div className="between wrap">
            <h3>新版本 {version}</h3>
            <Badge tone={phase === 'ready' ? 'jade' : 'iris'}>
              {phase === 'ready' ? '校验通过' : sizeOf(release.size)}
            </Badge>
          </div>
          <p className="small-text">{release.summary}</p>
          {phase === 'available' && (
            <>
              <Btn tone="accent" icon={Download} onClick={() => void download(version)}>
                下载更新 · {sizeOf(release.size)}
              </Btn>
              {enabled &&
                (skipped === version ? (
                  <small className="sub">已跳过此版的自动提醒，仍可手动更新。</small>
                ) : (
                  <Btn tone="quiet" small onClick={skip}>
                    跳过此版本
                  </Btn>
                ))}
            </>
          )}
          {phase === 'downloading' && (
            <>
              <div className="between">
                <span role="status">
                  {percent === 100 ? '正在校验更新包' : '正在下载 · ' + percent + '%'}
                </span>
                <Btn
                  small
                  onClick={() => {
                    cancelling = true;
                    work(() => call('update.cancel'));
                  }}
                >
                  取消下载
                </Btn>
              </div>
              <progress aria-label="下载更新" max={100} value={percent} />
            </>
          )}
          {(phase === 'ready' || phase === 'installing') && (
            <>
              <small className="sub">
                {hint ||
                  (isAndroid
                    ? '由 Android 确认覆盖安装。请勿先卸载知隙。'
                    : '将保存当前进度并重启知隙。学习资料会保留在原位置。')}
              </small>
              <Btn
                tone="accent"
                spin={phase === 'installing'}
                icon={RefreshCw}
                onClick={() => void install(version)}
              >
                {phase === 'installing' ? '正在准备安装' : isAndroid ? '安装更新' : '重启并更新'}
              </Btn>
            </>
          )}
        </div>
      )}
      {problem && <Callout tone="peach">{problem}</Callout>}
      <div className="between wrap">
        <Btn icon={RefreshCw} small spin={phase === 'checking'} disabled={busy} onClick={() => void check()}>
          {phase === 'checking' ? '正在检查' : '检查更新'}
        </Btn>
        <Btn tone="quiet" small icon={ExternalLink} onClick={() => work(() => call('update.open'))}>
          GitHub 发布页
        </Btn>
      </div>
      <Toggle
        title="自动检查更新"
        sub="每天首次打开时检查，仅在发现新版时提醒。"
        checked={enabled}
        onChange={automatic}
      />
    </div>
  );
}
function show() {
  set({ prompt: undefined });
  sheet('版本与更新', <Panel />, 's');
}

export function useDailyUpdate() {
  const prompt = useStatus((s) => s.prompt);
  const home = useUI((s) => s.route.screen === 'today' && !s.layers.length && !s.focus);
  useEffect(() => {
    if (platform === 'web') return;
    const run = () => {
      if (!document.hidden) void check(true);
    };
    const timer = window.setTimeout(run, 1800);
    window.addEventListener('mg-resume', run);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('mg-resume', run);
    };
  }, []);
  useEffect(() => {
    if (prompt && home && !isBusy() && !document.hidden && get().prompt === prompt) show();
  }, [home, prompt]);
}

export function NativeUpdates() {
  const { phase, release, percent, skipped } = useStatus();
  if (platform === 'web') return null;
  const sub =
    phase === 'downloading'
      ? '正在下载 · ' + percent + '%'
      : phase === 'ready'
        ? '已就绪 · ' + release?.version
        : release?.version
          ? (release.version === skipped ? '已跳过 ' : '发现新版 ') + release.version
          : '当前 ' + __MINDGAP_VERSION__ + (phase === 'current' ? ' · 已是最新版' : ' · 检查更新');
  return <Row icon={ArrowUpCircle} title="版本与更新" sub={sub} onClick={show} />;
}
