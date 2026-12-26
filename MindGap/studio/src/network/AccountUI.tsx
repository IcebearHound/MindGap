import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Cloud,
  CloudCheck,
  FolderSync,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { hasAnswerSources, readerNotice, type Workspace } from '../core/model.ts';
import { sizeOf } from '../core/time.ts';
import { close, work, toast, sheet } from '../core/navigation.ts';
import {
  Badge,
  Btn,
  Callout,
  confirmAction,
  ErrorLine,
  Field,
  Form,
  Row,
  Segments,
  task,
  Toggle,
  useLayer,
} from '../ui/common.tsx';
import { ReadCode, Code } from './Code.tsx';
import { authenticate, keyCard } from './account.ts';
import { ChangeList, Conflicts, Overview } from './Review.tsx';
import { comparison } from './changes.ts';
import { reconcile, type Choice, type Decisions } from './reconcile.ts';
import {
  automate,
  disconnectAccount,
  perform,
  peek,
  scopeFor,
  setAccount,
  useCloud,
  type Preview,
} from './sync.ts';
import { ClassroomSelect } from './ClassroomSelect.tsx';
import { attachmentSize } from './scope.ts';
import { endpoint } from './api.ts';
import './network.css';

const shortDate = (n: number) =>
  new Date(n).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
