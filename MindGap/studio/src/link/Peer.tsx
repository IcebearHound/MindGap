import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  Bluetooth,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  Crop,
  Download,
  FileArchive,
  FileUp,
  Flag,
  Image,
  Inbox,
  Laptop,
  Link2,
  Link2Off,
  LoaderCircle,
  MessageSquare,
  MonitorSmartphone,
  NotebookPen,
  Paperclip,
  QrCode,
  ScanLine,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { current, readerNotice, type Lesson } from '../core/model.ts';
import { useData, data, getLesson } from '../core/vault.ts';
import { platform, isAndroid, saveAs } from '../core/native.ts';
import { isBusy, player } from '../core/media.ts';
import { sizeOf, clock } from '../core/time.ts';
import { close, sheet, toast, ui, work } from '../core/navigation.ts';
import {
  Toggle,
  Badge,
  Btn,
  Callout,
  confirmAction,
  CourseIcon,
  ErrorLine,
  Field,
  IconBtn,
  Row,
  Section,
  Segments,
  task,
  useLayer,
} from '../ui/common.tsx';
import { ReadCode, Code } from '../network/Code.tsx';
import { bridgeURL, endpoint } from '../network/api.ts';
import { bridgePrefix } from './room.ts';
import { incomingFile } from '../App.tsx';
import { selectLesson } from '../screens/Library.tsx';
import { noteEditor, photoNote, Photo, showNote } from '../ui/Notes.tsx';
import { addReference } from '../ui/Resources.tsx';
import { currentClass, photoCurrent } from './classroom.ts';
import {
  seenInbox,
  setCameraTarget,
  setMarkTarget,
  disconnect,
  useLink,
  startPair,
  manualResponse,
  confirmPair,
  link,
  inFlight,
  clearInbox,
  lineTarget,
  receiveLine,
  cancelPhoto,
  discardPhoto,
  ignorePhoto,
  requestPhoto,
  sendCourse,
  sendPhoto,
  transferPending,
  panelOpener,
  type Inbox as Delivery,
} from './session.ts';
import { webBleSupported, androidBleSupported } from './bluetooth/index.ts';
import { windowsBleSupported } from './windows/index.ts';
import { beginExchange, inspectExchange } from './Exchange.tsx';
import { wifiSupported } from './wifi/index.ts';
import { pressLabel, type FileState, type Lane, type Offer } from './files.ts';
import { Pad, markStatus } from './Pad.tsx';
import { lineStatus, ReceivedLine } from './MarkLine.tsx';
import { MemoEditor, ReceivedPosition } from './Memo.tsx';
import { readMemo } from './position.ts';
import { BoardSend } from './BoardSend.tsx';
import type { PhotoQuestion } from './photoInvite.ts';
import { usePeerPicker } from './usePeerPicker.ts';
import { labels, partnerKind } from '../partner/message.ts';
import { Received } from '../partner/Received.tsx';
import './peer.css';

const known: Record<Offer['kind'], string> = {
  photo: '课堂照片',
  file: '文件',
  lesson: '单节课堂',
  library: '完整资料',
  note: '文字便笺',
  sync: '同步资料',
  reply: '回传结果',
};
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
function CountDown({ until, label = '' }: { until: number; label?: string }) {
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <small className="dim">
      {label}
      {clock(Math.max(0, Math.ceil((until - now) / 1000)))}
    </small>
  );
}
function onPhone() {
  return isAndroid || (platform === 'web' && matchMedia('(pointer:coarse) and (max-width: 820px)').matches);
}

