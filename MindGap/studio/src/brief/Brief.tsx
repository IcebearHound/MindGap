import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  History,
  Search,
  LoaderCircle,
  MessageCircle,
  Square,
  X,
  Plus,
  CalendarDays,
  BookOpen,
  PencilLine,
  Layers3,
  ListChecks,
  ChartNoAxesColumn,
  CornerUpLeft,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { type Lesson } from '../core/model.ts';
import { useData } from '../core/vault.ts';
import { back, go, sheet, close, toast, useUI } from '../core/navigation.ts';
import { openLesson, openSource } from '../core/open.ts';
import { clock, dateLabel, excerpt, eventStart, eventEnd, relativeDay, dayOf, hour } from '../core/time.ts';
import { Btn, IconBtn, confirmAction, useLayer } from '../ui/common.tsx';
import { showTurn } from '../ui/Chat.tsx';
import { Rich } from '../ui/Rich.tsx';
import { noticeEditor } from '../screens/Planner.tsx';
import { Agenda, BoardNotes, Classes, Homework, Mastery, Review, Panel, Resume } from './Panels.tsx';
import { Quiz } from './Quiz.tsx';
import { Orbit } from './Orbit.tsx';
import { dataset, modules, priority, titles, type Module, type Daily } from './plan.ts';
import { photoSearch, photoShortcut } from './photos.ts';
import { answer, connection, threadFor, type Reply } from './assistant.ts';
import './brief.css';

