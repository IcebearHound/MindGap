import { useEffect } from 'react';
import { create } from 'zustand';
import { Check, Download, MonitorDown, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import { platform } from '../core/native.ts';
import { sheet, toast, work } from '../core/navigation.ts';
import { sizeOf } from '../core/time.ts';
import { Badge, Btn, Callout, Row, confirmAction, task, type Progress } from '../ui/common.tsx';

type Prompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
type PackageInfo = {
  total: number;
  saved: number;
  optional: number;
  complete: boolean;
  downloading: boolean;
};
type Status = {
  prompt?: Prompt;
  installed: boolean;
  info?: PackageInfo;
  busy: boolean;
  waiting: boolean;
  checking: boolean;
  problem: string;
};
const useStatus = create<Status>(() => ({
  installed: false,
  busy: false,
  waiting: false,
  checking: false,
  problem: '',
}));
const update = useStatus.setState;
let initialized = false;
let registration: ServiceWorkerRegistration | undefined;
const release = () => document.querySelector<HTMLMetaElement>('meta[name="mindgap-release"]')?.content;
const base = () => new URL('./', document.baseURI);
function packaged() {
  return (
    platform === 'web' &&
    import.meta.env.PROD &&
    location.hostname !== 'appassets.androidplatform.net' &&
    base().pathname === '/MindGap/' &&
    base().origin === location.origin &&
    !!release()
  );
}
const workerUrl = () => new URL('mindgap-sw.js', base()).href;
// A camera capture alone is not consent to download the OCR runtime and
// models. Native installations already contain them; a web install need not.
export function modelsOnDevice() {
  return platform !== 'web' || (!!useStatus.getState().info?.complete && !!controller());
}
function controller() {
  const active = registration?.active;
  return active?.scriptURL === workerUrl() && active.state === 'activated' ? active : undefined;
}
function request(op: 'start' | 'status' | 'fill' | 'clear', progress?: Progress, signal?: AbortSignal) {
  return new Promise<PackageInfo>((resolve, reject) => {
    const worker = controller();
    if (!worker) throw Error('离线服务还没就绪，请稍后再试。');
    const channel = new MessageChannel();
    const port = channel.port1;
    let timer: number;
    function cancel() {
      port.postMessage('cancel');
    }
    function finish() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      window.removeEventListener('pagehide', cancel);
      port.close();
    }
    function reset() {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        cancel();
        finish();
        reject(Error('离线服务未响应，请联网后重试。'));
      }, 60000);
    }
    port.onmessage = ({ data }) => {
      if (data?.type === 'progress') {
        reset();
        progress?.(
          Math.min(0.999, data.loaded / data.total),
          sizeOf(data.loaded) + ' / ' + sizeOf(data.total),
        );
        return;
      }
      finish();
      if (data?.type === 'done') resolve(data.info);
      else reject(Error(data?.message || '离线操作没有完成。'));
    };
    // Only send relative hashed bundle names from this release's directory.
    // Never send URLs for API calls, incoming photos or user activity.
    const root = base().href;
    const loaded =
      op === 'start'
        ? performance
            .getEntriesByType('resource')
            .filter((e) => e.name.startsWith(root))
            .map((e) => e.name.slice(root.length))
            .filter((name) => /^assets\/[\w.-]+-[\w-]{8}\.(?:woff2?|js)$/.test(name))
        : [];
    try {
      reset();
      worker.postMessage({ kind: 'mindgap-web', version: release(), op, loaded }, [channel.port2]);
      if (signal) {
        signal.addEventListener('abort', cancel, { once: true });
        window.addEventListener('pagehide', cancel, { once: true });
        if (signal.aborted) cancel();
      }
    } catch (error) {
      finish();
      reject(error);
    }
  });
}
async function refresh() {
  if (!controller()) return;
  try {
    update({ info: await request('status'), problem: '' });
  } catch (e) {
    update({ problem: e instanceof Error ? e.message : '无法检查离线资源。' });
  }
}
function active() {
  if (!controller()) return;
  void refresh();
  if (navigator.serviceWorker.controller?.scriptURL !== workerUrl()) {
    void request('start')
      .then((info) => update({ info }))
      .catch(() => {});
  }
}
function watch(reg: ServiceWorkerRegistration) {
  registration = reg;
  update({ waiting: !!reg.waiting, problem: '' });
  active();
  const installed = new WeakSet<ServiceWorker>();
  function follow(sw: ServiceWorker | null) {
    if (!sw || installed.has(sw)) return;
    installed.add(sw);
    sw.addEventListener('statechange', () => {
      if (sw.state === 'installed' && reg.active) update({ waiting: true, checking: false });
      if (sw.state === 'activated') {
        update({ waiting: false, checking: false });
        active();
      }
      if (sw.state === 'redundant') {
        update({ checking: false, problem: '本次更新未完成。请检查网络和剩余空间后重试。' });
      }
    });
  }
  reg.addEventListener('updatefound', () => follow(reg.installing));
  follow(reg.installing);
  if (reg.active?.state === 'activating') follow(reg.active);
}
const unsupported = '请在支持离线存储的 HTTPS 浏览器中使用，或退出隐私浏览。';
async function register() {
  if (!window.isSecureContext || !navigator.serviceWorker || !('caches' in window)) {
    update({ problem: unsupported });
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register(workerUrl(), {
      scope: base().href,
      updateViaCache: 'none',
    });
    watch(reg);
  } catch {
    // A failed update check must not disable a working offline installation.
    const existing = await navigator.serviceWorker.getRegistration(base().href).catch(() => undefined);
    if (existing?.scope === base().href && existing.active?.scriptURL === workerUrl()) watch(existing);
    else update({ problem: '暂时无法启用离线资源。请联网后重试，或检查浏览器存储权限。' });
  }
}

