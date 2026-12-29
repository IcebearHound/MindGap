import { Inbox, Link2, MonitorSmartphone, Send } from 'lucide-react';
import { close, sheet, ui, work } from '../core/navigation.ts';
import { bridgeURL } from '../network/api.ts';
import { Badge, Btn } from '../ui/common.tsx';
import { onDemand } from '../ui/onDemand.tsx';
import { panelOpener, requestPhoto, useLink, type Inbox as Delivery } from './session.ts';
import './peer.css';

const PairPanel = onDemand(() => import('./Peer.tsx'));

export function openLink() {
  if (ui().layers.at(-1)?.title === '设备互联') return;
  if (ui().layers.at(-1)?.title === '课堂工具') close();
  sheet('设备互联', <PairPanel />, 'm');
}
panelOpener(openLink);
function attention(s: ReturnType<typeof useLink.getState>) {
  return (
    s.photoDraft?.stage === 'held' ||
    !!s.asked ||
    s.stage === 'confirm' ||
    s.from?.state === 'waiting' ||
    s.inbox.some((i) => !i.seen)
  );
}
export function LinkShortcut({ always = false }: { always?: boolean }) {
  const active = useLink((s) => s.stage !== 'idle' && s.stage !== 'error'),
    ready = useLink((s) => s.stage === 'ready'),
    unread = useLink(attention);
  if (!always && !active && !unread) return null;
  return (
    <button
      className={'ico-btn peer-quick ' + (ready ? 'linked' : '')}
      aria-label="设备互联"
      title="设备互联"
      type="button"
      onClick={openLink}
    >
      {ready ? <Link2 size={19} /> : <MonitorSmartphone size={19} />}
      {unread && <i />}
    </button>
  );
}
export function DirectCard() {
  const s = useLink();
  const ready = s.stage === 'ready',
    title = ready
      ? s.status
      : s.stage === 'idle' || s.stage === 'error'
        ? '连接手机或电脑'
        : s.stage === 'confirm'
          ? '核对连接'
          : '继续配对';
  return (
    <section className="surface pad cloud-card direct-card">
      <div className="row">
        <span className="sync-symbol">
          <MonitorSmartphone size={27} />
        </span>
        <div className="item-text">
          <h2>设备互联</h2>
          <small>{ready ? s.status : bridgeURL ? 'Wi-Fi · 蓝牙 · 跨网' : 'Wi-Fi · 蓝牙'}</small>
        </div>
        <Badge tone={ready ? 'jade' : 'iris'}>{ready ? '已连接' : '免账号'}</Badge>
      </div>
      <p className="sub">
        {ready
          ? '在课堂讲解中点「请对方看题」，也可以互传照片、文件和整节课。'
          : '手机拍板书，电脑接着记。同网或蓝牙可直传。' +
            (bridgeURL ? '两端不在同一网络时，可选加密接力。' : '')}
      </p>
      <div className="actions">
        <Btn tone="accent" icon={ready ? Send : Link2} onClick={openLink}>
          {ready ? '传送资料' : title}
        </Btn>
        {!!s.inbox.length && (
          <Btn tone="quiet" icon={Inbox} onClick={openLink}>
            收件箱 {s.inbox.length}
          </Btn>
        )}
      </div>
    </section>
  );
}

export async function askPhoto() {
  if (useLink.getState().stage !== 'ready') {
    openLink();
    return;
  }
  await requestPhoto();
}

export function viewReply(item: Delivery) {
  work(async () => {
    const panel = await import('./Peer.tsx');
    panel.viewReply(item);
  });
}