const menu: Record<Module, string> = {
  agenda: '今天有什么安排',
  homework: '有哪些待交作业',
  classes: '最近课堂',
  mastery: '我的掌握情况',
  review: '今天复习什么',
  quiz: '考我一道题',
};
const key = 'mindgap.brief.modules';
const initial: Module[] = ['agenda', 'review', 'homework', 'classes', 'mastery', 'quiz'];
function preferences(): Module[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) || 'null');
    if (Array.isArray(raw)) {
      const valid = [...new Set<Module>(raw.filter((k) => modules.includes(k)))];
      if (valid.length && valid.join() !== initial.join()) return valid;
    }
  } catch {
    /* Use the complete feed when storage is unavailable. */
  }
  return initial;
}
function Customize({
  value,
  save,
  clear,
}: {
  value: Module[];
  save: (v: Module[]) => void;
  clear?: () => void;
}) {
  const layer = useLayer();
  const [list, choose] = useState(value);
  return (
    <div className="stack">
      <p className="sub small-text">置顶的内容会先发来。其他内容可以点消息框旁的「＋」来问。</p>
      {[...list, ...modules.filter((m) => !list.includes(m))].map((m, i) => (
        <div key={m} className="brief-pref">
          <label>
            <input
              type="checkbox"
              checked={list.includes(m)}
              onChange={() => choose(list.includes(m) ? list.filter((v) => v !== m) : [...list, m])}
            />
            {titles[m]}
          </label>
          {list.includes(m) && i > 0 && (
            <button
              className="brief-more"
              aria-label={'置顶' + titles[m]}
              onClick={() => choose([m, ...list.filter((v) => v !== m)])}
            >
              <ArrowUp size={15} />
              置顶
            </button>
          )}
        </div>
      ))}
      {clear && (
        <button
          className="brief-more bad"
          onClick={() =>
            confirmAction(
              '清空这次对话？',
              '会移除日报里的问答消息和草稿。课堂讲解、日程和作答记录仍会保留。',
              () => {
                clear();
                close(layer);
              },
              '清空对话',
            )
          }
        >
          <Trash2 size={15} />
          清空对话
        </button>
      )}
      <div className="brief-row">
        <button className="link" onClick={() => choose(initial)}>
          恢复默认
        </button>
        <Btn
          tone="accent"
          disabled={!list.length}
          onClick={() => {
            try {
              localStorage.setItem(key, JSON.stringify(list));
            } catch {
              toast('仅本次生效，设备未允许保存偏好。', 'info');
            }
            save(list);
            close();
          }}
        >
          完成
        </Btn>
      </div>
    </div>
  );
}
function Thread({
  l,
  q,
  label,
  askTopic,
}: {
  l: Lesson;
  q: string;
  label: string;
  askTopic: (query: string) => void;
}) {
  const [match, setMatch] = useState<Awaited<ReturnType<typeof connection>>>();
  useEffect(() => {
    const ctl = new AbortController();
    setMatch(undefined);
    connection(l, q, ctl.signal)
      .then((value) => {
        if (!ctl.signal.aborted) setMatch(value);
      })
      .catch(() => {
        if (!ctl.signal.aborted) setMatch({ source: undefined, warning: '暂时没有检索到原文。' });
      });
    return () => ctl.abort();
  }, [l, q]);
  const source = match?.source;
  return (
    <Panel
      name="thread"
      icon={<Orbit />}
      title="课内线索"
      action={<small>{l.sample ? '示例课' : l.course || l.title}</small>}
    >
      <p className="brief-note">{label}</p>
      <h3 className="clamp">{q}</h3>
      {source ? (
        <button className="brief-quote" onClick={() => openSource(source)}>
          <span className="clamp">{excerpt(source.quote, 140)}</span>
          <small>
            {match?.warning ? '原文匹配' : '语义关联'} · {source.kind} P{source.page + 1}
            {l.audio ? ' · ' + clock(source.time) : ''}
            <ArrowUpRight size={13} />
          </small>
        </button>
      ) : (
        <p className="brief-empty">
          {!match ? (
            <>
              <LoaderCircle className="spin" size={16} />
              正在查找相关原文…
            </>
          ) : (
            match.warning || '没有直接匹配的段落。'
          )}
        </p>
      )}
      <div className="brief-row">
        <button className="brief-more" onClick={() => openLesson(l)}>
          回到课堂
        </button>
        <Btn tone="soft" small icon={MessageCircle} onClick={() => askTopic(q)}>
          请 AI 讲解
        </Btn>
      </div>
    </Panel>
  );
}
function CourseReply({ l, id, follow }: { l: Lesson; id: string; follow: () => void }) {
  const turn = l.history.find((t) => t.id === id);
  if (!turn) return <p className="msg-bubble">这条课堂讲解已移除。</p>;
  return (
    <Panel
      title="课堂讲解"
      name="explanation"
      icon={<Orbit />}
      action={
        <button className="brief-more" onClick={() => showTurn(l, turn.id)}>
          查看对话
          <ChevronRight size={14} />
        </button>
      }
    >
      <p className="brief-note">
        {l.sample ? '示例 · ' : ''}
        {l.title} · P{turn.page + 1} · {turn.mode}
      </p>
      <Rich lesson={l} page={turn.page} text={turn.answer} />
      <div className="brief-refs">
        {turn.refs.slice(0, 4).map((ref, i) => (
          <button key={i} onClick={() => openSource(ref)} title={ref.quote}>
            {ref.kind} P{ref.page + 1}
            <ArrowUpRight size={12} />
          </button>
        ))}
      </div>
      <div className="brief-row">
        <button className="brief-more" onClick={follow}>
          继续追问
        </button>
        <button className="brief-more" onClick={() => openLesson(l, { page: turn.page, time: turn.time })}>
          回到原页
          <ArrowRight size={15} />
        </button>
      </div>
    </Panel>
  );
}
type Send = (text: string, lesson?: Lesson) => void;
const icons = {
  agenda: CalendarDays,
  classes: BookOpen,
  review: Layers3,
  mastery: ChartNoAxesColumn,
  quiz: PencilLine,
  homework: ListChecks,
};
function Tools({ send }: { send: Send }) {
  return (
    <div className="msg-tools">
      {modules.map((m) => {
        const Icon = icons[m];
        return (
          <button
            key={m}
            onClick={() => {
              close();
              send(menu[m]);
            }}
          >
            <span>
              <Icon size={22} />
            </span>
            {titles[m]}
          </button>
        );
      })}
    </div>
  );
}
function Attachment({ name, d, now }: { name: Module; d: Daily; now: number }) {
  switch (name) {
    case 'agenda':
      return <Agenda d={d} now={now} />;
    case 'homework':
      return <Homework d={d} now={now} />;
    case 'review':
      return <Review d={d} />;
    case 'mastery':
      return <Mastery d={d} />;
    case 'classes':
      return d.photos ? <BoardNotes d={d} /> : <Classes d={d} />;
    case 'quiz':
      return <Quiz d={d} />;
  }
}