export function loginSheet(mode: 'login' | 'register' = 'login') {
  sheet('知隙账号', <SignIn start={mode} />);
}
function SignIn({ start }: { start: 'login' | 'register' }) {
  const [mode, switchTo] = useState(start);
  const [card, setCard] = useState('');
  const [name, setName] = useState(''),
    [saved, approve] = useState(false),
    [remember, setRemember] = useState(false);
  const signup = mode === 'register';
  function reset() {
    setCard('');
    approve(false);
  }
  return (
    <Form
      label={signup ? (card ? '创建账号' : '生成账号密钥') : '登录'}
      icon={signup ? UserPlus : KeyRound}
      disabled={signup && !!card && !saved}
      onSubmit={async () => {
        if (signup && !card) {
          setCard(keyCard(name));
          return false;
        }
        if (signup && !saved) throw Error('请先妥善保存账号密钥。');
        const result = await authenticate(mode, card);
        await setAccount(result, remember);
        toast('已登录 ' + result.name + '。核对资料后再开始首次同步。', 'ok', {
          label: '核对资料',
          fn: syncPreview,
        });
      }}
    >
      <Segments
        options={[
          { id: 'login', label: '登录' },
          { id: 'register', label: '创建账号' },
        ]}
        value={mode}
        onChange={(v) => {
          switchTo(v);
          reset();
        }}
        label="知隙账号"
      />
      {signup ? (
        <>
          {!card ? (
            <>
              <Field label="账号名" hint="4–32 位字母、数字或下划线，不使用邮箱或学号。">
                <input
                  required
                  value={name}
                  data-focus
                  onChange={(e) => setName(e.target.value)}
                  maxLength={32}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="给学习空间取个名字"
                />
              </Field>
              <Callout icon={KeyRound}>
                知隙用一把随机密钥登录和解密。下一步会在本机生成，妥善保存后再创建账号。
              </Callout>
            </>
          ) : (
            <>
              <div className="between">
                <b className="cut">@{card.split('.')[1]}</b>
                <Btn small tone="quiet" onClick={reset}>
                  换个名字
                </Btn>
              </div>
              <Code value={card} caption="账号密钥 · 仅展示这一次" secret />
              <Callout icon={KeyRound} tone="peach">
                新设备需要这把密钥。任何拿到它的人都能登录并读写你的云端资料。请保存在密码管理器中，勿分享或投屏；丢失后无法找回。
              </Callout>
              <label className="row login-confirm">
                <input type="checkbox" checked={saved} onChange={(e) => approve(e.target.checked)} />
                我已妥善保存账号密钥
              </label>
            </>
          )}
        </>
      ) : (
        <>
          <Field label="账号密钥" hint="包含账号名与密钥，不需要另输密码。">
            <input
              type="password"
              aria-label="账号密钥"
              required
              value={card}
              onChange={(e) => setCard(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              placeholder="MG1.账号名.…"
            />
          </Field>
          <ReadCode accept={setCard} credential />
        </>
      )}
      {(!signup || card) && (
        <Toggle
          title="信任这台设备"
          checked={remember}
          onChange={setRemember}
          sub="在这台设备保留登录，最长 30 天。公用设备请关闭。"
        />
      )}
      <small className="sub">
        账号由 Cloudflare 提供存储。登录只发送账号名和验证凭据，不会自动上传课堂。退出仍保留本机的学习资料。
      </small>
    </Form>
  );
}
export function accountManager() {
  if (!useCloud.getState().session) return loginSheet();
  sheet('账号与同步', <AccountOptions />);
}
function AccountOptions() {
  const { session, auto, remember, receipt, busy } = useCloud();
  const id = useLayer();
  if (!session) return <Callout>已退出账号，仍可使用本机课堂。</Callout>;
  async function quit(mode: 'logout' | 'revoke' | 'forget' | 'delete', key?: string) {
    await disconnectAccount(mode, key);
    close(id);
    toast(
      mode === 'delete'
        ? '云端账号已删除。本机资料仍在。'
        : mode === 'forget'
          ? '已清除本机登录。'
          : '已退出账号。',
    );
  }
  return (
    <div className="stack">
      <div className="row">
        <span className="sync-symbol">
          <CloudCheck />
        </span>
        <div className="item-text">
          <b className="cut">@{session.name}</b>
          <small>
            {remember ? '保留登录至 ' + shortDate(session.expires) : '本次会话登录'} ·{' '}
            {receipt ? '云端版本 ' + receipt.revision : '等待首次同步'}
          </small>
        </div>
      </div>
      <Btn
        tone="soft"
        icon={RefreshCw}
        disabled={busy}
        onClick={() => {
          close(id);
          syncPreview();
        }}
      >
        立即同步
      </Btn>
      <Toggle
        title="自动同步"
        checked={auto}
        onChange={(value) => work(() => automate(value))}
        disabled={!receipt || busy}
        sub={
          receipt
            ? '在首页、资料库、接力或画像页空闲时同步，包括已确认删除的内容。遇到冲突会暂停，等你选择。'
            : '先手动同步一次，确认两端使用的是同一份资料。'
        }
      />
      <small className="sub">
        点「立即同步 →
        选择课堂」可暂停部分课堂，不会删除原件。日程、画像和日报也会同步。提醒、阅读外观和本地模型留在设备上。每个账号的单次快照上限为
        128 MiB，免费总空间按需分配。
      </small>
      <div>
        <Row
          icon={LogOut}
          title="退出此设备"
          sub="保留本地课堂，撤销此端的登录"
          onClick={() =>
            confirmAction(
              '退出此设备？',
              '先核对账号密钥是否保存在安全处。退出后本机仍可打开已下载的资料。',
              () => quit('logout'),
              '退出',
              false,
            )
          }
        />
        <Row
          icon={Smartphone}
          title="退出所有设备"
          sub="让此账号的全部登录失效"
          onClick={() =>
            confirmAction(
              '退出所有登录？',
              '其他设备将无法再同步，需重新使用账号密钥登录。已经下载的文件不会被远程删除。',
              () => quit('revoke'),
              '全部退出',
            )
          }
        />
        <Row
          icon={Trash2}
          title="注销云端账号"
          sub="需再次输入账号密钥"
          onClick={() =>
            sheet(
              '永久注销云端账号',
              <Form danger label="永久注销" onSubmit={(fd) => quit('delete', String(fd.get('key')))}>
                <Callout tone="peach">
                  将立即移除 @{session.name} 的云端资料、账号与所有会话，无法撤销。本机资料不变。
                </Callout>
                <Field label="输入完整账号密钥确认">
                  <input required name="key" type="password" autoComplete="off" />
                </Field>
              </Form>,
            )
          }
        />
      </div>
      <Btn
        small
        tone="quiet"
        onClick={() =>
          confirmAction(
            '仅清除本机登录？',
            '适合离线时使用。服务器端会话在到期前仍有效。本机课程、笔记和附件不会被删除。',
            () => quit('forget'),
            '清除登录',
          )
        }
      >
        离线时仅清除本机登录
      </Btn>
    </div>
  );
}
export function syncPreview() {
  if (!useCloud.getState().session) return loginSheet();
  task(
    '检查两端资料',
    (progress, signal) => peek(progress, signal),
    (preview) => sheet('核对同步内容', <SyncPreview view={preview} />, 'l'),
  );
}
function SyncPreview({ view: initial }: { view: Preview }) {
  const id = useLayer();
  const [view, update] = useState(initial);
  const { session, remote } = view;
  const scope = useMemo(() => scopeFor(view), [view]);
  const { local, other, base } = scope;
  const partial = scope.held.size > 0;
  const [plan, select] = useState<'merge' | Choice>('merge');
  const [decisions, choose] = useState<Decisions>(new Map());
  function saved(next: Preview) {
    select('merge');
    choose(new Map());
    update(next);
  }
  const calculated = useMemo(
    () => (other ? reconcile(base, local, other, decisions) : null),
    [base, local, other, decisions],
  );
  const desired = !other ? local : plan === 'merge' ? calculated?.result : plan === 'device' ? local : other;
  const changes = useMemo(() => comparison(local, other, desired), [local, other, desired]);
  const { bytes, issue, needsUpgrade } = useMemo(() => {
    if (!desired) return {};
    try {
      const { cloud } = scope.assemble(desired);
      return { bytes: attachmentSize(cloud), needsUpgrade: hasAnswerSources(cloud.lessons) };
    } catch (error) {
      return { issue: error instanceof Error ? error.message : '请先核对资料。' };
    }
  }, [scope, desired]);
  const blocked = !!issue || (bytes !== undefined && bytes > remote.head.limit);
  const conflicts = calculated?.conflicts ?? [];
  const pending = (plan === 'merge' && calculated?.pending) || 0;
  const name = remote.doc ? remote.doc.device + ' · ' + shortDate(remote.doc.stamp) : '尚无云端资料';
  const launch = (value: Workspace) =>
    task(
      '同步资料',
      (progress, signal) => perform(view, value, progress, signal),
      (message) => {
        close(id);
        toast(message);
      },
      false,
    );
  function sync() {
    if (!desired || pending || blocked) return;
    const value = desired;
    if (plan === 'merge' && other && changes?.removed && !view.pristine) {
      return confirmAction(
        '同步也会移除内容',
        '两端合计有 ' +
          changes.removed +
          ' 项将移除。请查看变更明细，确认不再需要这些资料，或先导出完整备份。',
        () => {
          launch(value);
        },
        '确认并同步',
      );
    }
    if (plan === 'merge' || !other) return launch(value);
    const target = plan === 'device' ? '云端' : '本机';
    confirmAction(
      '覆盖' + target + '资料？',
      '将以' +
        (plan === 'device' ? '本机' : '云端') +
        (partial ? '为准。仅替换参与同步的资料，不动暂停项。所选范围内未包含的' : '为准，未包含的') +
        target +
        '学习资料会被移除。请先导出要保留的内容。',
      () => {
        launch(value);
      },
      '确认覆盖',
    );
  }
  return (
    <div className="stack sync-preview">
      <div className="between wrap">
        <Badge tone="jade" icon={ShieldCheck}>
          本机加密 · @{session.name}
        </Badge>
        <small className="sub">{name}</small>
      </div>
      <ClassroomSelect view={view} saved={saved} bytes={bytes} issue={issue} />
      <Overview left={local} right={other} result={desired} />
      {other && (
        <Segments
          label="同步方式"
          value={plan}
          onChange={select}
          options={[
            { id: 'merge', label: '合并两端' },
            { id: 'cloud', label: '以云端为准' },
            { id: 'device', label: '以本机为准' },
          ]}
        />
      )}
      {plan === 'merge' ? (
        <>
          {!!calculated?.problem && (
            <ErrorLine message={calculated.problem + ' 请分别备份后，选择保留的一端。'} />
          )}
          {conflicts.length ? (
            <Conflicts conflicts={conflicts} choose={choose} />
          ) : (
            !blocked &&
            !calculated?.problem && (
              <Callout tone="jade" icon={ShieldCheck}>
                {!other
                  ? partial
                    ? '首次同步，只上传所选课堂和其他参与同步的资料。'
                    : '首次同步，完整资料将加密后上传到你的账号。'
                  : view.pristine
                    ? '本机只有初始示例，将按云端的资料与阅读位置接着学。'
                    : base
                      ? partial
                        ? '将合并参与同步的新增、修改和移除，不动暂停项。'
                        : '已核对上次同步后的新增、修改和移除，两端会更新到同一版本。'
                      : '首次合并会保留两边新增的内容，不把缺少的条目当作删除。'}
              </Callout>
            )
          )}
        </>
      ) : (
        <Callout tone="peach">
          {plan === 'cloud'
            ? '用云端版替换本机学习资料。本机独有修改将被移除。'
            : '用本机版替换云端快照，其他设备接下来会看到变更。'}
          {partial && '只替换所选范围，不动暂停项。'}
        </Callout>
      )}
      {!pending && <ChangeList value={changes} />}
      <small className="sub">
        {partial
          ? '其余日程、归档日报和画像也会同步。'
          : '含课件、录音、照片、笔记、对话、练习、日程、归档日报和画像。'}
        请确认有权上传。
        {needsUpgrade && readerNotice}
      </small>
      <div className="between wrap">
        <span className="sub small-text">当前云端占用 {sizeOf(remote.head.size)}</span>
        <Btn tone="accent" icon={FolderSync} disabled={!desired || !!pending || blocked} onClick={sync}>
          确认同步
        </Btn>
      </div>
    </div>
  );
}
export function AccountRow() {
  const { session, receipt, busy } = useCloud();
  return (
    <Row
      icon={Cloud}
      title={session ? '@' + session.name : '知隙账号与云同步'}
      sub={
        session
          ? busy
            ? '同步中…'
            : receipt
              ? '最近同步 ' + shortDate(receipt.at)
              : '尚未同步 · 核对资料'
          : '在手机、电脑和网页上接着学'
      }
      onClick={() => accountManager()}
    />
  );
}
export function CloudCard() {
  const { session, receipt, busy, auto, problem, notice, selection } = useCloud();
  return (
    <section className="surface pad cloud-card">
      <div className="row">
        <span className="sync-symbol">
          <Cloud size={27} />
        </span>
        <div className="item-text">
          <h2>云同步</h2>
          <small className="cut">{session ? '@' + session.name : '知隙账号 · Cloudflare'}</small>
        </div>
        {session ? <Badge tone="jade">{auto ? '自动' : '手动'}</Badge> : <Badge tone="gray">未登录</Badge>}
      </div>
      <p className="sub">
        {!endpoint
          ? '离线版本，可通过设备直传与学习包互传。'
          : !session
            ? '将课堂和学习进度加密后同步到账号。首次上传前，你可以核对资料。'
            : busy
              ? '正在同步，请保持应用开启。'
              : receipt
                ? '上次同步 ' +
                  shortDate(receipt.at) +
                  ' · ' +
                  sizeOf(receipt.size) +
                  ' / ' +
                  sizeOf(receipt.limit)
                : '准备就绪。先核对两端资料，再决定如何同步。'}
      </p>
      {session && !!selection.paused.length && (
        <small className="sub">
          这台设备已暂停 {selection.paused.length} 节课 · 在「立即同步」中选择课堂
        </small>
      )}
      {notice && !problem && <small className="good">{notice}</small>}
      <ErrorLine message={problem} />
      <div className="actions">
        {session ? (
          <>
            <Btn icon={RefreshCw} spin={busy} tone="soft" onClick={syncPreview}>
              {busy ? '同步中' : '立即同步'}
            </Btn>
            <Btn tone="quiet" onClick={accountManager}>
              管理账号
            </Btn>
          </>
        ) : (
          <>
            <Btn icon={KeyRound} tone="soft" disabled={!endpoint} onClick={() => loginSheet()}>
              登录
            </Btn>
            <Btn tone="quiet" disabled={!endpoint} onClick={() => loginSheet('register')}>
              创建账号
              <ArrowRight size={14} />
            </Btn>
          </>
        )}
      </div>
    </section>
  );
}
