import { useMemo, useState } from 'react';
import { ArrowLeftRight, Check, ShieldCheck } from 'lucide-react';
import { pack, unpack, type Progress } from '../core/handoff.ts';
import { data, flush, readFile, replaceWorkspace } from '../core/vault.ts';
import { hasAnswerSources, readerNotice, type Workspace, type FileSet } from '../core/model.ts';
import { clearPlayer, isBusy, pause } from '../core/media.ts';
import { go, sheet, toast, ui } from '../core/navigation.ts';
import { sizeOf } from '../core/time.ts';
import { useCloud, pristine } from '../network/sync.ts';
import { onDevice, attachments, reconcile, portable, type Decisions } from '../network/reconcile.ts';
import { ChangeList, Conflicts, Overview } from '../network/Review.tsx';
import { comparison } from '../network/changes.ts';
import { Btn, Callout, ErrorLine, Badge, task, confirmAction } from '../ui/common.tsx';
import { clearInbox, link, useLink, inFlight, type Inbox } from './session.ts';
import { maxSize } from './files.ts';
import { compareFiles } from './equal.ts';

type Request = { id: string; sent: Workspace };
const state = useLink.getState;
let request: Request | undefined;
useLink.subscribe((s, prev) => {
  if (
    s.pairId !== prev.pairId ||
    (s.to?.file.id === request?.id && s.to && ['failed', 'cancelled', 'declined'].includes(s.to.state))
  )
    request = undefined;
});
function safe() {
  if (isBusy() || data().pending) throw Error('请先保存正在进行的录音。');
  if (useCloud.getState().busy) throw Error('请先等云同步结束。');
  if (
    ui()
      .layers.slice(0, -1)
      .some((l) => l.dirty?.())
  )
    throw Error('请先保存其他窗口中正在编辑的内容。');
}
function room(w: Workspace) {
  const limit = maxSize(state().mode);
  if (attachments(w).reduce((n, f) => n + f.size, 0) > limit)
    throw Error('全部资料超过当前连接的 ' + sizeOf(limit) + ' 上限，请改用 Wi-Fi 或按课堂发送。');
  return limit;
}
const archive = (blob: Blob, name: string) =>
  new File([blob], name + '.mgpack', { type: 'application/octet-stream' });