function greeting(now: number) {
  const h = new Date(now).getHours();
  return h < 6 ? '夜深了。' : h < 11 ? '早上好。' : h < 14 ? '中午好。' : h < 18 ? '下午好。' : '晚上好。';
}
function summary(m: Module, d: Daily, now: number) {
  switch (m) {
    case 'agenda': {
      const e = d.next;
      if (!e) return d.agenda.length ? '今天的安排都已结束。' : '想先把今天的课加进日程吗？';
      const lead = e.sample ? '按示例课表，' : '';
      if (e.sample && d.agenda.every((item) => item.sample) && eventStart(e) > now)
        return (
          '示例课表里还有 ' +
          d.agenda.filter((item) => !item.completed && eventEnd(item) > now).length +
          ' 项安排。'
        );
      return (
        lead +
        (eventStart(e) <= now
          ? '「' + excerpt(e.title, 30) + '」正在进行。'
          : '「' + excerpt(e.title, 30) + '」' + e.time + ' 开始。')
      );
    }
    case 'homework': {
      const e = d.urgent ?? d.pending[0];
      if (!e) return '有新作业的话，可以在这里记下截止时间。';
      return (
        '「' +
        excerpt(e.title, 30) +
        '」' +
        (eventEnd(e) < now ? '已过截止时间。' : relativeDay(e.endDate || e.date) + ' ' + e.end + ' 截止。')
      );
    }
    case 'review': {
      if (d.focus?.c) return '上次这道题没能独立答对，今天再试一次？';
      if (!d.due.length)
        return d.selected ? '想加练的话，可以从课堂里挑一道题。' : '先导入一份课件，就可以制作复习卡。';
      return d.deck === '示例卡'
        ? '这里有 ' + d.due.length + ' 张示例卡，想试试吗？'
        : '今天有 ' + d.due.length + ' 张卡要复习，先试试第一张？';
    }
    case 'classes': {
      const l = d.selected;
      if (!l) return '导入一份课件，我就能帮你找原文、出题。';
      const title = l.slides[l.page]?.title?.trim();
      return title
        ? '上次' + (l.audio ? '听' : '读') + '到「' + excerpt(title, 50) + '」'
        : '上次看到「' + excerpt(l.title, 32) + '」的第 ' + (l.page + 1) + ' 页。';
    }
    case 'mastery':
      return d.answers.length ? '这是你近七天的作答记录。' : '做一道题，就能在这里看到作答记录。';
    case 'quiz':
      return '要不要用一道题试试？';
  }
}

function DailyMessages({
  d,
  now,
  order,
  send,
  expanded,
  toggle,
}: {
  d: Daily;
  now: number;
  order: Module[];
  send: Send;
  expanded: boolean;
  toggle: () => void;
}) {
  const thread = useMemo(() => threadFor(d), [d]);
  const task = priority(d, now);
  const l = d.selected;
  const routine: Module[] =
    order === initial
      ? [
          task.event || task.card ? task.key : d.agenda.length ? 'agenda' : 'classes',
          d.focus?.c && task.key === 'review'
            ? 'mastery'
            : l
              ? 'classes'
              : d.homework.length
                ? 'homework'
                : 'agenda',
        ]
      : order.slice(0, 2);
  // Keep a short opening in the conversation. Anything not featured still
  // has its own live message in the full report.
  const top = [...new Set(routine)].filter(
    (m) => m !== 'agenda' || d.agenda.length || order !== initial || !l,
  );
  const rest = order.filter((m) => !top.includes(m));
  const showThread = thread && order.includes('classes');
  return (
    <section className="msg-daily" aria-label="AI 日报">
      <div className="msg-stamp">
        <b>AI 日报</b>
        {dateLabel(d.day, true)}
      </div>
      {top.map((m, i) => (
        <div key={m} className="msg-group">
          <p className="msg-bubble">
            {!i && greeting(now)}
            {summary(m, d, now)}
          </p>
          {m === 'classes' && l ? (
            <Resume l={l} explain={() => send('讲解这一页：' + (l.slides[l.page].title || l.title), l)} />
          ) : (
            <Attachment name={m} d={d} now={now} />
          )}
        </div>
      ))}
      {(rest.length > 0 || showThread || (top.includes('classes') && !!l)) && (
        <>
          <button className="msg-expand" aria-expanded={expanded} onClick={toggle}>
            {expanded ? '收起日报' : '查看完整日报'}
            <ChevronDown size={15} />
          </button>
          {expanded && (
            <div className="msg-extra">
              {showThread && (
                <Thread
                  l={thread.lesson}
                  q={thread.question}
                  label={thread.label}
                  askTopic={(q) => send(q, thread.lesson)}
                />
              )}
              {rest.map((m) => (
                <Attachment key={m} name={m} d={d} now={now} />
              ))}
              {top.includes('classes') && l && <Classes d={d} />}
            </div>
          )}
        </>
      )}
    </section>
  );
}

