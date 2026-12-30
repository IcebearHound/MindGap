import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { SquareDashed } from 'lucide-react';
import { openMasks, hasOriginal, RecallCheck } from '../ui/Memory.tsx';
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  AudioWaveform,
  BookCheck,
  BookOpen,
  BrainCircuit,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Folder,
  GraduationCap,
  Headphones,
  ImagePlus,
  Lightbulb,
  Link2,
  List,
  Maximize,
  MessageCircle,
  Mic,
  Minimize,
  MoreHorizontal,
  Network,
  NotebookPen,
  Paperclip,
  Plus,
  Presentation,
  Settings,
  Share2,
  Sparkles,
  Target,
  Type,
  Waypoints,
} from 'lucide-react';
import { useData, getLesson, data, change } from '../core/vault.ts';
import { type Lesson as Course, uid, courseLabel } from '../core/model.ts';
import { canListen } from '../pwa/status.ts';
import { today, excerpt, clamp, dateLabel } from '../core/time.ts';
import { pageCard } from '../core/practice.ts';
import { useUI, ui, back, close, focusMode, go, sheet, toast, work, type Tab } from '../core/navigation.ts';
import { listen } from '../listen/index.tsx';
import { openMap } from '../core/open.ts';
import { isBusy, usePlayer, player, loadTrack, playPause, pause, goPage } from '../core/media.ts';
import { timeline, originLabel, notesAt, pageOf, cuesAt } from '../core/timeline.ts';
import { findEvidence } from '../intelligence/retrieval.ts';
import { MonitorSmartphone } from 'lucide-react';
import { LinkShortcut, openLink } from '../link/open.tsx';
import {
  Badge,
  Btn,
  IconBtn,
  CourseIcon,
  Section,
  More,
  Row,
  Field,
  Empty,
  Callout,
  task,
} from '../ui/common.tsx';
import { editTerm, explore, SourceRow } from '../ui/Rich.tsx';
import { NoteItem, allNotes, noteEditor, photoNote, exportNotes, type NoteLanding } from '../ui/Notes.tsx';
import { resolveCitation } from '../ui/citation.ts';
import { ask, askHint, supplement, showTurn, Composer, QuestionReturn } from '../ui/Chat.tsx';
import { Slide, editSlide, pagePicker } from '../ui/Slides.tsx';
import { slideSwipe } from '../ui/slideSwipe.ts';
import { CaptureBar, Playback, Transcript, setAnchor, proofread } from '../ui/Tape.tsx';
import { manageLesson, attach, confirmRecord, filesFor, startASR } from '../ui/Resources.tsx';
import { planPage } from './Planner.tsx';
import { practice, cardInfo, makeCard, proposals } from './Practice.tsx';
import { shareLesson } from './Transfer.tsx';
import { openHandout } from '../handout/index.ts';
import '../styles/lesson.css';

