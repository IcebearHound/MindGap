import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpFromLine,
  BookOpen,
  ChevronRight,
  Download,
  FileArchive,
  HardDriveDownload,
  Inbox,
  KeyRound,
  Laptop,
  PackageOpen,
  Share2,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { useData, data, replaceWorkspace, readFile } from '../core/vault.ts';
import { readerNotice } from '../core/model.ts';
import {
  snapshot,
  pack,
  locked,
  unpack,
  mergeWorkspace,
  clashes,
  type MergeMode,
  type Transfer as Packet,
} from '../core/handoff.ts';
import { readLegacy } from '../legacy/index.ts';
import { pick, go, toast, sheet, dismiss } from '../core/navigation.ts';
import { openLesson } from '../core/open.ts';
import { isBusy, pause, clearPlayer } from '../core/media.ts';
import { sizeOf, clock, today } from '../core/time.ts';
import { saveAs, isAndroid, call, hasRecovery } from '../core/native.ts';
import { onDemand } from '../ui/onDemand.tsx';
import {
  Btn,
  IconBtn,
  PageHeader,
  Row,
  Section,
  Field,
  CourseIcon,
  Empty,
  Badge,
  Form,
  Toggle,
  Callout,
  confirmAction,
  task,
} from '../ui/common.tsx';
import { CloudCard } from '../network/AccountUI.tsx';
import { DirectCard } from '../link/open.tsx';
import '../styles/transfer.css';

const migrationKey = 'mindgap.migrated.012';
const LocalCopy = onDemand(() => import('../recovery/LocalCopy.tsx'));
let legacy: Promise<boolean> | undefined;
let hidden = false;
function hideMigration() {
  hidden = true;
  try {
    localStorage.setItem(migrationKey, '1');
  } catch {
    // Honor the dismissal for this session even if preferences are unavailable.
  }
}
function migrationHelp() {
  sheet(
    '从旧版迁入',
    <div className="stack">
      <Callout icon={ShieldCheck}>新旧版可以同时保留。旧版资料仍在「知隙」里，请先不要卸载。</Callout>
      <ol className="migration-steps">
        <li>
          <b>在旧版「知隙」里备份</b>
          <p>点右上角头像，进入「资料接力」→「备份全部」。设置口令，导出学习包并保存到下载目录。</p>
        </li>
        <li>
          <b>回到「知隙 MindGap」</b>
          <p>选择刚导出的 .mgpack 文件，输入口令，先预览课堂和笔记。已有新笔记时可合并新内容或另存副本。</p>
        </li>
        <li>
          <b>核对资料再使用</b>
          <p>
            检查课件、录音和笔记。要迁入画像和日报，可在空白新机上选择「完全恢复」，这会覆盖新版资料。设备提醒需重新开启。
          </p>
        </li>
      </ol>
      <Btn tone="accent" icon={Inbox} onClick={receiveFile}>
        选择旧版学习包
      </Btn>
    </div>,
    's',
  );
}

export function MigrationNotice({ home = false }: { home?: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!isAndroid) return;
    if (home) {
      try {
        hidden ||= localStorage.getItem(migrationKey) === '1';
      } catch {
        // A blocked preference store does not block migration.
      }
      if (hidden) return;
    }
    let active = true;
    legacy ??= call<{ available?: boolean }>('migration.available', {}, 3000)
      .then((res) => res?.available === true)
      .catch(() => false);
    void legacy.then((found) => {
      if (active) setShow(found);
    });
    return () => {
      active = false;
    };
  }, [home]);
  if (!show) return null;
  return (
    <div className="migration-note">
      <button type="button" onClick={migrationHelp} aria-haspopup="dialog">
        <Smartphone size={21} />
        <span>
          <b>从旧版迁入</b>
          <small>保留旧版，接收学习包</small>
        </span>
        <ChevronRight size={17} />
      </button>
      {home && (
        <IconBtn
          icon={X}
          label="关闭迁入提示"
          onClick={() => {
            hideMigration();
            setShow(false);
          }}
        />
      )}
    </div>
  );
}