type Message = {
  id: number;
  at: number;
  query: string;
  reply?: Reply;
  error?: string;
  chosen?: string;
  quote?: Reply;
};
type Session = { day: string; items: Message[]; draft: string; expanded: boolean };
// Keep the conversation across in-app jumps to a slide or a recording, never
// write typed prompts to local storage or copy them into a workspace export.
function empty(day: string): Session {
  return { day, items: [], draft: '', expanded: false };
}
let recent = empty('');
let sequence = 0;
function photoSummary(d: Daily, date: string, req: Reply['request']) {
  const count = d.photos?.length ?? 0;
  const when = req.period ? date + '，' : '';
  if (req.phrase) {
    const term = '「' + excerpt(req.phrase, 26) + '」';
    if (count) return when + '有 ' + count + ' 张课堂照片匹配' + term + '。';
    return when + '在笔记和识别文字里没找到' + term + '。可以换个短词，或先在笔记里识字。';
  }
  if (count) return when + '找到 ' + count + ' 张课堂照片。';
  return when + '没有找到已保存的课堂照片。' + (req.period ? '' : '可以在课堂的「笔记」里点「补照片」。');
}

function Response({ reply, now, follow }: { reply: Reply; now: number; follow: () => void }) {
  const w = useData();
  const req = reply.request;
  const d = useMemo(() => dataset(w, now, req), [w, now, req]);
  const l = d.lessons.find((x) => x.id === reply.answer?.lesson);
  const dated = req.period && req.panels.some((m) => m === 'agenda' || m === 'homework');
  const hasAgenda = req.panels.includes('agenda');
  const first = req.panels[0];
  const next = d.agenda.length === 1 ? d.agenda[0] : undefined;
  const date = d.from === d.to ? dateLabel(d.from, true) : dateLabel(d.from) + ' 至 ' + dateLabel(d.to);
  return (
    <div className="msg-group">
      {reply.warning && <p className="msg-bubble">{reply.warning}</p>}
      {d.photos && <p className="msg-bubble">{photoSummary(d, date, req)}</p>}
      {!dated && !d.photos && first && !reply.warning && first !== 'quiz' && (
        <p className="msg-bubble">{summary(first, d, now)}</p>
      )}
      {dated && (
        <p className="msg-bubble msg-date">
          {date}
          {hasAgenda
            ? next
              ? '，' + next.time + ' 有「' + excerpt(next.title, 38) + '」。'
              : '，' + (d.agenda.length ? '有 ' + d.agenda.length + ' 项安排。' : '没有安排。')
            : d.homework.length
              ? '，有 ' + d.homework.length + ' 项作业。'
              : '没有要交的作业。'}
        </p>
      )}
      {req.panels.map((m) => (
        <Attachment key={m} name={m} d={d} now={now} />
      ))}
      {reply.answer &&
        (l ? (
          <>
            <CourseReply l={l} id={reply.answer.turn} follow={follow} />
            <Quiz d={d} />
          </>
        ) : (
          <p className="msg-bubble">这节课已移除。</p>
        ))}
    </div>
  );
}

function suggestions(last: Reply | undefined, photoPrompt: string | undefined) {
  if (last?.request.photos)
    return [
      last.request.period === '昨天' ? '今天呢？' : '昨天呢？',
      last.request.period || last.request.phrase ? '全部板书' : '本周的板书',
    ];
  if (last?.answer) return ['再举个例子', '这节课考我一道题'];
  if (last?.request.panels.some((m) => m === 'agenda' || m === 'homework'))
    return [last.request.period === '明天' ? '后天呢？' : '明天呢？', '今天复习什么？'];
  if (last?.request.panels.includes('quiz')) return ['我的掌握情况', '今天复习什么？'];
  return photoPrompt ? [photoPrompt, '明天的安排', '待交作业'] : ['明天的安排', '待交作业', '考我一道题'];
}

export default function Brief() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const day = dayOf(new Date(now));
  return <Conversation key={day} day={day} now={now} />;
}

