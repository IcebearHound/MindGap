import { useEffect, useLayoutEffect, useState, useRef, type DragEvent } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  AudioLines,
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Flag,
  GraduationCap,
  Headphones,
  HardDrive,
  House,
  Layers3,
  LibraryBig,
  LoaderCircle,
  Mic,
  MonitorSmartphone,
  NotebookPen,
  PenLine,
  Radio,
  RotateCcw,
  ScanSearch,
  Search,
  Settings,
  Sparkles,
  Sunrise,
  Upload,
  Waypoints,
} from 'lucide-react';
import { useSpace, useData, data, flush, getLesson, confirmCaptureClosed } from './core/vault.ts';
import { takeRecovery } from './ui/TakeRecovery.tsx';
import { SaveIssue } from './ui/SaveIssue.tsx';
import { current, isDemoAudio } from './core/model.ts';
import { go, back, sheet, toast, work, useUI, ui, type Screen } from './core/navigation.ts';
import { openLesson } from './core/open.ts';
import { dueCards } from './core/practice.ts';
import {
  usePlayer,
  currentPlace,
  player,
  isBusy,
  recover,
  pause,
  persistPlayhead,
  clearPlayer,
  finishTake,
} from './core/media.ts';
import { clock, today, eventStart, onDay, dateLabel } from './core/time.ts';
import { notifyState, isAndroid, call, setAlarms, type ImportData } from './core/native.ts';
import { Btn, Badge, IconBtn, Overlays, Avatar, Row, Section, explain, task, Empty } from './ui/common.tsx';
import { ask } from './ui/Chat.tsx';
import { phoneReplyOption } from './study/PhoneAi.tsx';
import { noteEditor, photoNote } from './ui/Notes.tsx';
import { importAudio, quickStart, importCourse, importCues, newClass, startASR } from './ui/Resources.tsx';
import Today from './screens/Today.tsx';
import { exampleQuestion, tryCard } from './voice/intro.tsx';
import { listen } from './listen/index.tsx';
import { onDemand } from './ui/onDemand.tsx';
import { useProtection } from './recovery/state.ts';
import { receiveShortcut } from './ui/launch.ts';
import { openSoundCheck } from './ui/SoundCheck.tsx';
import './brief/brief.css';
import { Orbit } from './brief/Orbit.tsx';
import Library, { findInLibrary, selectLesson } from './screens/Library.tsx';
import Planner, { eventInfo, readSchedule, noticeEditor } from './screens/Planner.tsx';
import Review from './screens/Practice.tsx';
import LessonScreen from './screens/Lesson.tsx';
import Transfer, { shareLesson, importPack } from './screens/Transfer.tsx';
import { LinkShortcut, openLink } from './link/open.tsx';
import { AccountRow, accountManager } from './network/AccountUI.tsx';
import { cloudEvents, useCloud } from './network/sync.ts';
import { saveBeforeExit } from './core/shutdown.ts';
import { useDailyUpdate } from './ui/Updates.tsx';
import { ContinuationBar } from './study/Bar.tsx';
import { useVisibleViewport } from './ui/viewport.ts';
import { ClientDownload } from './pwa/Downloads.tsx';
import { textExample, canListen } from './pwa/status.ts';
import { rewind } from './rewind/open.tsx';
import { nextSession } from './rewind/session.ts';
import './styles/frame.css';
const RecoveryScreen = onDemand(() => import('./recovery/RecoveryScreen.tsx'));