export function installWeb(): void {
  if (initialized || !packaged()) return;
  initialized = true;
  // Subsets for glyphs a reader has not seen may be missing from a partial
  // install. Choose the device face before rendering, including cold starts,
  // then restore the bundled fonts when the package or connection is ready.
  function selectFonts() {
    document.documentElement.toggleAttribute(
      'data-device-fonts',
      !navigator.onLine && !useStatus.getState().info?.complete,
    );
  }
  selectFonts();
  window.addEventListener('online', selectFonts);
  window.addEventListener('offline', selectFonts);
  useStatus.subscribe((state, previous) => {
    if (state.info?.complete !== previous.info?.complete) selectFonts();
  });
  update({
    installed:
      matchMedia('(display-mode: standalone)').matches ||
      !!(navigator as Navigator & { standalone?: boolean }).standalone,
  });
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    update({ prompt: event as Prompt });
  });
  window.addEventListener('appinstalled', () => update({ prompt: undefined, installed: true }));
  void register();
}
async function promptInstall() {
  const { prompt } = useStatus.getState();
  if (!prompt) return;
  update({ prompt: undefined });
  try {
    await prompt.prompt();
    if ((await prompt.userChoice).outcome === 'accepted') toast('已提交安装请求。');
  } catch {
    toast('请改用浏览器菜单安装。', 'info');
  }
}
async function checkUpdate() {
  update({ checking: true });
  try {
    if (!registration) {
      await register();
      return;
    }
    await registration.update();
    await refresh();
    if (registration.waiting) update({ waiting: true });
    else if (!registration.installing) toast('已是最新版本。');
  } catch {
    toast('无法检查更新，请在联网后重试。', 'info');
  } finally {
    update({ checking: false });
  }
}
function download() {
  task(
    '下载离线包',
    async (progress, signal) => {
      update({ busy: true });
      try {
        const info = await request('fill', progress, signal);
        update({ info, problem: '' });
      } finally {
        update({ busy: false });
        void refresh();
        if (signal.aborted) toast('已取消下载，已完成的文件会保留。', 'info');
      }
    },
    () => toast('离线包已就绪。'),
  );
}
function clear(info: PackageInfo) {
  confirmAction(
    '清理离线资源？',
    '移除约 ' +
      sizeOf(info.optional) +
      ' 的模型、字体等缓存。保留网页入口、笔记、附件和已导入的模型；再次使用相关功能时需要联网。',
    async () => {
      update({ busy: true });
      try {
        const result = await request('clear');
        update({ info: result, problem: '' });
        toast('已清理离线资源。');
      } finally {
        update({ busy: false });
      }
    },
    '清理缓存',
  );
}
function OfflinePanel() {
  const { prompt, installed, problem, info, waiting, busy, checking } = useStatus();
  useEffect(() => {
    void refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  const apple =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const locked = busy || info?.downloading;
  return (
    <div className="stack">
      <div className="stack">
        <div className="between wrap">
          <h3>添加到桌面</h3>
          {installed ? (
            <Badge icon={Check} tone="jade">
              独立窗口
            </Badge>
          ) : prompt ? (
            <Btn small tone="soft" icon={MonitorDown} onClick={() => work(promptInstall)}>
              安装知隙
            </Btn>
          ) : null}
        </div>
        {!installed && (
          <p className="small-text sub">
            {prompt
              ? '独立窗口打开，不下载完整离线包。'
              : apple
                ? '在浏览器中点“分享”，选择“添加到主屏幕”。'
                : '在浏览器菜单中选“安装应用”或“添加到主屏幕”。没有此选项时可直接使用网页。'}
          </p>
        )}
      </div>
      <div className="box stack">
        <div className="between wrap">
          <h3>离线资源</h3>
          {info && (
            <Badge tone={info.complete ? 'jade' : 'iris'}>
              {info.complete ? '已存完整包' : info.downloading ? '下载中' : '按需缓存'}
            </Badge>
          )}
        </div>
        {problem && <Callout tone="peach">{problem}</Callout>}
        {info ? (
          <>
            <div>
              <div className="between wrap small-text">
                <span>已存 {sizeOf(info.saved)}</span>
                <span className="sub">共 {sizeOf(info.total)}</span>
              </div>
              <progress aria-label="已缓存资源" value={info.saved} max={info.total} />
            </div>
            <p className="small-text sub">
              {info.complete
                ? '断网也可打开网页、识别图片和转写录音。账号同步仍需联网。'
                : '默认只缓存网页和用过的资源。下载完整包后，断网也能识别图片、转写录音。建议用 Wi-Fi。'}
            </p>
            {!info.complete && !waiting && !problem && (
              <Btn tone="accent" icon={Download} disabled={locked} onClick={download}>
                下载离线包 · {sizeOf(info.total - info.saved)}
              </Btn>
            )}
          </>
        ) : (
          !problem && (
            <p role="status" className="small-text sub">
              正在准备网页入口…
            </p>
          )
        )}
      </div>
      {waiting && (
        <Callout tone="jade" icon={RefreshCw}>
          新版已就绪。保存后关闭所有知隙网页与独立窗口，再打开即可更新。未变的资源会保留。
        </Callout>
      )}
      <div className="between wrap">
        <Btn
          small
          disabled={locked || waiting}
          spin={checking}
          icon={RefreshCw}
          onClick={() => work(checkUpdate)}
        >
          {waiting ? '等待重新打开' : '检查更新'}
        </Btn>
        {info && info.optional > 0 && (
          <Btn small tone="quiet" disabled={locked} icon={Trash2} onClick={() => clear(info)}>
            清理离线资源
          </Btn>
        )}
      </div>
      <small className="dim">离线包不含个人资料，不能代替备份。</small>
    </div>
  );
}

export function WebOffline() {
  const { info, waiting, problem } = useStatus();
  useEffect(() => {
    if (packaged()) void refresh();
  }, []);
  if (!packaged()) return null;
  const note = waiting
    ? '新版已就绪'
    : problem
      ? '查看离线设置'
      : info?.complete
        ? '离线包已就绪'
        : info
          ? '按需缓存 · 已存 ' + sizeOf(info.saved)
          : '网页端';
  return (
    <Row
      icon={WifiOff}
      title="安装与离线使用"
      sub={note}
      onClick={() => sheet('安装与离线使用', <OfflinePanel />, 's')}
    />
  );
}