const tabs = [
  { key: 'notes', title: '笔记', icon: NotebookPen },
  { key: 'audio', title: '转写', icon: AudioLines },
  { key: 'chat', title: 'AI 讲解', icon: Sparkles },
  { key: 'links', title: '关联', icon: Link2 },
] as const;
// Match the single reading column, including short landscape phones. Keep
// the slide and notebook mounted when rotating; only the toolbars move.
const narrow = matchMedia('(max-width: 850px), (max-width: 960px) and (max-height: 520px)');
function watchLayout(update: () => void) {
  narrow.addEventListener('change', update);
  return () => narrow.removeEventListener('change', update);
}
type At = { l: Course; i: number };
function notes(l: Course) {
  pause();
  allNotes(l);
}
function PageNotes({ l, i, landing }: At & { landing?: NoteLanding }) {
  const list = useMemo(() => notesAt(l, i), [l, i]);
  const all = l.notes;
  const busy = usePlayer((p) => p.recording !== 'off');
  return (
    <div className="page-notes">
      <div className="between">
        <button className="notes-link" onClick={() => notes(l)}>
          <b>
            本页<span className="note-suffix">笔记</span>
          </b>
          <span>{list.length}</span>
        </button>
        <div className="note-tools">
          {!busy && (
            <button type="button" className="link" onClick={() => photoNote(l)}>
              <ImagePlus size={17} />
              补照片
            </button>
          )}
          <More onClick={() => notes(l)}>全部 {all.length} 条</More>
        </div>
      </div>
      {!list.length ? (
        <Empty
          title="给这一页留下线索"
          detail={busy ? '录音继续，笔记会自动定位到当前时刻。' : '记录一个疑问，或让 AI 对照本页整理要点。'}
          icon={NotebookPen}
        >
          <Btn tone="soft" icon={Plus} small className="empty-note-action" onClick={() => noteEditor(l)}>
            记一笔
          </Btn>
        </Empty>
      ) : (
        list.map((n) => (
          <NoteItem l={l} n={n} key={n.id} landing={landing?.note === n ? landing : undefined} />
        ))
      )}
      {!busy && (
        <button className="add-supplement" onClick={() => supplement(l, i)}>
          <Sparkles size={17} />
          对照课堂补记
          <ChevronRight size={14} />
        </button>
      )}
    </div>
  );
}
function Connections({ l, i }: At) {
  const pieces =
    l.slides[i].title +
    '\n' +
    l.slides[i].text +
    '\n' +
    cuesAt(l, i)
      .map((c) => c.text)
      .join('\n');
  const terms = l.terms.filter((t) => pieces.toLowerCase().includes(t.term.toLowerCase()));
  const questions = l.history
    .filter((x) => x.page === i)
    .slice(-8)
    .reverse();
  const cards = l.cards.filter((c) => c.page === i && !c.archived);
  function semantic() {
    const ls = data().lessons;
    task(
      '查找相关课堂',
      async (progress) => {
        progress(0.23, '在本机比对其他页面与笔记…');
        return findEvidence(ls, excerpt(pieces, 156), undefined, 10);
      },
      ({ choices, matched, warning }) => {
        const rows = choices.filter((s) => s.lesson !== l.id || s.page !== i);
        sheet(
          '相似课堂片段',
          <div className="stack">
            {warning && <Callout tone="peach">{warning}</Callout>}
            {matched && rows.length ? (
              rows.map((s, k) => <SourceRow source={s} key={k} />)
            ) : (
              <Empty title="没有找到足够相关的片段" />
            )}
          </div>,
        );
      },
    );
  }
  return (
    <div className="stack nearby">
      <div>
        <Section title="本页词条" count={terms.length}>
          <More onClick={() => editTerm(l)}>添加词条</More>
        </Section>
        <div className="actions prompts">
          {terms.slice(0, 24).map((x, k) => (
            <button type="button" key={k} onClick={() => explore(l, i, x.term)}>
              {x.term}
            </button>
          ))}
        </div>
        {!terms.length && <p className="sub small-text">点击课件文字查看释义，或创建自己的词条。</p>}
        {l.terms.length > 0 && (
          <button
            type="button"
            className="link full-glossary"
            onClick={() => sheet('本课词库', <Glossary l={l} i={i} />)}
          >
            全部词条 · {l.terms.length}
            <ChevronRight size={14} />
          </button>
        )}
      </div>
      <div>
        <Section title="复习卡" count={cards.length}>
          <More onClick={() => proposals(l, i)}>从本页出题</More>
        </Section>
        {cards.map((c) => (
          <Row
            icon={BookCheck}
            key={c.id}
            title={<span className="clamp">{c.question}</span>}
            sub={(c.sample ? '示例卡 · ' : '') + c.due + ' 复习'}
            onClick={() => cardInfo(l, c)}
          />
        ))}
        <Btn small tone="soft" icon={Plus} onClick={() => makeCard(l, i)}>
          自制复习卡
        </Btn>
      </div>
      <div>
        <Section title="相关问答" count={questions.length}>
          <More onClick={() => openMap(l.id)}>对话地图</More>
        </Section>
        {questions.map((h) => (
          <Row
            icon={MessageCircle}
            key={h.id}
            title={<span className="clamp">{h.question}</span>}
            sub={h.mode}
            onClick={() => showTurn(l, h.id)}
          />
        ))}
        {!questions.length && (
          <button type="button" className="link" onClick={() => ask(l, i)}>
            提出一个问题
            <ArrowRight size={15} />
          </button>
        )}
      </div>
      <Row icon={Network} title="找相似片段" sub="在课程资料里寻找相关知识" onClick={semantic} />
      <Row
        icon={CalendarClock}
        title="安排本页复习"
        sub="寻找空闲时间，加入学习日程"
        onClick={() => planPage(l, i)}
      />
    </div>
  );
}
function Glossary({ l, i }: At) {
  const [q, filter] = useState(''),
    [count, more] = useState(60);
  const entries = l.terms.filter((t) =>
    (t.term + ' ' + t.definition).toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <div className="stack">
      <input
        type="search"
        placeholder="查找词条"
        aria-label="查找词条"
        value={q}
        onChange={(e) => filter(e.target.value)}
      />
      <div>
        {entries.slice(0, count).map((t, k) => (
          <Row
            key={k}
            title={t.term}
            sub={<span className="clamp">{t.definition}</span>}
            onClick={() => explore(l, i, t.term)}
          />
        ))}
        {entries.length > count && <Btn onClick={() => more(count + 60)}>显示更多</Btn>}
      </div>
    </div>
  );
}
function lessonMenu(l: Course, i: number) {
  pause();
  const audio = canListen(l);
  sheet(
    '课堂工具',
    <div>
      <Row icon={MonitorSmartphone} title="设备互联" sub="接收手机拍照、课堂文件和便笺" onClick={openLink} />
      <Row icon={Paperclip} title="关联课堂资料" sub="录音、照片、字幕和附件" onClick={() => attach(l)} />
      <Row icon={Folder} title="课堂文件" sub={l.files.length + ' 个附件'} onClick={() => filesFor(l)} />
      {audio && (
        <Row
          icon={Headphones}
          title="原声精听"
          sub="按停顿分句、留白复述、用声音找位置"
          onClick={() => {
            close();
            listen(l);
          }}
        />
      )}
      {audio && (
        <Row icon={AudioWaveform} title="本机语音转写" sub="在设备上识别普通话" onClick={() => startASR(l)} />
      )}
      {l.cues.length > 0 && (
        <Row
          icon={audio ? Headphones : Edit3}
          title={audio ? '对照课件听校' : '对照课件校对'}
          sub={audio ? '回听疑似误识的词，逐处采纳' : '对照原文，逐处核对转写'}
          onClick={() => proofread(l)}
        />
      )}
      <Row icon={Headphones} title={l.audio ? '重新记课' : '开始录音'} onClick={() => confirmRecord(l)} />
      {l.audio && <Row icon={Target} title="校正课件与录音" onClick={() => setAnchor(l, i)} />}
      <Row icon={Edit3} title="校订本页文字" onClick={() => editSlide(l, i)} />
      {hasOriginal(l) && (
        <Row
          icon={SquareDashed}
          title="原页挖空复习"
          sub="框住答案，一处一处回想"
          onClick={() => openMasks(l, i)}
        />
      )}
      <Row icon={BrainCircuit} title="从课件出题" onClick={() => proposals(l, i)} />
      <Row icon={Waypoints} title="对话地图" onClick={() => openMap(l.id)} />
      <Row icon={CalendarClock} title="安排本页复习" onClick={() => planPage(l, i)} />
      <Row
        icon={BookOpen}
        title="随课讲义"
        sub="选取笔记、照片和原声片段，生成离线网页"
        onClick={() => openHandout(getLesson(l.id))}
      />
      <Row
        icon={Download}
        title="导出本课笔记"
        sub="Markdown · 含时间、页码和课堂依据"
        onClick={() => work(() => exportNotes(getLesson(l.id)))}
      />
      <Row icon={Share2} title="分享与接力" onClick={() => shareLesson(l.id)} />
      <Row icon={Settings} title="管理课堂" onClick={() => manageLesson(l)} />
    </div>,
  );
}
function PageRocker({ l, i }: At) {
  const n = l.slides.length;
  return (
    <div className={'page-rocker' + (n > 99 ? ' many-pages' : '')}>
      <IconBtn icon={ChevronLeft} label="上一页" disabled={i === 0} onClick={() => goPage(i - 1)} />
      <button
        aria-label={'第 ' + (i + 1) + ' 页，共 ' + n + ' 页'}
        title="课件目录"
        onClick={() => pagePicker(l, i)}
      >
        <b>{i + 1}</b>
        <span>/ {n}</span>
      </button>
      <IconBtn icon={ChevronRight} label="下一页" disabled={i === n - 1} onClick={() => goPage(i + 1)} />
    </div>
  );
}
function PageControls({
  l,
  i,
  compact,
  plain,
  setPlain,
}: {
  l: Course;
  i: number;
  compact: boolean;
  plain: boolean;
  setPlain: (x: boolean) => void;
}) {
  const busy = usePlayer((p) => p.recording !== 'off');
  const row = timeline(l)[i];
  const canFocus = useUI((s) => !s.route.study && !s.focus);
  const original = hasOriginal(l),
    alternate = l.sample || original;
  const count = l.masks?.[i]?.length ?? 0;
  return (
    <div className="page-controls">
      <div className="page-start">
        <button className="open-index" aria-label="目录" onClick={() => pagePicker(l, i)}>
          <List size={17} />
          <span>目录</span>
        </button>
        {original && !busy && (
          <button
            title="原页挖空复习"
            aria-label="原页挖空复习"
            className={'display-mode open-masks' + (count ? ' saved' : '')}
            onClick={() => openMasks(l, i)}
          >
            <SquareDashed size={16} />
            <span>挖空</span>
            {count > 0 && <b>{count}</b>}
          </button>
        )}
      </div>
      {!compact && <PageRocker l={l} i={i} />}
      <div className="slide-options">
        {!busy && (l.audio || l.cues.length > 0) && (
          <button
            type="button"
            aria-label={compact && l.audio ? '校正课件与录音' : '页码定位：' + originLabel(row)}
            title={'页码定位：' + originLabel(row)}
            className="anchor-label"
            onClick={() => setAnchor(l, i)}
          >
            <Link2 size={15} />
            <span>{compact ? '校正' : originLabel(row)}</span>
          </button>
        )}
        {alternate && (
          <button className="display-mode" onClick={() => setPlain(!plain)}>
            {plain ? <Presentation size={16} /> : <Type size={16} />}
            {plain ? (l.sample ? '交互' : '原页') : '文字'}
          </button>
        )}
        {compact && canFocus && !busy && (
          <IconBtn label="专注模式" icon={Maximize} onClick={() => focusMode(true)} />
        )}
      </div>
    </div>
  );
}
type Recall = { text: string; visible: boolean; saved?: string };
// Keep unsaved drafts in memory when moving between the class and its map.
// They never enter an exported package; replacing/deleting a page drops them.
const drafts = new WeakMap<Course['slides'][number], string>();
function Mask({
  l,
  i,
  answer,
  write,
}: {
  l: Course;
  i: number;
  answer: Recall;
  write: (next: Recall) => void;
}) {
  const prompt = l.slides[i].title;
  return (
    <div className="recall-mask">
      <div className="mask-symbol">
        <EyeOff size={27} />
      </div>
      <div className="centered">
        <Badge tone={l.tone}>闭卷回忆 · P{i + 1}</Badge>
        <h2>{prompt}</h2>
        <p>不看原文，试着描述关键条件和结论。</p>
      </div>
      <textarea
        rows={4}
        value={answer.text}
        onChange={(e) => write({ ...answer, text: e.target.value })}
        maxLength={6000}
        aria-label="我的回忆"
        placeholder="我记得这一页讲的是…"
      />
      <div className="actions">
        <Btn tone="accent" icon={Eye} onClick={() => write({ ...answer, visible: true })}>
          对照原文
        </Btn>
        <Btn icon={Lightbulb} onClick={() => askHint(l, i)}>
          给我提示
        </Btn>
      </div>
    </div>
  );
}
function RecallReview({
  l,
  i,
  answer,
  write,
}: {
  l: Course;
  i: number;
  answer: Recall;
  write: (next: Recall) => void;
}) {
  const cards = l.cards.filter((c) => c.page === i && !c.archived);
  const origin = timeline(l)[i].start;
  function save() {
    if (!answer.text.trim()) return;
    const id = answer.saved || uid();
    change(l.id, (x) => {
      const entry = x.notes.find((n) => n.id === id);
      if (entry) {
        entry.text = answer.text.trim();
        entry.updated = Date.now();
      } else
        x.notes.push({
          id,
          type: 'recall',
          text: answer.text.trim(),
          created: today(),
          time: origin,
          pinnedPage: i,
          updated: Date.now(),
          star: false,
        });
    });
    write({ ...answer, saved: id });
    toast('本次回忆已保存在本页笔记。');
  }
  return (
    <div className="stack recall-after">
      <div className="between">
        <h3>我的回忆</h3>
        <Btn small icon={EyeOff} onClick={() => write({ ...answer, visible: false })}>
          遮住原文
        </Btn>
      </div>
      <Field label="对照课件，标出遗漏的条件">
        <textarea
          aria-label="补充我的回忆"
          value={answer.text}
          onChange={(e) => write({ ...answer, text: e.target.value })}
          rows={4}
          maxLength={6000}
        />
      </Field>
      <div className="actions">
        <Btn small tone="soft" disabled={!answer.text.trim()} icon={NotebookPen} onClick={save}>
          {answer.saved ? '更新笔记' : '保存到笔记'}
        </Btn>
        <Btn
          small
          icon={Sparkles}
          onClick={() =>
            ask(
              l,
              i,
              answer.text
                ? '对照这一页，检查我的解释有没有漏掉条件：' + answer.text.slice(0, 1400)
                : '解释一下这页的关键条件。',
            )
          }
        >
          检查理解
        </Btn>
      </div>
      <RecallCheck l={l} i={i} text={answer.text} />
      <hr />
      <Section title="独立自测" count={cards.length}>
        <More onClick={() => proposals(l, i)}>从课件出题</More>
      </Section>
      {cards.map((c) => (
        <Row
          key={c.id}
          icon={BrainCircuit}
          title={c.question}
          sub={(c.sample ? '示例卡 · ' : '') + (c.topic ? '变式练习' : c.derived?.kind || '闭卷回忆')}
          onClick={() => practice(l, c)}
        />
      ))}
      {!cards.length && (
        <Btn icon={Plus} onClick={() => makeCard(l, i)}>
          为本页制作复习卡
        </Btn>
      )}
      <Btn tone="quiet" icon={CalendarClock} onClick={() => planPage(l, i)}>
        安排本页复测
      </Btn>
    </div>
  );
}
function LessonRoom({ id }: { id: string }) {
  const l = useData().lessons.find((l) => l.id === id)!;
  const r = useUI((s) => s.route);
  const tab = r.tab || 'notes',
    study = !!r.study;
  const [plain, reading] = useState(false);
  const [landing, setLanding] = useState<NoteLanding>();
  const focus = useUI((s) => s.focus);
  const [answers, respond] = useState<Record<number, Recall>>({});
  const i = usePlayer((s) => (s.id === id ? clamp(s.page, 0, l.slides.length - 1) : l.page));
  const busy = usePlayer((s) => s.recording !== 'off');
  // The recording dock moves between two layout branches when a phone rotates.
  const micGuide = useState(false);
  const answer = answers[i] || { text: drafts.get(l.slides[i]) || '', visible: false };
  const write = (a: Recall) => {
    if (
      a.text.trim() &&
      (!a.saved || getLesson(id).notes.find((n) => n.id === a.saved)?.text !== a.text.trim())
    )
      drafts.set(l.slides[i], a.text);
    else drafts.delete(l.slides[i]);
    respond((v) => ({ ...v, [i]: a }));
  };
  const hidden = study && !answer.visible;
  const direct = hidden && pageCard(l, i);
  const stage = useRef<HTMLDivElement>(null),
    panel = useRef<HTMLDivElement>(null),
    body = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLDivElement>(null);
  // Keep one scroll surface on phones. The tabs jump into that same surface,
  // and the active section follows both touch scrolling and citation jumps.
  const compact = useSyncExternalStore(watchLayout, () => narrow.matches);
  const [readingPanel, setReadingPanel] = useState(!!r.tab && tab !== 'notes');
  function trackReading() {
    const scroll = body.current,
      book = selected.current;
    if (!compact || !scroll || !book || study) return;
    setReadingPanel(scroll.scrollTop > 0 && book.offsetTop - scroll.scrollTop < scroll.clientHeight * 0.4);
  }
  function tabTo(next: Tab | 'slide') {
    if (next !== 'slide') useUI.setState({ route: { ...r, tab: next } });
    if (!compact) return;
    setReadingPanel(next !== 'slide');
    body.current?.scrollTo(0, next === 'slide' ? 0 : (selected.current?.offsetTop ?? 0));
  }
  function toggle() {
    pause();
    if (focus) focusMode(false);
    useUI.setState({ route: { ...r, study: !study } });
    if (!study) write({ ...answer, visible: false });
  }
  useLayoutEffect(() => {
    const entry = getLesson(id);
    let live = true;
    if (!isBusy())
      work(async () => {
        await loadTrack(entry, r.page ?? entry.page, r.time ?? entry.pos);
        if (live && r.node === 'autoplay' && !r.study && player().ready) await playPause();
      });
    const noteId = r.noteSource?.note ?? r.node;
    if (noteId && tab === 'notes') {
      const note = entry.notes.find((n) => n.id === noteId);
      const result = r.noteSource && resolveCitation(entry, r.noteSource);
      if (note && result?.state !== 'unavailable')
        setLanding({ note, match: result?.state === 'found' ? result.match : undefined });
    }
    return () => {
      live = false;
    };
  }, [id]);
  useLayoutEffect(() => {
    stage.current?.scrollTo(0, 0);
    panel.current?.scrollTo(0, 0);
    if (compact) {
      const toNotebook = !study && !focus && readingPanel && selected.current;
      body.current?.scrollTo(0, toNotebook ? toNotebook.offsetTop : 0);
      if (study || focus) setReadingPanel(false);
    }
  }, [i, study, tab, hidden, focus, compact]);
  // Reset any pending gesture if playback turns the page first. A swipe
  // during recording must never silently add a visit to the saved timeline.
  useLayoutEffect(() => {
    if (!compact || study || busy || l.slides.length < 2 || !stage.current || !body.current) return;
    return slideSwipe(stage.current, body.current, (step) => {
      const next = i + step;
      const p = player();
      if (p.id !== id || p.page !== i || isBusy() || ui().layers.length) return false;
      if (next < 0 || next >= l.slides.length) return false;
      setReadingPanel(false);
      goPage(next);
      return true;
    });
  }, [id, compact, study, busy, i, l.slides.length, plain]);
  useEffect(() => {
    const scroll = body.current;
    if (!compact || !scroll) return;
    // The keyboard can shrink the app after focus. Keep the send button and
    // caret together, without locking the reader in place during scrolling.
    function revealInput() {
      const field = document.activeElement;
      if (field instanceof HTMLTextAreaElement && scroll?.contains(field)) {
        const box = field.closest('.chat-input') ?? field;
        (box.clientHeight <= scroll.clientHeight ? box : field).scrollIntoView({ block: 'nearest' });
      }
    }
    const observer = new ResizeObserver(revealInput);
    observer.observe(scroll);
    scroll.addEventListener('focusin', revealInput);
    return () => {
      observer.disconnect();
      scroll.removeEventListener('focusin', revealInput);
    };
  }, [compact]);
  // A landing belongs to one navigation and one revision of the note. Going
  // back to the same tab or page later must not replay the old selection.
  const atNote =
    landing &&
    !focus &&
    !study &&
    tab === 'notes' &&
    i === r.page &&
    l.notes.includes(landing.note) &&
    pageOf(l, landing.note) === i;
  useLayoutEffect(() => {
    if (!landing) return;
    if (!atNote) return setLanding(undefined);
    const frame = requestAnimationFrame(() => {
      const note = panel.current?.querySelector<HTMLElement>('.highlight-note');
      if (!note || !panel.current || !body.current) return;
      // The phone scroller already excludes the tab strip and capture dock.
      const height = Math.min(panel.current.clientHeight, body.current.clientHeight);
      const available = height - parseFloat(getComputedStyle(note).scrollMarginTop) - 12;
      const target = note.offsetHeight > available ? note.querySelector('mark') || note : note;
      target.scrollIntoView({
        block: target.getBoundingClientRect().height > available ? 'start' : 'center',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [landing, atNote]);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.isComposing ||
        e.defaultPrevented ||
        ui().layers.length ||
        (e.target as HTMLElement).closest('input,select,textarea,[contenteditable]')
      )
        return;
      const p = player();
      if (p.id !== id) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        goPage(p.page + (e.key === 'ArrowLeft' ? -1 : 1));
      } else if (e.code === 'Space' && !(e.target as HTMLElement).closest('button') && !study && !busy) {
        e.preventDefault();
        work(playPause);
      } else if (e.key.toLowerCase() === 'f' && !busy && !study) {
        e.preventDefault();
        focusMode(!ui().focus);
      }
    }
    function paste(e: ClipboardEvent) {
      if (study || e.defaultPrevented || ui().layers.length || !e.clipboardData) return;
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,[contenteditable]')) return;
      const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'));
      if (!file) return;
      e.preventDefault();
      work(() => photoNote(getLesson(id), file));
    }
    window.addEventListener('keydown', keys);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('keydown', keys);
      window.removeEventListener('paste', paste);
    };
  }, [id, study, busy]);
  const mask = { l, i, answer, write };
  const toolbar = (
    <div className="note-tabs" role="tablist" aria-label={compact ? '课堂内容' : '课堂侧栏'}>
      {compact && (
        <button type="button" role="tab" aria-selected={!readingPanel} onClick={() => tabTo('slide')}>
          课件
        </button>
      )}
      {tabs.map((x) => (
        <button
          key={x.key}
          type="button"
          role="tab"
          aria-selected={(!compact || readingPanel) && x.key === tab}
          onClick={() => tabTo(x.key)}
        >
          {(!compact || x.key === 'chat') && <x.icon size={16} />}
          {x.title}
        </button>
      ))}
    </div>
  );
  const rocker = <PageRocker l={l} i={i} />;
  return (
    <div
      className={
        'lesson-room' + (compact ? ' compact' : '') + (study ? ' studying' : '') + (focus ? ' focused' : '')
      }
    >
      <div className="lesson-top">
        <header className="lesson-head">
          <IconBtn
            icon={ArrowLeft}
            label="返回"
            className="back-lesson"
            onClick={() => {
              if (!isBusy()) pause();
              back();
            }}
          />
          <CourseIcon lesson={l} size={39} />
          <button className="lesson-name" type="button" title={l.title} onClick={() => lessonMenu(l, i)}>
            <small className="cut">
              {compact && readingPanel
                ? 'P' + (i + 1) + ' · ' + l.slides[i].title
                : (courseLabel(l) || dateLabel(l.date)) + (l.sample ? ' · 示例' : '')}
            </small>
            <b className="cut">{l.title}</b>
          </button>
          <span className="grow" />
          {!study && !busy && (
            <>
              <Btn icon={Paperclip} tone="quiet" className="lesson-attach" onClick={() => attach(l)}>
                关联资料
              </Btn>
              <Btn
                icon={l.audio ? Sparkles : Mic}
                tone="soft"
                className="lesson-explain"
                onClick={() => (l.audio ? ask(l, i) : confirmRecord(l))}
              >
                {l.audio ? '讲解本页' : '开始录音'}
              </Btn>
            </>
          )}
          {!busy && (
            <Btn
              icon={study ? BookOpen : GraduationCap}
              tone={study || compact ? 'soft' : 'accent'}
              className="review-toggle"
              aria-label={study ? '回到课堂' : '闭卷复习'}
              onClick={toggle}
            >
              {study ? '回到课堂' : compact ? '复习' : '闭卷复习'}
            </Btn>
          )}
          {!busy && !study && (!compact || focus) && (
            <IconBtn
              icon={focus ? Minimize : Maximize}
              label={focus ? '退出专注' : '专注模式'}
              onClick={() => focusMode(!focus)}
            />
          )}
          <LinkShortcut />
          <IconBtn icon={MoreHorizontal} label="课堂工具" onClick={() => lessonMenu(l, i)} />
        </header>
        {compact && !focus && !study && toolbar}
      </div>
      {r.fromQuestion && <QuestionReturn origin={r.fromQuestion} lesson={l} inactive={study || busy} />}
      <div className="lesson-body" ref={body} onScroll={trackReading}>
        <div className="stage-column">
          <div className="desk" ref={stage}>
            <div className="sheet-stage">
              {hidden ? (
                <Mask {...mask} />
              ) : (
                <Slide l={l} i={i} plain={plain} onPlain={() => reading(true)} />
              )}
            </div>
          </div>
          <div className="stage-foot">
            <PageControls l={l} i={i} compact={compact} plain={plain} setPlain={reading} />
            {!compact && !study && <Playback l={l} page={i} micGuide={micGuide} />}
          </div>
        </div>
        {!focus && (
          <aside className="notebook" ref={selected}>
            {study ? (
              hidden ? (
                <div className="study-aside">
                  <BookCheck size={35} />
                  <h3>先试着回忆</h3>
                  <p>已暂时隐藏笔记和转写。核对后再回听原声，或用变式题验证理解。</p>
                  {hasOriginal(l) && (
                    <Btn icon={SquareDashed} onClick={() => openMasks(l, i)}>
                      原页挖空复习
                    </Btn>
                  )}
                  {direct && (
                    <Btn tone="soft" icon={BrainCircuit} onClick={() => practice(l, direct)}>
                      {direct.sample ? '用示例卡自测' : '直接自测'}
                    </Btn>
                  )}
                </div>
              ) : (
                <div className="notebook-content" ref={panel}>
                  <RecallReview {...mask} />
                </div>
              )
            ) : (
              <>
                {!compact && (
                  <>
                    {toolbar}
                    <CaptureBar l={l} />
                  </>
                )}
                <div className="notebook-content" ref={panel} role="tabpanel">
                  {tab === 'notes' ? (
                    <PageNotes l={l} i={i} landing={landing} />
                  ) : tab === 'audio' ? (
                    busy ? (
                      <Empty
                        icon={AudioLines}
                        title="保存录音后再转写"
                        detail="翻页、拍照、手写和疑问标记会随录音一起保存。"
                      />
                    ) : (
                      <Transcript key={i} l={l} page={i} />
                    )
                  ) : tab === 'chat' ? (
                    <Composer key={i} id={id} inline compact={compact} page={i} />
                  ) : (
                    <Connections l={l} i={i} />
                  )}
                </div>
              </>
            )}
          </aside>
        )}
      </div>
      {compact && (
        <div className="class-dock">
          {study ? (
            rocker
          ) : (
            <Playback l={l} page={i} micGuide={micGuide}>
              {rocker}
            </Playback>
          )}
          {!study && !focus && <CaptureBar l={l} />}
        </div>
      )}
    </div>
  );
}
export default function LessonScreen() {
  const w = useData(),
    id = useUI((s) => s.route.id);
  if (!id || !w.lessons.some((l) => l.id === id))
    return (
      <Empty title="课堂已移除">
        <Btn onClick={() => go('library')}>返回课程资料</Btn>
      </Empty>
    );
  return <LessonRoom id={id} />;
}