function Conversation({ day, now }: { day: string; now: number }) {
  const w = useData();
  const d = useMemo(() => dataset(w, now), [w, now]);
  const focus = useUI((s) => s.route.node === 'ask');
  const [order, setOrder] = useState(preferences);
  const photoPrompt = useMemo(
    () => (order.includes('classes') ? photoShortcut(d.lessons, day) : undefined),
    [d.lessons, day, order],
  );
  const [session, setSession] = useState(() => (recent.day === day ? recent : empty(day)));
  const { items, draft, expanded } = session;
  const [quote, setQuote] = useState<Reply>();
  const [stage, setStage] = useState('');
  const [away, setAway] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const control = useRef<AbortController | null>(null);
  const atBottom = useRef(false);
  const [limit, show] = useState(8);
  const latest = items.at(-1);
  const last = items.findLast((m) => m.reply)?.reply;
  const update = (patch: Partial<Session>) => setSession((s) => ({ ...s, ...patch }));
  const measure = () => {
    const el = log.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottom.current = distance < 10;
    setAway(distance > 100);
  };
  const jump = (end = false) => {
    const el = log.current;
    if (el) el.scrollTop = end ? el.scrollHeight : 0;
  };
  useLayoutEffect(() => {
    if (focus) input.current?.focus();
    return () => control.current?.abort();
  }, [focus]);
  useLayoutEffect(() => {
    recent = {
      ...session,
      items: items.filter((m) => m.reply || m.error),
      draft: latest && !latest.reply && !latest.error ? latest.query : draft,
    };
  }, [session]);
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    const fit = () => {
      field.style.height = 'auto';
      field.style.height = field.scrollHeight + 'px';
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [draft]);
  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    if (latest) el.querySelector('.msg-turn:last-child')?.scrollIntoView({ block: 'start' });
    else el.scrollTop = 0;
    measure();
  }, [latest]);
  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    let height = el.clientHeight;
    const resize = new ResizeObserver(() => {
      if (el.clientHeight !== height && atBottom.current && el.querySelector('.msg-turn'))
        el.scrollTop = el.scrollHeight;
      height = el.clientHeight;
      measure();
    });
    resize.observe(el);
    resize.observe(el.firstElementChild!);
    return () => resize.disconnect();
  }, []);
  function stop() {
    control.current?.abort();
    control.current = null;
    setStage('');
    setSession((s) => ({
      ...s,
      items: s.items.map((m) => (m.reply || m.error ? m : { ...m, error: '已停止回答' })),
    }));
  }
  async function send(raw: string, lesson?: Lesson, quoted?: Reply) {
    const text = raw.trim();
    if (!text) return;
    if (control.current) {
      toast('请先停止当前回答。', 'info');
      return;
    }
    const ctl = new AbortController();
    control.current = ctl;
    const message: Message = {
      id: ++sequence,
      query: text,
      at: Date.now(),
      chosen: lesson?.id,
      quote: quoted,
    };
    const current = () => control.current === ctl && !ctl.signal.aborted;
    const finish = (patch: Partial<Message>) =>
      setSession((s) => ({
        ...s,
        items: s.items.map((m) => (m.id === message.id ? { ...message, ...patch } : m)),
      }));
    setStage('正在整理…');
    setQuote(undefined);
    setSession((s) => ({ ...s, draft: raw === s.draft ? '' : s.draft, items: [...s.items, message] }));
    try {
      const reply = await answer(
        w,
        text,
        message.at,
        quoted ?? last,
        ctl.signal,
        (msg) => {
          if (current()) setStage(msg);
        },
        lesson,
        !!quoted,
      );
      if (!current()) return;
      finish({ reply });
      if (reply.request.create && reply.request.panels.some((m) => m === 'agenda' || m === 'homework')) {
        noticeEditor(
          text.replace(
            /^(?:请)?(?:帮我)?(?:添加|新增|新建|创建|帮我记|记一条|安排)(?:一条|一个)?(?:日程)?[：: ]*/,
            '',
          ),
        );
      }
    } catch (e) {
      if (current()) finish({ error: e instanceof Error ? e.message : '没有完成，请重试。' });
    } finally {
      if (current()) {
        setStage('');
        control.current = null;
      }
    }
  }
  const canSend = !!draft.trim() && draft.trim() !== photoSearch;
  function submit(e: FormEvent) {
    e.preventDefault();
    if (stage || !canSend) return;
    void send(draft, undefined, quote);
    input.current?.focus({ preventScroll: true });
  }
  function customize() {
    sheet(
      '定制日报',
      <Customize
        value={order}
        save={(v) => {
          setOrder(v.join() === initial.join() ? initial : v);
          update({ expanded: false });
          jump();
        }}
        clear={
          items.length || draft
            ? () => {
                stop();
                setQuote(undefined);
                setSession(empty(day));
                jump();
              }
            : undefined
        }
      />,
      's',
    );
  }
  function expand() {
    update({ expanded: !expanded });
    if (expanded) jump();
  }
  function earlier() {
    const el = log.current!;
    const height = el.scrollHeight;
    show(limit + 8);
    requestAnimationFrame(() => {
      el.scrollTop += el.scrollHeight - height;
    });
  }
  return (
    <div className="brief">
      <header className="msg-top">
        <button className="msg-back" onClick={back} aria-label="返回">
          <ChevronLeft size={26} />
          <span>返回</span>
        </button>
        <button className="msg-contact" aria-label="定制日报" title="定制日报" onClick={customize}>
          <span className="msg-face">
            <Orbit size={35} />
          </span>
          <b>
            知隙 AI
            <ChevronRight size={13} />
          </b>
        </button>
        <div className="msg-tools-top">
          {items.length > 0 && <IconBtn icon={CalendarDays} label="回日报" onClick={() => jump()} />}
          <IconBtn icon={History} label="学习日报" onClick={() => go('digest')} size={22} />
        </div>
      </header>
      <div
        className="msg-log scroll"
        ref={log}
        onScroll={measure}
        role="log"
        aria-label="知隙 AI 对话"
        aria-relevant="additions"
      >
        <div className="msg-stream">
          <DailyMessages d={d} now={now} order={order} expanded={expanded} toggle={expand} send={send} />
          {items.length > limit && (
            <button className="msg-expand" onClick={earlier}>
              查看更早的消息
            </button>
          )}
          {items.slice(-limit).map((m, i, arr) => (
            <article className="msg-turn" key={m.id}>
              {(!i || m.at - arr[i - 1].at > 300000) && (
                <div className="msg-stamp">今天 {hour(new Date(m.at))}</div>
              )}
              <div className="msg-sent">
                {m.quote && (
                  <small>
                    <CornerUpLeft size={12} />
                    {excerpt(m.quote.query, 30)}
                  </small>
                )}
                <p>{m.query}</p>
              </div>
              {m.reply ? (
                <Response
                  reply={m.reply}
                  now={now}
                  follow={() => {
                    setQuote(m.reply);
                    input.current?.focus();
                  }}
                />
              ) : m.error ? (
                <div className="msg-failed">
                  <span>{m.error}</span>
                  <button
                    onClick={() =>
                      send(
                        m.query,
                        w.lessons.find((l) => l.id === m.chosen),
                        m.quote,
                      )
                    }
                  >
                    <RotateCw size={14} />
                    重试
                  </button>
                </div>
              ) : (
                <div className="msg-writing" role="status">
                  <span className="msg-bubble">
                    <i />
                    <i />
                    <i />
                  </span>
                  {stage}
                </div>
              )}
            </article>
          ))}
        </div>
      </div>
      <div className="msg-dock">
        {items.length > 0 && away && (
          <IconBtn className="msg-jump" icon={ArrowDown} label="最新消息" onClick={() => jump(true)} />
        )}
        {!stage && !draft && !quote && (
          <div className="msg-suggest">
            {suggestions(last, photoPrompt).map((q) => (
              <button key={q} onClick={() => send(q)}>
                {q}
              </button>
            ))}
            {last?.request.photos && (
              <button
                className="msg-find"
                onClick={() => {
                  update({ draft: photoSearch });
                  input.current?.focus({ preventScroll: true });
                }}
              >
                <Search size={15} />
                搜原词
              </button>
            )}
          </div>
        )}
        {quote && (
          <div className="msg-quote">
            <CornerUpLeft size={16} />
            <span className="cut">回复：{quote.query}</span>
            <IconBtn label="取消引用" icon={X} onClick={() => setQuote(undefined)} />
          </div>
        )}
        <form onSubmit={submit} className="msg-compose">
          <IconBtn
            className="msg-plus"
            label="学习工具"
            size={24}
            disabled={!!stage}
            icon={Plus}
            onClick={() => sheet('学习工具', <Tools send={send} />, 's')}
          />
          <div className="msg-field">
            <textarea
              ref={input}
              rows={1}
              maxLength={1800}
              enterKeyHint="send"
              aria-label="问知隙 AI"
              placeholder="发消息给知隙"
              value={draft}
              onChange={(e) => update({ draft: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  submit(e);
                }
              }}
            />
            {stage ? (
              <button type="button" aria-label="停止回答" onClick={stop}>
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button type="submit" aria-label="发送给知隙" disabled={!canSend}>
                <ArrowUp size={22} strokeWidth={2.8} />
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