export function beginExchange() {
  const pair = state().pairId;
  if (!pair) return;
  if (isBusy() || data().pending) return toast('请先保存正在进行的录音。', 'info');
  const title = '发起双向同步？';
  confirmAction(
    title,
    <div className="stack">
      <p>
        将本机全部课件、照片、录音、笔记、问答、日程、复习进度、画像和日报发给已配对设备。请确认两台都是自己的设备。
        {hasAnswerSources(data().lessons) && readerNotice}
      </p>
      <p>
        对方核对后可以合并并回传。回传结果也需要你确认。
        {state().mode === 'bridge'
          ? '本次通过 Cloudflare 转发加密资料，每份最多 16 MB。'
          : '仅通过当前设备直连传输，不需要账号。'}
      </p>
    </div>,
    () => {
      task('打包学习资料', async (progress, signal) => {
        safe();
        pause();
        await flush();
        const original = data(),
          snapshot = portable(original);
        room(snapshot);
        const file = await pack(snapshot, readFile, '', progress, signal);
        signal.throwIfAborted();
        if (pair !== state().pairId || original !== data())
          throw Error('资料或连接刚刚变化，请重新发起同步。');
        const id = await link().offer(archive(file, '两端同步'), 'sync');
        if (pair === state().pairId) request = { id, sent: snapshot };
      });
    },
    '发起同步',
    false,
  );
}
type Plan = {
  item: Inbox;
  original: Workspace;
  local: Workspace;
  remote: Workspace;
  files: FileSet;
  base?: Workspace;
  reply: boolean;
};
export function inspectExchange(item: Inbox) {
  task(
    '读取两端资料',
    async (progress, signal): Promise<Plan> => {
      safe();
      const reply = item.offer.kind === 'reply';
      if (!item.pairId || item.pairId !== state().pairId)
        throw Error('配对已结束。仍可手动查看学习包并合并。');
      if (reply && (!request || item.offer.replyTo !== request.id))
        throw Error('这份回传对应的是较早的邀请。请查看学习包并手动合并，或发起新的同步。');
      pause();
      await flush();
      const original = data(),
        local = portable(original);
      const packet = await unpack(item.file, '', (n, t) => progress(n * 0.75, t), signal);
      if (packet.scope !== 'all') throw Error('这不是一份完整的同步资料。');
      const remote = portable(packet.incoming);
      const files = await compareFiles(
        local,
        remote,
        packet.files,
        readFile,
        (n, t) => progress(0.75 + n * 0.25, t),
        signal,
      );
      const base = reply ? request?.sent : pristine(local) ? local : pristine(remote) ? remote : undefined;
      return { item, original, local, remote, files, base, reply };
    },
    (view) => sheet(view.reply ? '核对回传结果' : '核对两端资料', <PeerReview view={view} />, 'l'),
  );
}
async function apply(view: Plan, desired: Workspace, progress: Progress, signal: AbortSignal) {
  const { original, item, reply, files } = view;
  function verify() {
    safe();
    if (state().pairId !== item.pairId || original !== data())
      throw Error('配对或本机资料已变化，请重新核对。');
    if (!reply && inFlight(state().to)) throw Error('请等上一份资料传完。');
  }
  verify();
  const rows = attachments(desired);
  const saved = new Set(rows.map((d) => d.id));
  const remove = attachments(original)
    .filter((d) => !saved.has(d.id))
    .map((d) => d.id);
  const incoming: FileSet = new Map([...files].filter(([key]) => saved.has(key)));
  let response: File | undefined;
  if (!reply) {
    const limit = room(desired);
    response = archive(
      await pack(
        desired,
        (id) => (incoming.has(id) ? Promise.resolve(incoming.get(id)!) : readFile(id)),
        '',
        (n, t) => progress(n * 0.88, t),
        signal,
      ),
      '合并结果',
    );
    if (response.size > limit) throw Error('回传结果超过传输上限，请按课堂发送。');
  }
  progress(0.93, '保存到本机');
  signal.throwIfAborted();
  verify();
  await replaceWorkspace(original, onDevice(desired, original), incoming, remove);
  clearPlayer();
  if (response)
    try {
      if (state().pairId !== item.pairId) throw Error();
      await link().offer(response, 'reply', item.offer.id);
    } catch {
      return '本机已合并，回传未发出。重新连接后可再次同步。';
    }
  if (reply) request = undefined;
  clearInbox(item.offer.id);
  return response ? '已在本机合并，请在另一端接收回传。' : '合并结果已保存到本机。';
}
function PeerReview({ view }: { view: Plan }) {
  const { local, remote, base, reply } = view;
  const [decisions, choose] = useState<Decisions>(new Map());
  const { conflicts, pending, problem, result } = useMemo(
    () => reconcile(base, local, remote, decisions),
    [base, local, remote, decisions],
  );
  const diff = useMemo(() => comparison(local, remote, result), [local, remote, result]);
  const auto = useCloud((s) => s.auto);
  const connected = useLink((s) => s.pairId === view.item.pairId);
  function save() {
    if (!result || pending) return;
    const merged = result;
    function launch() {
      task(
        '保存同步结果',
        (progress, signal) => apply(view, merged, progress, signal),
        (message) => {
          go('transfer');
          toast(message);
        },
        false,
      );
    }
    if (!reply)
      return confirmAction(
        '将合并后的全部资料发回？',
        '合并会更新本机资料，冲突项只保留选中的版本。所有合并结果将发回另一端。请只在自己的设备之间这样做。' +
          (result && hasAnswerSources(result.lessons) ? readerNotice : ''),
        launch,
        '确认回传全部',
        false,
      );
    if (diff?.left.some((r) => r.action === '移除'))
      return confirmAction(
        '确认移除内容？',
        '回传中包含本机资料的移除。请先核对变更明细，必要时另存备份。',
        launch,
        '确认并保存',
      );
    launch();
  }
  return (
    <div className="stack sync-preview peer-review">
      <div className="between wrap">
        <Badge tone="jade" icon={ShieldCheck}>
          {view.item.mode === 'bridge' ? '跨网接力' : '设备直连'} · 加密传输
        </Badge>
        <b>{reply ? '回传结果' : '合并后回传'}</b>
      </div>
      <Overview left={local} right={remote} result={result} peer="对方" />
      {problem && <ErrorLine message={problem + ' 可以查看学习包并另存副本。'} />}
      {!!conflicts.length && (
        <>
          <p>冲突项只保留选中的版本，另一版会被覆盖。请逐项核对，或为全部冲突选择同一端。</p>
          <Conflicts conflicts={conflicts} choose={choose} peer="对方" />
        </>
      )}
      {!pending && <ChangeList peer="对方" value={diff} both={!reply} />}
      <Callout tone="jade" icon={ArrowLeftRight}>
        {reply
          ? '确认后只写入本机。若你刚刚又做了修改，想发回请再次同步。'
          : '本机独有的内容也会发回。两端各自的提醒、模型和外观不改变。请核对后继续。'}
      </Callout>
      {auto && <small className="sub">本机已开启账号自动同步，合并的资料也会随之同步。</small>}
      {!connected && <ErrorLine message="连接已改变，请重新发起或手动查看学习包。" />}
      <Btn
        icon={reply ? Check : ArrowLeftRight}
        tone="accent"
        disabled={!connected || !result || !!pending}
        onClick={save}
      >
        {reply ? '保存回传结果' : '合并并回传'}
      </Btn>
    </div>
  );
}