const nav = [
  { screen: 'today', title: '今日学习', short: '今日', icon: House },
  { screen: 'library', title: '课程资料', short: '课程', icon: LibraryBig },
  { screen: 'schedule', title: '学习日程', short: '日程', icon: CalendarDays },
  { screen: 'review', title: '复习', short: '复习', icon: Layers3 },
  { screen: 'digest', title: '学习日报', short: '日报', icon: Sunrise },
  { screen: 'map', title: '对话地图', short: '地图', icon: Waypoints },
  { screen: 'transfer', title: '资料接力', short: '接力', icon: ArrowLeftRight },
  { screen: 'prefs', title: '学习画像', short: '画像', icon: Settings },
] as const;
const views = {
  today: Today,
  brief: onDemand(() => import('./brief/Brief.tsx')),
  library: Library,
  review: Review,
  lesson: LessonScreen,
  map: onDemand(() => import('./screens/Map.tsx')),
  digest: onDemand(() => import('./screens/Digest.tsx')),
  schedule: Planner,
  prefs: onDemand(() => import('./screens/Preferences.tsx')),
  transfer: Transfer,
};
function brand(date?: string) {
  return (
    <button className="brand" onClick={() => go('today')} aria-label="知隙首页">
      <img src="./logo.svg" alt="" />
      <span>
        <b>知隙</b>
        <small className={date ? 'phone-date' : ''}>{date || 'MindGap'}</small>
      </span>
    </button>
  );
}
function sideMenu() {
  const { name, level, style, depth, adaptive } = data().prefs;
  const shortcuts = [
    { title: 'AI 日报', hint: '今天先做什么', icon: Sunrise, tone: 'iris', action: () => go('brief') },
    {
      title: '问知隙 AI',
      hint: '查课表、出题',
      icon: Orbit,
      tone: 'sky',
      action: () => go({ screen: 'brief', node: 'ask' }),
    },
    { title: '学习日报', hint: '回顾今天', icon: Sunrise, tone: 'peach', action: () => go('digest') },
    { title: '对话地图', hint: '沿着问题探索', icon: Waypoints, tone: 'iris', action: () => go('map') },
    {
      title: '资料接力',
      hint: '账号同步与备份',
      icon: ArrowLeftRight,
      tone: 'sky',
      action: () => go('transfer'),
    },
    { title: '设备互联', hint: '拍照传电脑', icon: MonitorSmartphone, tone: 'jade', action: openLink },
  ];
  sheet(
    '学习空间',
    <div className="phone-space">
      <button className="space-profile" aria-label="学习画像" onClick={() => go('prefs')}>
        <Avatar name={name} />
        <span>
          <b className="cut">{name || '学习画像'}</b>
          <small>{adaptive ? '讲解偏好 · 自动学习' : level + ' · ' + style + '讲解 · ' + depth}</small>
        </span>
        {name && <em>学习画像</em>}
        <ChevronRight size={18} />
      </button>
      <AccountRow />
      <div className="space-shortcuts">
        {shortcuts.map(({ title, hint, icon: Icon, tone, action }) => (
          <button key={title} className={'tone-' + tone} aria-label={title} onClick={action}>
            <Icon size={22} />
            <b>{title}</b>
            <small>{hint}</small>
          </button>
        ))}
      </div>
      <ClientDownload row />
      <Row title="使用指南" icon={CircleHelp} onClick={guide} />
    </div>,
    's',
  );
}
function addNote(text?: string) {
  const w = data();
  const l = w.pending ? getLesson(w.pending.lesson) : current(w);
  if (!l) {
    if (text) newClass({ title: '随手记', slides: [{ title: '文字摘录', text }], terms: [] });
    else newClass();
  } else noteEditor(l, { text });
}
function quickNote() {
  addNote();
}
function guide() {
  const example = data().lessons.find((l) => l.sample === 'sql');
  const firstCard = example && exampleQuestion(example);
  const textOnly = !!firstCard && textExample();
  const review = nextSession(data().lessons);
  sheet(
    '使用指南',
    <div className="stack">
      <div className="callout tone-iris">
        <GraduationCap size={20} />
        <div>
          <b>第一次用知隙？</b>
          <p>
            {example
              ? '在《聚合与分组》第 3 页把第二行的课程号改成空值。三种计数中，哪一个变了？'
              : '课上标记疑问，课后从那一页回听。先导入一份自己的课件，也可以直接录音。'}
          </p>
        </div>
      </div>
      <div>
        {example && firstCard && (
          <Row
            icon={AudioLines}
            title={textOnly ? '试做一题' : '试一张原声卡'}
            sub={
              textOnly
                ? '先猜一题，读两句原话。换一换选课记录，看看答案怎么变'
                : '先猜一题，听 15 秒讲解。换一换选课记录，看看答案怎么变'
            }
            onClick={() => {
              if (isBusy()) return toast('请先保存本次录音，再试听示例。', 'info');
              tryCard(example, firstCard);
            }}
          />
        )}
        {example && isDemoAudio(example) && canListen(example) && (
          <Row
            icon={Headphones}
            title="试试以声定位"
            sub="用 6.4 秒加噪片段找回原句，再做一枚能扫码的声音书签"
            onClick={() => {
              if (isBusy()) return toast('请先保存本次录音。', 'info');
              openLesson(example, { tab: 'audio' });
              listen(example, true);
            }}
          />
        )}
        {example ? (
          <Row
            icon={BookOpen}
            title="体验示例课堂"
            sub={
              textOnly ? '对照课件和字幕，试试换条件和闭卷复习' : '跟随 75 秒合成录音，试试换条件和闭卷复习'
            }
            onClick={() => openLesson(example, { page: 2 })}
          />
        ) : (
          <Row
            icon={Upload}
            title="导入自己的课件"
            sub="PDF、PPTX 或分好页的 Markdown 讲义"
            onClick={() => importCourse()}
          />
        )}
        <Row
          icon={Headphones}
          title={review.count ? (review.sample ? '体验疑问复盘' : '复盘我留下的疑问') : '如何复盘课堂疑问'}
          sub="听不清时选几秒循环，再用自己的话解释，对照原句核对"
          onClick={() =>
            review.count
              ? rewind(review.sample)
              : explain(
                  '如何复盘课堂疑问',
                  <p>
                    在课堂点「没跟上」，或在「记一笔」里选「我的疑问」。从今日首页或笔记打开「疑问复盘」。没有录音也可以看课件，写下理解后再核对。
                  </p>,
                )
          }
        />
        <Row
          icon={Search}
          title="找回课件和笔记里的原话"
          sub={example ? '试搜 COUNT，按课件、转写或复习卡筛选' : '可限定一节课堂，或选两处「对照」核对差异'}
          onClick={() => findInLibrary(example ? 'COUNT' : '')}
        />
        <Row
          icon={ScanSearch}
          title="用半张投影找页"
          sub="也可以试试斜拍黑板，核对老师改口的那句话"
          onClick={() => {
            if (isBusy()) return toast('请先保存本次录音，再试用练习。', 'info');
            task(
              '准备投影练习',
              async (progress, signal) => (await import('./photo/Example.tsx')).prepare(progress, signal),
              (show) => show(),
            );
          }}
        />
        <Row
          icon={AudioLines}
          title="检查麦克风"
          sub="试录 5 秒，回听人声是否清楚。无需新建课堂"
          onClick={openSoundCheck}
        />
        <Row
          icon={Mic}
          title="录下自己的第一节课"
          sub="导入课件或直接录音，翻页、拍照、手写时自动打点"
          onClick={quickStart}
        />
        <Row
          icon={Flag}
          title="按一下「没跟上」"
          sub="记下刚错过的问题，有录音时最多回退四秒"
          onClick={() =>
            explain(
              '给错过的内容打点',
              <p>
                在课堂录音或回放中点「没跟上」。问题会保存到本页笔记，课后可回听原声、请 AI
                讲解，或制成复习卡。选择「已解决」后它会退出待处理列表。配对后，也可以在手机打开「随堂按键」，给电脑上的课堂记疑问或重点。
              </p>,
            )
          }
        />
        <Row
          icon={Sparkles}
          title="让讲解更适合自己"
          sub="查看知隙如何根据作答和反馈调整讲解，也可以导入本机模型"
          onClick={() => go('prefs')}
        />
        <Row
          icon={MonitorSmartphone}
          title="手机拍照，电脑收板书"
          sub="配对后在电脑开启「照片直入本课」。校园网不能互访时，双方可选「跨网」"
          onClick={openLink}
        />
        <Row
          icon={ArrowLeftRight}
          title="从另一台设备继续"
          sub="登录账号同步，或用学习包带走笔记、课件与练习进度"
          onClick={() => go('transfer')}
        />
      </div>
      {!isAndroid && (
        <div className="stack desktop-only">
          <Section title="键盘操作" />
          <div className="key-ledger">
            {[
              ['搜索全部资料', 'Ctrl K'],
              ['选择搜索结果并打开', '↑  ↓  Enter'],
              ['复盘波形前后移动 1 秒', '←  →'],
              ['复盘波形前后移动 3 秒', 'Shift + ←  →'],
              ['记一笔', 'Ctrl N'],
              ['上 / 下一页', '←  →'],
              ['播放 / 暂停', 'Space'],
              ['退出专注或返回', 'Esc'],
            ].map(([a, b]) => (
              <div className="between" key={a}>
                <span>{a}</span>
                <kbd>{b}</kbd>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>,
  );
}
function agendaPopup() {
  const list = onDay(data().events, today()).filter((e) => !e.completed);
  sheet(
    '今日安排',
    <div>
      {list.map((e) => (
        <Row
          key={e.id}
          title={e.title}
          sub={e.time + ' – ' + e.end + (e.location ? ' · ' + e.location : '')}
          icon={CalendarDays}
          side={e.sample ? <Badge tone="gray">示例</Badge> : undefined}
          onClick={() => eventInfo(e.id)}
        />
      ))}
      {!list.length && <Empty icon={CheckCircle2} title="今天没有未完成的安排" />}
      <hr />
      <Row
        title="进入日程表"
        sub="管理课表、考试、实验和提醒"
        icon={ArrowUpRight}
        onClick={() => go('schedule')}
      />
    </div>,
    's',
  );
}
function Sidebar({ screen }: { screen: Screen }) {
  const w = useData(),
    count = dueCards(w.lessons).length;
  const saving = useSpace((s) => s.save);
  const navItem = ({ screen: target, title, icon: Icon }: (typeof nav)[number]) => (
    <button
      type="button"
      aria-label={title}
      title={title}
      aria-current={target === screen || (target === 'library' && screen === 'lesson') ? 'page' : undefined}
      key={target}
      onClick={() => go(target)}
    >
      <Icon size={20} />
      <span className="grow">{title}</span>
      {target === 'review' && count > 0 ? <b>{count}</b> : null}
    </button>
  );
  return (
    <aside className="rail" aria-label="知隙主导航">
      {brand()}
      <nav aria-label="主要功能">
        {nav.slice(0, 4).map(navItem)}
        <small className="rail-label">学习助手</small>
        <button
          title="知隙 AI"
          aria-label="知隙 AI"
          aria-current={screen === 'brief' ? 'page' : undefined}
          onClick={() => go('brief')}
        >
          <Orbit size={21} />
          <span className="grow">知隙 AI</span>
        </button>
        {nav.slice(4, 6).map(navItem)}
      </nav>
      <div className="grow" />
      <div className="rail-foot">
        <nav aria-label="管理">{nav.slice(6).map(navItem)}</nav>
        <button
          type="button"
          className="disk-state"
          aria-label="本机存储说明"
          onClick={() =>
            explain(
              '此设备上的学习资料',
              <>
                <p>
                  你的笔记、录音、图片和问答会自动保存到这台设备。系统清理应用数据或卸载前请先导出完整备份。
                </p>
                <Btn tone="soft" icon={ArrowLeftRight} onClick={() => go('transfer')}>
                  资料接力与备份
                </Btn>
              </>,
            )
          }
        >
          {saving === 'idle' ? (
            <CheckCircle2 size={15} />
          ) : saving === 'saving' ? (
            <LoaderCircle className="spin" size={15} />
          ) : (
            <HardDrive size={15} />
          )}
          <span>{saving === 'idle' ? '已保存到本机' : saving === 'saving' ? '正在保存' : '尚未保存'}</span>
        </button>
      </div>
    </aside>
  );
}
function Bottom({ screen }: { screen: Screen }) {
  const w = useData();
  const due = dueCards(w.lessons).length;
  return (
    <nav className="bottom-nav" aria-label="底部导航">
      {nav.slice(0, 4).map(({ screen: target, short, icon: Icon }) => (
        <button key={target} aria-current={target === screen ? 'page' : undefined} onClick={() => go(target)}>
          <span className="nav-symbol">
            <Icon size={22} />
            {target === 'review' && due > 0 && <i aria-hidden="true">{due > 99 ? '99+' : due}</i>}
          </span>
          <span>{short}</span>
        </button>
      ))}
      <button className="quick-create" onClick={quickStart} aria-label="新建或录音">
        <span>
          <Mic size={21} />
          <b>{w.pending ? '录音' : '记课'}</b>
        </span>
      </button>
    </nav>
  );
}
function Header({ screen }: { screen: Screen }) {
  const account = useCloud((s) => s.session?.name);
  const secondary = ['prefs', 'transfer', 'map', 'digest'].includes(screen);
  const w = useData(),
    name = w.prefs.name;
  const alerts = onDay(w.events, today()).filter(
    (e) => !e.completed && !e.sample && eventStart(e) > Date.now(),
  );
  return (
    <header className="titlebar">
      <div className="brand-phone">
        {secondary ? (
          <button className="back-phone" onClick={back}>
            <ArrowLeft size={20} />
            返回
          </button>
        ) : (
          brand(screen === 'today' ? dateLabel(today(), true) : undefined)
        )}
      </div>
      <button type="button" className="command" onClick={() => findInLibrary()} aria-label="搜索全部资料">
        <Search size={18} />
        <span>搜索课程、笔记、知识点…</span>
        <kbd>Ctrl K</kbd>
      </button>
      <span className="grow desktop-only" />
      <div className="utilities">
        <ClientDownload />
        <Btn className="desktop-only" icon={PenLine} small tone="quiet" onClick={quickNote}>
          记一笔
        </Btn>
        <LinkShortcut always />
        <IconBtn icon={CircleHelp} className="desktop-only" label="使用指南" onClick={guide} />
        <button
          className="ico-btn agenda-bell"
          type="button"
          title="今日安排"
          aria-label="今日安排"
          onClick={agendaPopup}
        >
          <Bell size={20} />
          {alerts.length > 0 && <i />}
        </button>
        <Btn
          className="desktop-only header-account"
          tone="soft"
          small
          onClick={accountManager}
          title={account ? '管理账号 @' + account : '登录或创建知隙账号'}
        >
          <span className="cut">{account ? '@' + account : '登录知隙'}</span>
        </Btn>
        <button
          type="button"
          className="user-profile desktop-only"
          aria-label="个人设置"
          onClick={() => go('prefs')}
        >
          <Avatar name={name} />
          {name && <b className="cut">{name}</b>}
          <ChevronDown size={14} />
        </button>
        <button
          type="button"
          className="phone-menu"
          aria-label="更多功能"
          aria-haspopup="dialog"
          onClick={sideMenu}
        >
          <Avatar name={name} />
        </button>
      </div>
    </header>
  );
}
function RecordingBanner() {
  const p = usePlayer();
  const live = ['paused', 'live'].includes(p.recording);
  if (p.recording === 'recover')
    return (
      <button className="recording-banner" onClick={takeRecovery}>
        <RotateCcw size={18} />
        录音待恢复 · 查看处理方式
        <ChevronRight size={15} />
      </button>
    );
  if (!p.id) return null;
  return (
    <button className="recording-banner" onClick={() => openLesson(p.id)}>
      <Radio size={18} />
      {live ? (p.recording === 'paused' ? '已暂停' : '正在录音') + ' · ' + clock(p.time) : '查看录音状态'}
      <ChevronRight size={15} />
    </button>
  );
}
export function incomingFile(file: File) {
  const name = file.name.toLowerCase();
  if (/\.(mgpack|mglegacy)$/.test(name)) return importPack(file);
  if (/\.(events|ics|json)$/.test(name)) return readSchedule(file);
  if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|bmp|avif|heic)$/.test(name))
    return sheet(
      '从图片开始',
      <div>
        <Row
          icon={CalendarDays}
          title="识别日程通知"
          sub={file.name}
          onClick={() => noticeEditor('', file)}
        />
        <Row
          icon={NotebookPen}
          title="放入课堂笔记"
          sub="选择所在课堂，再核对页码和文字"
          onClick={() => selectLesson('选择关联课堂', (l) => photoNote(l, file))}
        />
      </div>,
    );
  if (file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|webm|ogg|flac)$/.test(name))
    return selectLesson('关联录音到课堂', (l) => importAudio(l.id, file));
  if (/\.(srt|vtt)$/.test(name)) return selectLesson('关联字幕到课堂', (l) => importCues(l.id, file));
  if (/\.(pptx|pdf|md|markdown|lens|txt)$/.test(name)) return importCourse(file);
  toast('请选择课件、录音、图片、字幕、日程或知隙学习包。', 'info');
}
async function receive(incoming: ImportData) {
  if ('error' in incoming) throw Error(incoming.error);
  if ('text' in incoming) {
    return sheet(
      '收到分享的文字',
      <div>
        <p className="box clamp">{incoming.text}</p>
        {isAndroid && phoneReplyOption(incoming.text)}
        {incoming.text.trim() && incoming.text.trim().length <= 1800 && (
          <Row
            icon={Sparkles}
            title="向课堂提问"
            sub="选择课堂，确认问题后再讲解"
            onClick={() =>
              selectLesson('用哪节课的材料？', (l) => {
                const { page, time } = currentPlace(l);
                ask(l, page, incoming.text.trim(), { time });
              })
            }
          />
        )}
        <Row
          icon={CalendarDays}
          title="从通知识别日程"
          sub="先核对提取的日期、时间与地点"
          onClick={() => noticeEditor(incoming.text)}
        />
        <Row icon={NotebookPen} title="保存到当前课堂" onClick={() => addNote(incoming.text)} />
      </div>,
    );
  }
  try {
    const r = await fetch(incoming.url);
    if (!r.ok) throw Error('分享的文件无法读取，请从原应用重新分享。');
    const blob = await r.blob();
    if (incoming.size && blob.size !== incoming.size) throw Error('没有读到完整文件，请重新分享。');
    await incomingFile(new File([blob], incoming.name, { type: incoming.type || blob.type }));
  } finally {
    await call('incoming.done', { url: incoming.url }).catch(() => {});
  }
}
const system = matchMedia('(prefers-color-scheme:dark)');
function useHost() {
  useDailyUpdate();
  useEffect(cloudEvents, []);
  const w = useData(),
    { prefs } = w;
  const [night, set] = useState(system.matches);
  const saving = useSpace((s) => s.save);
  const protecting = useProtection((s) => s.phase === 'updating' || s.phase === 'changing');
  const rec = usePlayer((s) => s.recording);
  useEffect(() => {
    if (isAndroid || !['live', 'paused', 'saving', 'recover'].includes(rec)) return;
    const title = document.title;
    const state =
      rec === 'live'
        ? '录音中'
        : rec === 'paused'
          ? '已暂停'
          : rec === 'saving'
            ? '正在保存录音'
            : '恢复录音';
    document.title = state + ' · 知隙';
    return () => {
      document.title = title;
    };
  }, [rec]);
  const dark = prefs.theme === 'system' ? night : prefs.theme === 'dark';
  const [date, refresh] = useState(today());
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.scale = prefs.font === '大字' ? 'large' : 'normal';
    document.documentElement.dataset.reduced = prefs.reduceMotion ? 'yes' : 'no';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#151720' : '#f6f7fb');
  }, [dark, prefs.font, prefs.reduceMotion]);
  useEffect(() => {
    const theme = () => set(system.matches);
    const exit = () => {
      if (!back() && isAndroid) work(() => call('background'));
    };
    const show = (e: Event) => work(() => receive((e as CustomEvent).detail));
    const saved = (e: Event) => {
      const l = getLesson((e as CustomEvent).detail);
      toast('录音已保存 · ' + clock(l.duration), 'ok', { label: '本机转写', fn: () => startASR(l) });
    };
    const reminder = (e: Event) => eventInfo((e as CustomEvent).detail.id);
    const resume = () => refresh(today());
    const key = (e: KeyboardEvent) => {
      if (ui().layers.length || e.isComposing || e.defaultPrevented) return;
      const action = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (action === 'k') {
          e.preventDefault();
          findInLibrary();
        }
        if (action === 'n') {
          e.preventDefault();
          quickNote();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        back();
      }
    };
    const save = () => {
      persistPlayhead();
      void flush().catch(() => {});
    };
    const closing = (e: Event) =>
      work(async () => {
        const { token, stop } = (e as CustomEvent<{ token: string; stop: boolean }>).detail;
        let state = 'failed';
        try {
          if (stop && ['live', 'paused'].includes(player().recording)) await finishTake();
          state = await saveBeforeExit();
        } finally {
          await call('close.ready', { state, token });
        }
      });
    const cleanup: { [key: string]: EventListener } = {
      'mg-back': exit,
      'mg-incoming': show,
      'mg-event': reminder,
      'mg-shortcut': receiveShortcut,
      hashchange: receiveShortcut,
      'mg-resume': resume,
      'mg-saved': saved,
      'mg-closing': closing,
      pagehide: save,
    };
    for (const [name, cb] of Object.entries(cleanup)) window.addEventListener(name, cb);
    window.addEventListener('keydown', key);
    system.addEventListener('change', theme);
    const time = window.setInterval(resume, 30000);
    if (data().pending)
      work(async () => {
        try {
          await recover();
          if (player().id) openLesson(player().id);
        } catch {
          if (player().recording !== 'recover') takeRecovery();
        }
      });
    return () => {
      for (const [name, cb] of Object.entries(cleanup)) window.removeEventListener(name, cb);
      window.removeEventListener('keydown', key);
      system.removeEventListener('change', theme);
      clearInterval(time);
    };
  }, []);
  useEffect(() => {
    if (rec === 'recover') takeRecovery();
  }, [rec]);
  useEffect(() => {
    notifyState(dark, rec !== 'off', saving !== 'idle' || protecting);
  }, [dark, rec, saving, protecting]);
  useEffect(() => {
    if (isAndroid) {
      void setAlarms(prefs.alert ? w.events : [], prefs.lead).catch(() => {
        if (prefs.alert) toast('未能更新系统提醒，请检查通知设置。', 'error');
      });
      return;
    }
    if (!prefs.alert) return;
    function remind() {
      const now = Date.now();
      const upcoming = w.events.filter(
        (e) =>
          !e.completed &&
          !e.sample &&
          now >= eventStart(e) - prefs.lead * 60000 &&
          now < eventStart(e) + 60000,
      );
      for (const e of upcoming) {
        const key = 'notice-' + e.id + '-' + eventStart(e);
        if (sessionStorage.getItem(key)) continue;
        sessionStorage.setItem(key, 'shown');
        toast(e.time + ' · ' + e.title, 'info', { label: '查看', fn: () => eventInfo(e.id) });
      }
    }
    remind();
    const t = window.setInterval(remind, 25000);
    return () => clearInterval(t);
  }, [w.events, prefs.alert, prefs.lead, date]);
  return date;
}
function Frame() {
  useVisibleViewport();
  const screen = useUI((s) => s.route.screen),
    focus = useUI((s) => s.focus),
    routeKey = useUI((s) => s.route.key);
  const View = views[screen];
  const messages = screen === 'brief';
  const opened = screen === 'lesson',
    hidden = opened || focus;
  const day = useHost();
  const rec = usePlayer((p) => p.recording !== 'off');
  const problem = useSpace((s) => s.problem);
  const copyIssue = useProtection((s) => s.phase === 'failed' || s.phase === 'damaged');
  const [drop, setDrop] = useState(false);
  const page = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0);
    if (!opened && !isBusy() && player().id) {
      pause();
      clearPlayer();
    }
  }, [routeKey, opened]);
  function drag(e: DragEvent) {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) setDrop(true);
  }
  function receiveDrop(e: DragEvent) {
    e.preventDefault();
    setDrop(false);
    if (ui().layers.length) return toast('请先完成当前操作，再拖入文件。', 'info');
    if (e.dataTransfer.files.length !== 1) return toast('请一次拖入一个文件。', 'info');
    work(() => incomingFile(e.dataTransfer.files[0]));
  }
  return (
    <div
      className={'frame' + (messages ? ' messaging' : '') + (hidden ? ' deep' : '') + (focus ? ' focus' : '')}
      data-android={isAndroid || undefined}
      onDragEnter={drag}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrop(false);
      }}
      onDrop={receiveDrop}
    >
      {!hidden && <Sidebar screen={screen} />}
      <div className="workspace">
        {!hidden && !messages && <Header screen={screen} />}
        <SaveIssue onExport={() => shareLesson()} />
        {!problem && copyIssue && screen !== 'transfer' && !opened && !messages && !focus && (
          <div className="save-warning" role="status">
            <span>本机副本未更新，请另存学习包。</span>
            <Btn small onClick={() => go('transfer')}>
              检查副本
            </Btn>
          </div>
        )}
        {rec && !opened && <RecordingBanner />}
        <ContinuationBar />
        <main className={messages ? 'brief-stage' : opened ? 'classroom' : 'viewport scroll'} ref={page}>
          <div className={opened || messages ? 'stage-root' : 'content'}>
            <View key={routeKey || day} />
          </div>
        </main>
        {!hidden && !messages && <Bottom screen={screen} />}
      </div>
      {drop && (
        <div className="drop-screen">
          <div>
            <Upload size={32} />
            松开以导入文件
          </div>
        </div>
      )}
      <Overlays />
    </div>
  );
}
export default function App() {
  const status = useSpace((s) => s.save);
  if (status === 'elsewhere' || status === 'confirmCapture') {
    const wait = status === 'elsewhere';
    return (
      <main className="capture-wait scroll">
        <section>
          <span className="capture-icon">
            <Mic size={29} aria-hidden />
          </span>
          <div role="status" aria-live="polite">
            <h1>{wait ? '另一窗口正在记课' : '有一段录音尚未保存'}</h1>
            {wait ? (
              <p>请回到原窗口继续。录音保存后，这里会自动打开最新资料。也可以关闭此窗口。</p>
            ) : (
              <p>
                暂时无法判断其他窗口是否还在录音。请先检查其他知隙窗口，包括暂停的录音。确认录音已中断后，再恢复暂存片段。
              </p>
            )}
          </div>
          {wait ? (
            <div className="capture-caption">
              <AudioLines size={18} aria-hidden />
              正在等待原窗口
            </div>
          ) : (
            <div className="wrap">
              <Btn icon={RotateCcw} onClick={() => location.reload()}>
                重新检查
              </Btn>
              <Btn tone="accent" onClick={confirmCaptureClosed}>
                已确认中断，恢复片段
              </Btn>
            </div>
          )}
        </section>
      </main>
    );
  }
  if (status === 'recover' || (status === 'broken' && useProtection.getState().copy))
    return <RecoveryScreen />;
  if (status === 'opening' || status === 'broken')
    return (
      <div className="boot">
        <img width={60} src="./logo.svg" alt="" />
        <h2>知隙 · MindGap</h2>
        {status === 'broken' ? (
          <>
            <p>{useSpace.getState().problem}</p>
            <Btn onClick={() => location.reload()}>重新打开</Btn>
          </>
        ) : (
          <span className="sub">正在打开本机资料库…</span>
        )}
      </div>
    );
  return <Frame />;
}
