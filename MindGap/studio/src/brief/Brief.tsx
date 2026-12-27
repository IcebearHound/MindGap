import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  History,
  LoaderCircle,
  MessageCircle,
  Settings2,
  Square,
  X,
  NotebookText,
} from 'lucide-react';
import { type Lesson } from '../core/model.ts';
import { useData } from '../core/vault.ts';
import { go, sheet, close, toast, useUI } from '../core/navigation.ts';
import { openLesson, openSource } from '../core/open.ts';
import { clock, dateLabel, excerpt } from '../core/time.ts';
import { Btn, IconBtn, PageHeader } from '../ui/common.tsx';
import { ask, showTurn } from '../ui/Chat.tsx';
import { Rich } from '../ui/Rich.tsx';
import { practice } from '../screens/Practice.tsx';
import { eventInfo, noticeEditor } from '../screens/Planner.tsx';
import { importCourse } from '../ui/Resources.tsx';
import { Agenda, Classes, Homework, Mastery, Review, Panel } from './Panels.tsx';
import { Quiz } from './Quiz.tsx';
import { Orbit } from './Orbit.tsx';
import { dataset, modules, priority, titles, type Module, type Daily } from './plan.ts';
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
function preferences() {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) || 'null');
    if (Array.isArray(raw)) {
      const valid = [...new Set<Module>(raw.filter((k) => modules.includes(k)))];
      if (valid.length) return valid;
    }
  } catch {
    /* Use the complete feed when storage is unavailable. */
  }
  return initial;
}
function Customize({ value, save }: { value: Module[]; save: (v: Module[]) => void }) {
  const [list, choose] = useState(value);
  return (
    <div className="stack">
      <p className="sub small-text">选择每天想看的内容。未选的模块也可以随时问知隙。</p>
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
function Lead({ d, now, explain }: { d: Daily; now: number; explain: (l: Lesson) => void }) {
  const task = priority(d, now);
  function act() {
    if (task.event) return eventInfo(task.event.id);
    if (task.card && task.lesson) return practice(task.lesson, task.card);
    if (task.lesson) return openLesson(task.lesson);
    importCourse();
  }
  return (
    <section className="brief-lead">
      <div>
        <small>{task.event ? '日程提醒' : task.card ? '优先复习' : '接着学'}</small>
        <h2 className="clamp">{task.title}</h2>
        <p className="clamp">{task.why}</p>
        <div className="actions">
          <button onClick={act}>
            {task.event ? '查看详情' : task.card ? '开始练习' : task.lesson ? '回到课堂' : '导入课件'}
            <ArrowRight size={16} />
          </button>
          {task.key === 'classes' && task.lesson && (
            <button className="brief-ask" onClick={() => explain(task.lesson!)}>
              讲解本页
            </button>
          )}
        </div>
      </div>
      <div className="brief-note-art" aria-hidden="true">
        <div className="brief-paper">
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="brief-pencil" />
        <div className="brief-orb">
          <Orbit size={53} />
        </div>
      </div>
    </section>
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
function CourseReply({ l, id }: { l: Lesson; id: string }) {
  const turn = l.history.find((t) => t.id === id);
  if (!turn) return null;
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
        <button className="brief-more" onClick={() => ask(l, turn.page, '', { parentId: turn.id })}>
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
export default function Brief() {
  const w = useData();
  const focus = useUI((s) => s.route.node === 'ask');
  const [now, setNow] = useState(Date.now);
  const [modulesToday, setModules] = useState(preferences);
  const [query, type] = useState('');
  const [replies, setReplies] = useState<Reply[]>([]);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');
  const control = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const reply = replies.at(-1);
  const request = reply?.request;
  const d = useMemo(() => dataset(w, now, request), [w, now, request]);
  const thread = useMemo(() => threadFor(d), [d]);
  useEffect(() => {
    if (focus) input.current?.focus();
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      control.current?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [focus]);
  function stop() {
    control.current?.abort();
    control.current = null;
    setStage('');
  }
  function reset() {
    stop();
    setReplies([]);
    type('');
    setError('');
  }
  async function send(q: string, lesson?: Lesson) {
    const text = q.trim();
    if (!text) return;
    stop();
    setError('');
    type(text);
    setStage('正在整理…');
    input.current?.blur();
    input.current?.closest('.viewport')?.scrollTo(0, 0);
    const ctl = new AbortController();
    control.current = ctl;
    const current = () => !ctl.signal.aborted && control.current === ctl;
    try {
      const result = await answer(
        w,
        text,
        Date.now(),
        reply,
        ctl.signal,
        (msg) => {
          if (current()) setStage(msg);
        },
        lesson,
      );
      if (!current()) return;
      setReplies((old) => [...old.slice(-9), result]);
      type('');
      if (result.request.create && result.request.panels.some((m) => m === 'agenda' || m === 'homework')) {
        noticeEditor(
          text.replace(
            /^(?:请)?(?:帮我)?(?:添加|新增|新建|创建|帮我记|记一条|安排)(?:一条|一个)?(?:日程)?[：: ]*/,
            '',
          ),
        );
      }
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : '没有完成，请重试。');
    } finally {
      if (current()) {
        setStage('');
        control.current = null;
      }
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void send(query);
  }
  const panels = reply ? reply.request.panels : modulesToday;
  const shown = reply?.answer ? d.lessons.find((l) => l.id === reply.answer?.lesson) : undefined;
  const widgets = {
    agenda: <Agenda d={d} now={now} />,
    classes: <Classes d={d} />,
    review: <Review d={d} />,
    homework: <Homework d={d} now={now} />,
    mastery: <Mastery d={d} />,
    quiz: <Quiz d={d} />,
  };
  const cells = panels.map((m) => <div key={m}>{widgets[m]}</div>);
  if (!reply && thread && panels.includes('classes'))
    cells.splice(
      Math.min(panels.indexOf('classes') + 1, panels.length),
      0,
      <Thread
        key="topic"
        l={thread.lesson}
        q={thread.question}
        label={thread.label}
        askTopic={(q) => void send(q, thread.lesson)}
      />,
    );
  if (reply?.answer && shown)
    cells.push(
      <CourseReply key={reply.answer.turn} l={shown} id={reply.answer.turn} />,
      <Quiz key="quiz" d={d} />,
      <Classes key="classes" d={d} />,
    );
  const dated = request?.period && panels.some((m) => m === 'agenda' || m === 'homework');
  const date = dated && d.from !== d.to ? request.period : dateLabel(dated ? d.from : d.day, true);
  const entries = reply
    ? cells
    : [
        <Lead
          key="lead"
          d={d}
          now={now}
          explain={(l) => void send('讲解这一页：' + l.slides[l.page].title, l)}
        />,
        ...cells,
      ];
  return (
    <div className="page brief">
      <PageHeader
        title={
          <span className="today-title">
            {reply ? '知隙 AI' : 'AI 日报'}
            <span>{date}</span>
          </span>
        }
      >
        <Btn tone="quiet" small icon={History} onClick={() => go('digest')}>
          学习日报
        </Btn>
        <IconBtn
          icon={Settings2}
          label="定制日报"
          onClick={() => sheet('定制日报', <Customize value={modulesToday} save={setModules} />, 's')}
        />
      </PageHeader>
      <section className="brief-search">
        <form onSubmit={submit}>
          <Orbit size={29} />
          <input
            ref={input}
            aria-label="问知隙 AI"
            value={query}
            onChange={(e) => type(e.target.value)}
            placeholder={reply ? '继续问知隙…' : '问知隙：明天有什么课？'}
            maxLength={1800}
            disabled={!!stage}
          />
          {stage ? (
            <button type="button" onClick={stop} aria-label="停止回答">
              <Square size={15} fill="currentColor" />
            </button>
          ) : (
            <button disabled={!query.trim()} aria-label="发送给知隙" type="submit">
              <ArrowUp size={21} />
            </button>
          )}
        </form>
        {stage && (
          <p role="status">
            <LoaderCircle className="spin" size={15} />
            {stage}
          </p>
        )}
        {error && (
          <p role="alert" className="bad">
            {error}
          </p>
        )}
        <div className="brief-shortcuts">
          {modules.map((m) => (
            <button key={m} aria-pressed={!!reply && panels.includes(m)} onClick={() => void send(menu[m])}>
              {titles[m]}
            </button>
          ))}
        </div>
      </section>
      {reply && (
        <div className="brief-filter">
          <button className="brief-more" onClick={reset}>
            <X size={15} />
            回日报
          </button>
          <b className="clamp">{reply.query}</b>
          {replies.length > 1 && (
            <button
              className="brief-more"
              onClick={() => {
                stop();
                setReplies(replies.slice(0, -1));
                type('');
                setError('');
              }}
            >
              上一问
            </button>
          )}
        </div>
      )}
      {reply?.warning && (
        <p className="brief-feedback" role="status">
          {reply.warning}
        </p>
      )}
      <div
        className={'brief-grid' + (entries.length === 1 ? ' brief-single' : '')}
        key={reply ? replies.length + reply.query : 'daily'}
      >
        {[0, 1].map(
          (col) =>
            entries.length > col && (
              <div className="brief-col" key={col}>
                {entries.map(
                  (item, i) =>
                    i % 2 === col && (
                      <div style={{ order: i }} key={item.key}>
                        {item}
                      </div>
                    ),
                )}
              </div>
            ),
        )}
      </div>
      <footer>
        <CalendarDays size={15} /> 随学习记录更新
        <button className="brief-more" onClick={() => go('digest')}>
          <NotebookText size={15} />
          归档与反思
          <ChevronRight size={14} />
        </button>
      </footer>
    </div>
  );
}