function PairPanel() {
  const s = useLink();
  const [channel, choose] = useState<'wifi' | 'bluetooth' | 'bridge'>(s.mode === 'offline' ? 'wifi' : s.mode);
  const crossing = channel === 'bridge';
  const phone = onPhone();
  const [ble, available] = useState<boolean>();
  const [input, setInput] = useState('');
  const [showJoin, join] = useState(false);
  const busy = !['idle', 'error', 'ready'].includes(s.stage);
  const panel = useRef<HTMLDivElement>(null);
  // A response or a new request can replace a long, scrolled pairing form.
  // Reveal the decision, without moving focus or scrolling on each progress tick.
  const recovery = s.photoDraft?.stage === 'held' ? s.photoDraft : undefined;
  useLayoutEffect(() => {
    panel.current?.scrollIntoView({ block: 'start' });
  }, [s.stage, s.from?.file.id, s.to?.file.id, s.asked, recovery, showJoin]);
  useEffect(() => {
    if (s.stage !== 'ready') return;
    // A picker can return straight to the reconnect screen. Don't expose or
    // offer to reuse the previous pairing code there.
    setInput('');
    join(false);
  }, [s.stage]);
  useEffect(() => {
    if (channel !== 'bluetooth') return;
    let live = true;
    const test = isAndroid
      ? androidBleSupported()
      : platform === 'windows'
        ? windowsBleSupported()
        : Promise.resolve(webBleSupported());
    test
      .then((v) => {
        if (live) available(v);
      })
      .catch(() => {
        if (live) available(false);
      });
    return () => {
      live = false;
    };
  }, [channel]);
  function cancel() {
    disconnect();
    setInput('');
    join(false);
  }
  function enter() {
    const pin = input.trim();
    if (!pin || pin.startsWith('MG1.')) return toast('请使用另一台设备的配对码，不是账号密钥。', 'info');
    if (s.stage === 'display') return void manualResponse(pin);
    if (crossing) return void startPair('bridge', pin);
    if (pin.toUpperCase().startsWith(bridgePrefix))
      return toast('这是跨网接力码。请在两端选择「跨网」。', 'info');
    void startPair(pin.startsWith('MGW1.') ? 'offline' : 'wifi', pin);
  }
  const reader = (answer: boolean) => (
    <div className="stack code-entry">
      <ReadCode accept={setInput} bridge={crossing} />
      <Field
        label={answer ? '填入另一端的回应码' : crossing ? '输入跨网接力码' : '输入配对码'}
        hint={
          answer
            ? '也可以从加入端复制完整回应码。'
            : crossing
              ? '输入另一端「跨网」下的四组字符，或粘贴完整接力码。'
              : '输入 16 位短码，或粘贴 MGW1. 开头的离线邀请。'
        }
      >
        <textarea
          rows={2}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="none"
          name="pair-code"
          maxLength={1650}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={answer ? 'MGW1.…' : 'XXXX-XXXX-XXXX-XXXX'}
        />
      </Field>
      <Btn tone="accent" icon={Link2} disabled={!input.trim()} onClick={enter}>
        {answer ? '核对回应' : crossing ? '加入跨网接力' : '加入连接'}
      </Btn>
    </div>
  );
  return (
    <div className="stack peer-panel" ref={panel}>
      {s.stage === 'ready' ? (
        <Connected />
      ) : !busy ? (
        <>
          {!showJoin && <PhotoRecovery />}
          <ErrorLine message={s.stage === 'error' ? s.status : undefined} />
          <Segments
            label="连接方式"
            value={channel}
            onChange={(v) => {
              if (s.stage === 'error') disconnect();
              choose(v);
              join(false);
              setInput('');
            }}
            options={[
              { id: 'wifi', label: 'Wi-Fi', icon: Wifi },
              { id: 'bluetooth', label: '蓝牙', icon: Bluetooth },
              ...(bridgeURL ? [{ id: 'bridge' as const, label: '跨网', icon: Cloud }] : []),
            ]}
          />
          {channel !== 'bluetooth' ? (
            <>
              {crossing ? (
                <Callout icon={ShieldCheck}>
                  {!showJoin && <b>两台设备不在同一网络？</b>}
                  <p>两端需联网。资料在本机加密，由 Cloudflare 临时转发，不存入账号。请核对六位码。</p>
                </Callout>
              ) : (
                !showJoin && (
                  <>
                    {!recovery && (
                      <div className="pair-steps">
                        <span>
                          <Laptop />
                          <b>电脑发起</b>
                        </span>
                        <i />
                        <QrCode />
                        <i />
                        <span>
                          <Smartphone />
                          <b>手机扫码</b>
                        </span>
                      </div>
                    )}
                    <p>在同一 Wi-Fi 或局域网内，也可以由手机发起。</p>
                  </>
                )
              )}
              {!crossing && !wifiSupported() ? (
                <ErrorLine message="当前浏览器无法建立同网连接。请更新 WebView、使用新版浏览器或尝试蓝牙。" />
              ) : showJoin ? (
                <>
                  {reader(false)}
                  <Btn tone="quiet" onClick={() => join(false)}>
                    返回发起端
                  </Btn>
                </>
              ) : (
                <>
                  <div className="peer-start">
                    <Btn
                      tone={phone ? 'outline' : 'accent'}
                      icon={QrCode}
                      onClick={() => {
                        setInput('');
                        void startPair(crossing ? 'bridge' : endpoint ? 'wifi' : 'offline');
                      }}
                    >
                      {crossing ? '生成接力码' : '发起配对'}
                    </Btn>
                    <Btn tone={phone ? 'accent' : 'outline'} icon={ScanLine} onClick={() => join(true)}>
                      扫码或输码加入
                    </Btn>
                  </div>
                  {!crossing && endpoint && (
                    <Row
                      className="peer-offline"
                      icon={CloudOff}
                      title="无外网，离线配对"
                      sub="互扫两次，或互发离线码"
                      onClick={() => {
                        setInput('');
                        void startPair('offline');
                      }}
                    />
                  )}
                </>
              )}
              {crossing ? (
                <small className="sub">
                  每次接力最多 12 分钟，每份最多 16 MB。双向合计 48 MB，含传输开销。
                </small>
              ) : (
                <small className="sub">
                  {endpoint && 'Cloudflare 只暂存加密的连接信息，资料直传。'}
                  仅与信任的设备配对，核对两屏数字。
                </small>
              )}
              {!showJoin && !crossing && (
                <details className="peer-help">
                  <summary>
                    同一 Wi-Fi 下也连不上？
                    <ChevronDown size={17} />
                  </summary>
                  支持 IPv4 和 IPv6。请确认校园网允许设备互访，或在两端都选择
                  {bridgeURL ? '「跨网」' : '「蓝牙」'}。
                </details>
              )}
              {showJoin && <PhotoRecovery />}
            </>
          ) : (
            <>
              <Callout icon={Bluetooth}>
                {isAndroid
                  ? '点「等待连接」，再在电脑上选择这台手机。'
                  : '在知隙 Android 客户端点「等待连接」，再在这里选择手机。'}
                请核对两屏上的六位数。
              </Callout>
              {ble === false && (
                <ErrorLine
                  message={
                    isAndroid
                      ? '此设备不支持蓝牙低功耗广播或蓝牙未开启。'
                      : platform === 'windows'
                        ? '蓝牙未开启或设备不支持，请使用 Wi-Fi。'
                        : '本浏览器不支持网页蓝牙。请改用支持 Web Bluetooth 的 Chrome / Edge 或 Wi-Fi。'
                  }
                />
              )}
              <Btn
                tone="accent"
                icon={Bluetooth}
                spin={ble === undefined}
                disabled={!ble}
                onClick={() => void startPair('bluetooth')}
              >
                {isAndroid ? '等待连接' : '选择蓝牙手机'}
              </Btn>
              <small className="sub">
                蓝牙适合便笺和小图，每份最多 6 MB。「拍照传送」会压缩大图，传原件请用「发送文件」。
              </small>
            </>
          )}
        </>
      ) : (
        <>
          <div className="between">
            <Badge icon={s.mode === 'bluetooth' ? Bluetooth : s.mode === 'bridge' ? Cloud : Wifi}>
              {s.mode === 'bluetooth'
                ? '蓝牙'
                : s.mode === 'bridge'
                  ? '跨网接力'
                  : s.mode === 'offline'
                    ? '离线配对'
                    : 'Wi-Fi'}
            </Badge>
            {s.mode === 'bluetooth' && s.stage !== 'confirm'
              ? isAndroid && <small className="sub">广播最多 2 分钟</small>
              : s.expires && <CountDown until={s.expires} />}
          </div>
          {s.stage === 'confirm' ? (
            <>
              <h3 className="peer-check">另一台设备也显示这组数字吗？</h3>
              <div className="verify-pin" role="img" aria-label={'核对码 ' + s.token?.split('').join(' ')}>
                <span>{s.token?.slice(0, 3)}</span>
                <span>{s.token?.slice(3)}</span>
              </div>
              <p className="peer-check sub">
                两屏数字一致时，请在两端确认。
                <br />
                若不一致，请取消配对。
              </p>
              <Btn tone="accent" icon={Check} spin={s.checked} onClick={() => void confirmPair()}>
                {s.checked ? '等待另一端确认' : '数字一致，确认连接'}
              </Btn>
            </>
          ) : (
            <>
              {s.token && (
                <Code
                  value={s.token}
                  caption={
                    s.stage === 'respond'
                      ? '回应码 · 让发起端读取'
                      : s.mode === 'offline'
                        ? '离线邀请 · 让加入端读取'
                        : s.mode === 'bridge'
                          ? '接力码 · 让另一端扫码或输入'
                          : '配对码 · 让另一端扫码或输入'
                  }
                />
              )}
              {!s.token && (
                <div className="row">
                  <LoaderCircle className="spin" size={20} />
                  <b>{s.status}</b>
                </div>
              )}
              {s.stage === 'display' && s.mode === 'offline' ? (
                reader(true)
              ) : s.token ? (
                <p className="sub small-text">
                  {s.stage === 'respond'
                    ? '在发起端点「拍摄二维码」或填入回应码。'
                    : s.mode === 'bridge'
                      ? '另一端打开「设备互联 → 跨网 → 扫码或输码加入」。'
                      : '另一端打开「设备互联 → Wi-Fi → 扫码或输码加入」。'}{' '}
                  {s.status}
                </p>
              ) : null}
            </>
          )}
          <Btn tone="quiet" onClick={cancel}>
            取消配对
          </Btn>
        </>
      )}
      {!!s.inbox.length && <Deliveries items={s.inbox} />}
    </div>
  );
}
// A picker, editor or confirmation can outlive the connection that opened it.
function recipient(pairId: string | undefined) {
  if (!pairId || pairId !== useLink.getState().pairId) throw Error('连接已改变。请重新选择接收设备。');
  return link();
}
function PhotoRequest({ asked }: { asked: PhotoQuestion }) {
  return (
    <>
      <div className="between wrap peer-request">
        <b>对方希望你拍张课堂照片</b>
        <Btn tone="quiet" onClick={() => work(() => ignorePhoto(asked))}>
          忽略
        </Btn>
      </div>
      {asked.anchored && <CountDown until={asked.expires} label="邀请剩余 " />}
    </>
  );
}
function PhotoRecovery() {
  const { photoDraft, pairId, asked, to, status } = useLink();
  if (photoDraft?.stage !== 'held') return null;
  const draft = photoDraft;
  const { file, reason } = draft;
  const image = draft.boardOnly ? '板面' : '原图';
  const label = {
    unsent: '照片未发送',
    declined: '对方已拒绝',
    cancelled: '传送已取消',
    unconfirmed: '未确认送达',
  }[reason];
  function resend(invitation?: PhotoQuestion) {
    confirmAction(
      '发给当前配对设备？',
      <div className="stack peer-resend">
        <p>
          {pairId !== draft.pairId && <strong className="bad">连接已改变。</strong>}
          {status}。请确认接收方是刚才核对过六位数的设备。
        </p>
        <div className="row box">
          <Image size={19} />
          <bdi>{file.name}</bdi>
        </div>
        <p>
          {invitation?.anchored
            ? '回复当前邀请，按对方发出这次邀请时的位置对齐。'
            : '作为普通照片发送，按对方收到请求时的位置对齐，不绑定邀请。'}
          对方开启「照片直入本课」时可能自动入课。
          {draft.boardOnly ? '只重发暂存的板面。' : '文件名和画面仍可见。'}
        </p>
      </div>,
      () => {
        recipient(pairId);
        work(() => sendPhoto(file, pairId, invitation, draft));
      },
      invitation?.anchored ? '确认回图' : '确认发送',
      false,
    );
  }
  return (
    <div className="stack box link-status peer-recovery">
      <div role="status">
        <b className="row">
          <Image size={19} />
          {label} · {image}已暂存
        </b>
        <small className="sub">{sizeOf(file.size)} · 刷新或退出应用后丢失</small>
      </div>
      {reason === 'unconfirmed' && <small className="sub">重发前请查看对方收件箱和课堂，避免重复。</small>}
      <div className="actions peer-original">
        <Btn
          icon={Download}
          onClick={() =>
            confirmAction(
              '另存' + image + '？',
              draft.boardOnly
                ? '仅保存校正后的板面，不包含原图。'
                : '原图可能包含拍摄地点、时间和设备信息。请选用安全的保存位置。',
              () => saveAs(file.name, file),
              '另存' + image,
              false,
            )
          }
        >
          另存{image}
        </Btn>
        <Btn
          onClick={() =>
            sheet(
              '暂存的' + image,
              <div className="full-photo">
                <Photo file={file} alt={'暂存的' + image} />
              </div>,
              'xl',
            )
          }
        >
          预览
        </Btn>
        <Btn
          tone="quiet"
          onClick={() =>
            confirmAction(
              '放弃暂存的' + image + '？',
              '放弃后无法从这里找回。不会删除相册或已另存的照片。',
              () => discardPhoto(draft),
              '确认放弃',
            )
          }
        >
          放弃
        </Btn>
      </div>
      {pairId ? (
        <>
          {asked && (
            <div className="peer-retry">
              <PhotoRequest asked={asked} />
              <small className="sub">可用暂存照片回图。放弃暂存后才能另拍或重选。</small>
            </div>
          )}
          <div className="actions peer-replies">
            {asked && (
              <Btn tone="accent" disabled={inFlight(to)} onClick={() => resend(asked)}>
                回复当前邀请
              </Btn>
            )}
            <Btn
              icon={asked ? undefined : Send}
              tone={asked ? 'outline' : 'accent'}
              disabled={inFlight(to)}
              onClick={() => resend()}
            >
              发普通照片
            </Btn>
          </div>
        </>
      ) : (
        <small className="sub">重新配对后可核对并发送，不会自动重发。</small>
      )}
    </div>
  );
}
function Connected() {
  const s = useLink();
  const { asked, invite, pairId, photoDraft } = s;
  const { opening, choose } = usePeerPicker();
  const bridge = s.mode === 'bridge';
  const held = inFlight(s.to) || photoDraft?.stage === 'preparing';
  const photoBusy = opening || held || !!photoDraft;
  useData();
  const target = currentClass();
  const phone = onPhone();
  const recovery = photoDraft?.stage === 'held';
  const photo = (camera: boolean, invitation?: PhotoQuestion) =>
    choose('image/*', (f) => sendPhoto(f, pairId, invitation), camera);
  const board = pairId && !recovery && (
    <Btn
      icon={Crop}
      className="peer-board-action"
      disabled={photoBusy}
      onClick={() => sheet('只发板面', <BoardSend pairId={pairId} asked={asked} phone={phone} />)}
    >
      只发板面
    </Btn>
  );
  function end() {
    if (transferPending())
      return confirmAction(
        '中止传送并断开？',
        (photoDraft?.stage === 'sending'
          ? '本机将暂存未确认送达的' + (photoDraft.boardOnly ? '板面' : '原图') + '。'
          : '') + '未传完的文件、临时看题和未保存的标记补充不会保留。已收完的普通文件仍在收件箱。',
        () => disconnect(),
        '断开',
      );
    disconnect();
  }
  return (
    <>
      <div className="peer-connection">
        <span className="row">
          <ShieldCheck size={18} />
          {s.status} · 加密传输
        </span>
        {bridge && s.expires && <CountDown until={s.expires} />}
        <Btn tone="quiet" icon={Link2Off} onClick={end}>
          断开
        </Btn>
      </div>
      {s.from && <Status lane="from" item={s.from} />}
      <PhotoRecovery />
      {asked && !recovery && (
        <section className="peer-invitation">
          <PhotoRequest asked={asked} />
          <p>请先确认课堂允许拍摄。{asked.anchored && '从这里回图，照片会对齐到对方邀请时的位置。'}</p>
          <div className="actions peer-replies">
            <Btn icon={Camera} tone="accent" disabled={photoBusy} onClick={() => photo(true, asked)}>
              拍照传送
            </Btn>
            {asked.anchored && (
              <Btn icon={Image} disabled={photoBusy} onClick={() => photo(false, asked)}>
                相册回图
              </Btn>
            )}
            {board}
          </div>
        </section>
      )}
      {invite && (
        <section className="peer-invitation">
          <div className="between">
            <b>
              等待回图 · P{invite.spot.page + 1} · {clock(invite.spot.time)}
            </b>
            <IconBtn icon={X} label="取消拍照邀请" onClick={() => work(() => cancelPhoto(invite.id))} />
          </div>
          <CountDown until={invite.expires} label="邀请剩余 " />
          <p>从邀请回图，翻页后仍放到「{invite.spot.title}」的邀请位置。旧版或另发的照片按收到请求时定位。</p>
        </section>
      )}
      {photoDraft?.stage === 'preparing' ? (
        <small role="status" className="sub">
          正在移除照片的拍摄信息…
        </small>
      ) : s.to && !(s.to.file.kind === 'photo' && recovery) ? (
        <Status lane="to" item={s.to} />
      ) : null}
      <div className="peer-actions" role="group" aria-label="课堂互联">
        {pairId && (
          <Btn icon={Flag} tone="soft" onClick={() => sheet('随堂按键', <Pad pairId={pairId} />, 's')}>
            随堂按键
          </Btn>
        )}
        {phone && !asked && !recovery && (
          <Btn icon={Camera} tone="accent" disabled={photoBusy} onClick={() => photo(true)}>
            拍照传送
          </Btn>
        )}
        {!phone && !asked && (
          <Btn icon={Smartphone} tone="accent" onClick={() => work(askPhoto)}>
            {invite ? '在此重新邀请' : '请手机拍照'}
          </Btn>
        )}
        {!asked && board}
      </div>
      <small className="sub peer-privacy">
        传照片会移除拍摄信息。直接传送保留画面和文件名，「发送文件」保留原件。
      </small>
      {target && (
        <section className="peer-receiving" aria-label={'自动接收至' + target.title}>
          <div className="peer-course">
            <BookOpen size={18} />
            <b>
              自动接收至「<bdi>{target.title}</bdi>」
            </b>
          </div>
          <div className="peer-direct">
            <Toggle
              title="照片直入本课"
              checked={s.cameraTarget === target.id}
              onChange={(yes) => setCameraTarget(yes ? target.id : undefined)}
              sub="回图按邀请时的页码和秒数，其他照片按收到请求时的位置。"
            />
            {s.cameraTarget && (
              <small className="sub">
                仅接收照片通道的 JPG、PNG、WebP。
                {s.mode === 'bluetooth'
                  ? '每张最多 6 MB。'
                  : bridge
                    ? '每张最多 16 MB，计入接力流量。'
                    : '每张最多 16 MB，本次连接合计最多 64 MB。'}
              </small>
            )}
          </div>
          <div className="peer-stamp">
            <Toggle
              title="标记直入本课"
              checked={s.markTarget === target.id}
              onChange={(yes) => setMarkTarget(yes ? target.id : undefined)}
              sub="只回传页码和秒数，不含课名。补充文字需另行确认。"
            />
          </div>
          <small className="sub">切换课堂或断开连接即关闭。</small>
        </section>
      )}
      <div className="peer-share" role="group" aria-label="发送资料">
        <div className="peer-tools">
          <Btn tone="quiet" icon={Image} disabled={photoBusy} onClick={() => photo(false)}>
            传送照片
          </Btn>
          <Btn
            tone="quiet"
            icon={FileUp}
            disabled={held || opening}
            onClick={() => choose('', (f) => recipient(pairId).offer(f, 'file'))}
          >
            发送文件
          </Btn>
          <Btn tone="quiet" icon={MessageSquare} disabled={held} onClick={sendMemo}>
            发送便笺
          </Btn>
        </div>
        <div className="peer-library">
          <Btn icon={BookOpen} disabled={held} onClick={sendLibrary}>
            传课堂与进度
          </Btn>
          <Btn icon={ArrowLeftRight} disabled={held} onClick={beginExchange}>
            双向同步
          </Btn>
        </div>
      </div>
      <details className="peer-help">
        <summary>
          传输上限与临时收件
          <ChevronDown size={17} />
        </summary>
        请保持两端在前台。
        {bridge
          ? 'Cloudflare 只转发加密内容，每份最多 16 MB，双向合计 48 MB（含开销）。'
          : s.mode === 'bluetooth'
            ? '每份不超过 6 MB，大图会压缩。'
            : '单个文件最多 512 MB。'}
        在课堂讲解中可「请对方看题」。断开即清除未保存的看题和标记补充。
      </details>
    </>
  );
}
export async function askPhoto() {
  if (useLink.getState().stage !== 'ready') {
    openLink();
    return;
  }
  await requestPhoto();
}
function Status({ item, lane }: { item: FileState; lane: Lane }) {
  const from = lane === 'from';
  const pending = from && item.state === 'waiting';
  const delivered = item.state === 'delivered';
  const mark = item.file.mark;
  const line = !!item.file.markFor;
  const partner = partnerKind(item.file);
  const photo = from && item.file.kind === 'photo';
  const recent = useLink((s) => (!from && line ? s.recentMark : undefined));
  const target = useLink((s) => (from && line ? lineTarget(s, item.file) : undefined));
  const spot = useLink((s) => (photo ? s.fromSpot : undefined));
  const pendingMark = useLink((s) => (from && mark ? s.pendingMark : undefined));
  const shot = useLink((s) =>
    from && item.state === 'delivered' && s.saved?.delivery === item.file.id ? s.saved : undefined,
  );
  const delivery = useLink((s) =>
    from && item.state === 'delivered' ? s.inbox.find((i) => i.offer.id === item.file.id) : undefined,
  );
  const exchange = delivery && (delivery.offer.kind === 'sync' || delivery.offer.kind === 'reply');
  if (line && delivery) return <ReceivedLine item={delivery} key={delivery.offer.id} />;
  const names = {
    waiting: from ? (mark ? '请核对要标记的课堂' : '对方想发给你') : '等待对方接收',
    progress: from
      ? '正在接收'
      : item.file.kind === 'photo' && item.bytes === item.file.size
        ? '等待送达确认'
        : '正在发送',
    delivered: from ? '已放入收件箱' : '已送达对方收件箱',
    declined: '已拒绝',
    cancelled: '传送已取消',
    failed: item.file.photoFor ? '回图未送达，请核对邀请是否有效' : '传送中断，请检查连接和收件箱空间',
  };
  return (
    <div className="stack box link-status" role="status" data-state={item.state}>
      <div className="row peer-transfer">
        <span className="row-icon">
          {delivered ? <CheckCircle2 size={19} /> : from ? <ArrowDownToLine size={18} /> : <Send size={17} />}
        </span>
        <div className="item-text">
          <b className={pending ? undefined : 'clamp'} dir="auto">
            {line
              ? '标记补充'
              : mark
                ? '随堂按键 · ' + pressLabel[mark]
                : partner
                  ? labels[partner]
                  : item.file.name}
          </b>
          <small>
            {shot
              ? (line ? '已补到原标记' : '已存入课堂') + ' · P' + (shot.page + 1) + ' · ' + clock(shot.time)
              : line && !from
                ? lineStatus(item, recent)
                : mark
                  ? !from
                    ? markStatus(item)
                    : item.state === 'failed'
                      ? '标记未确认，请核对课堂与连接'
                      : names[item.state]
                  : names[item.state] + ' · ' + sizeOf(item.file.size)}
          </small>
        </div>
        {shot ? (
          <Btn
            small
            icon={NotebookPen}
            onClick={() => work(() => showNote(getLesson(shot.lesson), shot.note))}
          >
            查看笔记
          </Btn>
        ) : (
          delivery && (
            <Btn
              small
              tone={exchange ? 'soft' : 'quiet'}
              onClick={() => (exchange ? inspectExchange(delivery) : showItem(delivery))}
            >
              {exchange ? '核对资料' : '查看'}
            </Btn>
          )
        )}
        {!pending && inFlight(item) && !(mark && item.state === 'progress') && (
          <IconBtn icon={X} label="取消传送" onClick={() => work(() => link().stop(lane, 'cancelled'))} />
        )}
      </div>
      {!mark && item.state === 'progress' && <progress value={item.bytes} max={item.file.size} />}
      {spot && (inFlight(item) || item.state === 'delivered') && (
        <small className="sub">
          {item.file.photoFor ? '邀请时' : '收到请求时'} · {spot.title}
          {!shot && (
            <>
              {' '}
              · P{spot.page + 1} · {clock(spot.time)}
            </>
          )}
        </small>
      )}
      {!from && item.file.photoFor && item.state === 'delivered' && (
        <small className="sub">已回图。是否存入课堂，请在对方设备查看。</small>
      )}
      {pendingMark && item.state === 'waiting' && (
        <small className="sub">
          放到「{pendingMark.title}」P{pendingMark.at.page + 1} · {clock(pendingMark.note.time)}
          ，向对方回传页码和秒数。
        </small>
      )}
      {target && item.state === 'waiting' && (
        <small className="sub">
          「{target.spot.title}」P{target.spot.page + 1} · {clock(target.spot.time)}
          。接收后先看文字，不会自动保存。
        </small>
      )}
      {from && partner && item.state === 'waiting' && (
        <small className="sub">
          仅接收文字。查看后再决定是否{partner === 'question' ? '答复' : '保存到问答'}。
        </small>
      )}
      {pending && (
        <div className="actions peer-decision">
          <Btn onClick={() => work(() => link().stop(lane, 'declined'))}>拒绝接收</Btn>
          <Btn
            icon={mark ? Flag : Download}
            tone="accent"
            onClick={() => work(() => (line ? receiveLine(item.file) : link().accept(item.file.id)))}
          >
            {mark
              ? '确认标记'
              : line
                ? '接收并查看补充'
                : '接收' + (partner ? labels[partner] : known[item.file.kind])}
          </Btn>
        </div>
      )}
    </div>
  );
}
function sendMemo() {
  const { pairId } = useLink.getState();
  sheet('发送便笺', <MemoEditor send={(file) => recipient(pairId).offer(file, 'note')} />);
}
function sendLibrary() {
  if (isBusy()) return toast('请先停止并保存录音。', 'info');
  const { pairId } = useLink.getState();
  function start(id?: string) {
    const send = () => {
      task('整理资料', (progress, signal) => {
        recipient(pairId);
        return sendCourse(id, progress, signal);
      });
    };
    confirmAction(
      id ? '发送这节课？' : '发送全部学习资料？',
      (id
        ? '包含该课的附件、笔记、对话、作答与关联日程。'
        : '包括全部课件、照片、录音、笔记、对话、练习、日程、画像和日报。请只发给自己的设备。对方可在接收后选择合并或恢复。') +
        readerNotice(data().lessons.filter((l) => !id || l.id === id)),
      () => {
        close(picker);
        send();
      },
      '发送',
      false,
    );
  }
  const picker = sheet(
    '传课堂与进度',
    <div>
      <Row
        title="全部学习资料"
        sub="发送完整学习包，接收端可核对并恢复"
        icon={FileArchive}
        onClick={() => start()}
      />
      <hr />
      {data().lessons.map((l) => (
        <Row
          key={l.id}
          lead={<CourseIcon lesson={l} />}
          title={l.title}
          sub={l.course + ' · ' + l.notes.length + ' 条笔记'}
          onClick={() => start(l.id)}
        />
      ))}
    </div>,
  );
}
function Deliveries({ items }: { items: Delivery[] }) {
  return (
    <section className="peer-inbox">
      <Section title="收件箱" count={items.length} icon={Inbox} />
      <small className="sub">看题和标记补充仅在本次连接中保留。其他收件请在关闭应用前保存。</small>
      {items.map((item) => {
        const partner = partnerKind(item.offer);
        return (
          <Row
            key={item.offer.id}
            title={
              <span className="clamp" dir="auto">
                {item.offer.markFor ? '标记补充' : partner ? labels[partner] : item.file.name}
              </span>
            }
            sub={
              (partner || item.offer.markFor ? '临时文字' : known[item.offer.kind]) +
              ' · ' +
              sizeOf(item.file.size) +
              ' · ' +
              new Date(item.received).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
            }
            icon={
              item.offer.kind === 'photo'
                ? Image
                : item.offer.kind === 'note' || partner
                  ? MessageSquare
                  : FileArchive
            }
            onClick={() => showItem(item)}
          />
        );
      })}
    </section>
  );
}
export function viewReply(item: Delivery) {
  if (ui().layers.at(-1)?.title === labels.answer) return;
  const s = useLink.getState();
  const received = s.inbox.find((i) => i.file === item.file);
  if (
    s.stage !== 'ready' ||
    !received ||
    received.pairId !== s.pairId ||
    partnerKind(received.offer) !== 'answer'
  )
    return toast('答复已移除或连接已结束。', 'info');
  showItem(received);
}
function showItem(item: Delivery) {
  seenInbox(item.offer.id);
  if (item.offer.markFor) return sheet('核对标记补充', <ReceivedLine item={item} standalone />);
  const partner = partnerKind(item.offer);
  if (partner) return sheet(labels[partner], <Received item={item} />);
  sheet('收到的' + known[item.offer.kind], <OpenItem item={item} />);
}
function OpenItem({ item }: { item: Delivery }) {
  const { file, offer, spot } = item;
  const layer = useLayer(),
    w = useData();
  const invited = !!offer.photoFor;
  const l = w.lessons.find((row) => row.id === spot?.lesson) ?? (invited ? undefined : current(w));
  const position = invited
    ? l && spot && photoCurrent(spot, l)
      ? { page: spot.page, time: spot.time, verifyPhoto: () => photoCurrent(spot, getLesson(spot.lesson)) }
      : undefined
    : l && spot && l.id === spot.lesson && l.slides[spot.page]
      ? {
          time: Math.min(isBusy() && player().id === l.id ? player().time : l.duration, spot.time),
          page: spot.page,
        }
      : undefined;
  const place = position ? ' · P' + (position.page + 1) + ' · ' + clock(position.time) : '';
  const isMemo = offer.kind === 'note';
  const isPicture =
    !isMemo &&
    (offer.kind === 'photo' ||
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|gif|heic|avif|webp)$/i.test(file.name));
  const [memo, setMemo] = useState<Awaited<ReturnType<typeof readMemo>>>();
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (isMemo) void readMemo(file).then(setMemo, (error) => setProblem(error.message));
  }, [file, isMemo]);
  function keep(target: Lesson) {
    if (isBusy() && player().id !== target.id) throw Error('正在录音，请先使用正在进行的课堂。');
    const place = target.id === l?.id ? position : undefined;
    if (isPicture) photoNote(target, file, false, place);
    else if (isMemo) {
      if (memo && !memo.position) noteEditor(target, { text: memo.text, place });
    } else {
      addReference(target.id, file);
      close(layer);
    }
  }
  const usable =
    /\.(mgpack|mglegacy|events|ics|json|mp3|wav|m4a|aac|webm|ogg|flac|srt|vtt|pptx|pdf|md|markdown|lens|txt)$/i.test(
      file.name,
    );
  const store = isPicture || isMemo;
  return (
    <div className="stack peer-item">
      <div>
        <h3 dir="auto">{file.name}</h3>
        <small className="sub">{sizeOf(file.size)} · 来自已配对设备</small>
      </div>
      {(offer.kind === 'sync' || offer.kind === 'reply') && (
        <Btn tone="accent" icon={ArrowLeftRight} onClick={() => inspectExchange(item)}>
          核对资料
        </Btn>
      )}
      {['library', 'sync', 'reply'].includes(offer.kind) && (
        <small className="sub">学习包本身没有口令。另存时请妥善保管，勿公开分享。</small>
      )}
      {isPicture && (
        <div className="peer-photo">
          <Photo file={file} alt="收到的课堂照片" />
        </div>
      )}
      {problem && <ErrorLine message={problem} />}
      {memo && <p className="box pre memo-body">{memo.text}</p>}
      {memo?.position && <ReceivedPosition at={memo.position} />}
      {!store && usable && (
        <Btn
          tone={offer.kind === 'reply' || offer.kind === 'sync' ? 'soft' : 'accent'}
          icon={BookOpen}
          onClick={() => work(() => incomingFile(file))}
        >
          {/\.mgpack$/i.test(file.name) ? '查看学习包并合并' : '导入知隙'}
        </Btn>
      )}
      {invited && !position && (
        <Callout tone="peach">
          原课堂、课件或录音已变化，无法放回邀请位置。
          {isBusy() ? (
            '请先保存录音，再手动选择课堂。'
          ) : (
            <Btn small onClick={() => selectLesson('选择接收课堂', (target) => work(() => keep(target)))}>
              手动选择课堂和位置
            </Btn>
          )}
        </Callout>
      )}
      {l && (!invited || position) && (!isMemo || (memo && !memo.position)) && (
        <div>
          <Row
            icon={store ? NotebookPen : Paperclip}
            title={
              invited && l.id !== currentClass()?.id
                ? '放回邀请课堂'
                : store
                  ? '放入当前课堂'
                  : '保存为课堂附件'
            }
            sub={
              (invited ? '邀请时 · ' : offer.kind === 'photo' && position ? '收到请求时 · ' : '') +
              l.title +
              (store ? place : '')
            }
            onClick={() => work(() => keep(l))}
          />
          {w.lessons.length > 1 && !isBusy() && (
            <Row
              icon={BookOpen}
              title="选择其他课堂"
              onClick={() => selectLesson('选择接收课堂', (target) => work(() => keep(target)))}
            />
          )}
        </div>
      )}
      <div className="between wrap">
        <Btn icon={Download} onClick={() => work(() => saveAs(file.name, file))}>
          另存文件
        </Btn>
        <Btn
          tone="quiet"
          icon={Trash2}
          small
          onClick={() =>
            confirmAction(
              '移出收件箱？',
              '已保存进课堂的内容不会受到影响。',
              () => {
                clearInbox(offer.id);
                close(layer);
              },
              '移出',
            )
          }
        >
          移出收件箱
        </Btn>
      </div>
    </div>
  );
}