export function shareLesson(id?: string) {
  if (isBusy()) return toast('保存录音后就能导出。', 'info');
  pause();
  sheet(id ? '导出这节课' : '备份全部资料', <Send lesson={id} />);
}
function Send({ lesson }: { lesson?: string }) {
  const w = useData();
  const [protectedPack, setProtect] = useState(true),
    [share, setShare] = useState(false);
  const target = snapshot(w, lesson);
  const size = target.lessons.flatMap((l) => l.files).reduce((s, f) => s + f.size, 0);
  const l = lesson ? target.lessons[0] : undefined;
  return (
    <Form
      label={share ? '选择分享方式' : '导出学习包'}
      icon={share ? Share2 : Download}
      onSubmit={(fd) => {
        const value = protectedPack ? String(fd.get('key')) : '';
        if (protectedPack && (value.length < 8 || !value.trim())) throw Error('请使用至少 8 位口令。');
        if (protectedPack && value !== fd.get('again')) throw Error('两次输入的口令不同，请重新确认。');
        const name = (l ? l.title.slice(0, 55) : '知隙-完整备份') + '-' + today() + '.mgpack';
        task(
          '导出学习包',
          async (progress, signal) => {
            const file = await pack(
              snapshot(data(), lesson),
              readFile,
              value,
              (n, m) => progress(n * 0.66, m),
              signal,
              lesson ? 'lesson' : 'all',
            );
            signal.throwIfAborted();
            progress(0.67, '选择保存位置');
            await saveAs(name, file, share, (f) => progress(0.67 + f * 0.33, '保存到设备'));
            return name;
          },
          (n) => toast(share ? '已交给系统分享。' : '已生成 ' + n),
          false,
        );
      }}
    >
      <div className="box row">
        {l ? <CourseIcon lesson={l} /> : <FileArchive className="brand-ink" />}
        <div className="item-text">
          <b className="cut">{l ? l.title : '完整学习资料'}</b>
          <small>
            {l ? l.course : w.lessons.length + ' 节课'} · {target.events.length} 项日程 · 附件 {sizeOf(size)}
          </small>
        </div>
      </div>
      <p className="sub small-text">
        将包含课件、照片、原声、笔记、问答和练习记录。
        {l ? '仅导出本节关联的日程，不含画像。' : '包含学习画像和日报，模型文件与设备提醒设置不随包传输。'}
        {readerNotice(target.lessons)}
      </p>
      <Toggle
        checked={protectedPack}
        onChange={setProtect}
        title="为学习包设置口令"
        sub="口令只由你保管，忘记后无法找回。"
      />
      {protectedPack ? (
        <>
          <Field label="口令">
            <input
              type="password"
              name="key"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={150}
              placeholder="至少 8 位"
            />
          </Field>
          <Field label="再次输入">
            <input type="password" name="again" autoComplete="new-password" required />
          </Field>
        </>
      ) : (
        <Callout tone="peach">拿到文件的人都能读取其中的资料。请只在信任的设备之间传递。</Callout>
      )}
      {isAndroid && (
        <Toggle checked={share} onChange={setShare} title="通过系统分享" sub="关闭时保存为本地文件" />
      )}
    </Form>
  );
}
export function receiveFile() {
  pick('.mgpack,.mglegacy', importPack);
}
export async function importPack(file: File) {
  if (isBusy()) throw Error('请先结束并保存正在进行的录音。');
  pause();
  if (/\.mglegacy$/i.test(file.name))
    return task(
      '从原型迁入资料',
      (onProgress, signal) => readLegacy(file, { signal, onProgress }),
      (packet) => sheet('核对旧版资料', <Preview packet={packet} name={file.name} />),
    );
  const encrypted = await locked(file);
  function read(key: string) {
    task(
      '检查学习包',
      (progress, signal) => unpack(file, key, progress, signal),
      (packet) => sheet('确认接收', <Preview packet={packet} name={file.name} />),
    );
  }
  if (!encrypted) return read('');
  sheet(
    '解锁学习包',
    <Form
      label="查看内容"
      icon={KeyRound}
      onSubmit={(fd) => {
        read(String(fd.get('key')));
        return false;
      }}
    >
      <p className="sub">{file.name}</p>
      <Field label="导出口令">
        <input
          type="password"
          required
          autoComplete="off"
          data-focus
          name="key"
          placeholder="输入原设备上设置的口令"
        />
      </Field>
    </Form>,
    's',
  );
}
function Preview({ packet, name }: { packet: Packet & { warnings?: string[] }; name: string }) {
  const w = useData(),
    { incoming } = packet;
  const existing = incoming.lessons.flatMap((l) => {
    const orig = w.lessons.find((a) => a.id === l.id);
    return orig ? [{ a: orig, b: l }] : [];
  });
  const incompatible = existing.some(({ a, b }) => clashes(a, b));
  const [mode, set] = useState<MergeMode>(incompatible ? 'copy' : 'append');
  async function accept() {
    if (isBusy()) throw Error('请先保存录音。');
    const initial = data(),
      next = mergeWorkspace(initial, packet, mode);
    await replaceWorkspace(initial, next.workspace, next.files, next.remove);
    if (isAndroid && packet.scope === 'all') hideMigration();
    clearPlayer();
    dismiss();
    const resume = next.workspace.lessons.find((x) => x.id === next.workspace.active);
    if (resume && incoming.lessons.length) openLesson(resume);
    else go(incoming.events.length ? 'schedule' : 'library');
    toast(mode === 'restore' ? '备份已恢复。' : '已接收学习包，可从上次位置继续。');
  }
  return (
    <Form
      label={mode === 'restore' ? '恢复备份' : '接收并继续'}
      icon={Inbox}
      danger={mode === 'restore'}
      onSubmit={() => {
        if (mode !== 'restore') return accept();
        confirmAction(
          '覆盖本机资料？',
          '本机全部课堂、日程、日报和画像将由这个备份替换，且无法撤销。建议先单独备份本机资料。',
          accept,
          '确认恢复',
        );
        return false;
      }}
    >
      <div>
        <div className="sub small-text cut">{name}</div>
        <h3>
          {incoming.lessons.length} 节课 · {incoming.events.length} 项日程
        </h3>
      </div>
      {!!packet.warnings?.length && <Callout tone="peach">{packet.warnings.join('；')}</Callout>}
      <div className="package-list">
        {incoming.lessons.map((l) => (
          <div className="row" key={l.id}>
            <CourseIcon lesson={l} size={36} />
            <div className="item-text">
              <b className="cut">{l.title}</b>
              <small>
                第 {l.page + 1} 页{l.audio && ' · ' + clock(l.pos)} · {l.notes.length} 条笔记
              </small>
            </div>
            {existing.some((p) => p.b.id === l.id) && <Badge tone="peach">本机已有</Badge>}
          </div>
        ))}
      </div>
      {incompatible && <Callout tone="peach">两端的课件或音频不同，已为你选择另存副本。</Callout>}
      <div>
        {(
          [
            [
              'append',
              '合并新内容',
              '新增的笔记、问答与记录会并入本机。同一条的修改保留本机版本，取较新课堂的阅读位置。',
            ],
            ['copy', '另存副本', '把包内所有课堂和日程作为新副本，保留两边版本。'],
            ['restore', '完全恢复', '替换当前资料库和画像，关闭设备提醒。'],
          ] as const
        ).map(([value, title, info]) =>
          (value === 'restore' && packet.scope !== 'all') || (value === 'append' && incompatible) ? null : (
            <label className="choice-row" key={value}>
              <input type="radio" name="policy" checked={mode === value} onChange={() => set(value)} />
              <span>
                <b>{title}</b>
                <small>{info}</small>
              </span>
            </label>
          ),
        )}
      </div>
    </Form>
  );
}
export default function Transfer() {
  const w = useData();
  return (
    <div className="transfer">
      <PageHeader title="资料接力" />
      <MigrationNotice />
      <div className="connect-grid">
        <DirectCard />
        <CloudCard />
      </div>
      <section className="handoff-hero surface">
        <div>
          <h2>本地备份与恢复</h2>
          <p>备份全部录音、课件和学习进度。换机时，在新设备上接收 .mgpack 学习包。</p>
          <div className="actions">
            <Btn tone="accent" icon={Inbox} onClick={receiveFile}>
              接收学习包
            </Btn>
            <Btn icon={HardDriveDownload} onClick={() => shareLesson()}>
              备份全部
            </Btn>
          </div>
        </div>
        <div className="sync-art" aria-hidden>
          <Smartphone size={48} />
          <i />
          <span>
            <ArrowLeftRight />
          </span>
          <i />
          <Laptop size={62} />
        </div>
      </section>
      {hasRecovery && <LocalCopy />}
      <div className="transfer-content">
        <section className="surface pad">
          <Section title="只带走一节课" count={w.lessons.length} />
          {w.lessons.map((l) => (
            <Row
              key={l.id}
              lead={<CourseIcon lesson={l} />}
              title={l.title}
              sub={l.course + ' · ' + l.notes.length + ' 条笔记'}
              side={<ArrowUpFromLine size={18} className="brand-ink" />}
              onClick={() => shareLesson(l.id)}
            />
          ))}
          {!w.lessons.length && (
            <Empty title="暂无可导出的课堂" icon={BookOpen}>
              <Btn onClick={() => go('library')}>打开资料库</Btn>
            </Empty>
          )}
        </section>
        <div className="stack">
          <div className="surface pad stack">
            <h3 className="row">
              <ShieldCheck className="good" size={21} />
              资料由你保管
            </h3>
            <p className="sub">
              本地学习包不需要账号，也不会自动上传。含有录音、照片时，建议设置口令。设备直传收到的完整包没有文件口令，另存时请妥善保管。
            </p>
            <hr />
            <h3 className="row">
              <PackageOpen size={20} className="brand-ink" />
              两端都做了修改？
            </h3>
            <p className="sub">
              选择「合并新内容」汇总新增记录。若两边改了同一篇笔记，选「另存副本」可保留两个版本。
            </p>
          </div>
          <div className="surface pad">
            <Row
              icon={FileArchive}
              title="从旧版原型迁入"
              sub="在旧版「课程资料」导出 .mglegacy，再在这里选择文件。迁移包未加密，请妥善保管。"
              onClick={() => pick('.mglegacy', importPack)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
