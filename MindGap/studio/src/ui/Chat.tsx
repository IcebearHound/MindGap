import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  AudioLines,
  BookOpen,
  ChevronLeft,
  Columns2,
  CornerDownRight,
  CornerUpLeft,
  Download,
  GitFork,
  Lightbulb,
  MessageCircle,
  Minimize2,
  NotebookPen,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Waypoints,
  X,
} from 'lucide-react';
import { uid, styles, depths, levels, type Lesson, type Prefs, type Source } from '../core/model.ts';
import { change, update, data, getLesson, useData } from '../core/vault.ts';
import { clock, today } from '../core/time.ts';
import { parents, engineName, teach, turnVoice } from '../intelligence/coach.ts';
import { asksForHint, type OneTurn } from '../intelligence/voice.ts';
import { isReteach, reteachPlan, wasHint, type Reteach } from '../intelligence/reteach.ts';
import { arrange, fork } from '../core/graph.ts';
import { compareQuestions } from '../map/Contrast.tsx';
import { countExample, examplePrompt, parseExample } from '../intelligence/checked.ts';
import { checksCount, countRule, generatedMode } from '../intelligence/generation.ts';
import { openExperiment } from './Experiment.tsx';
import { FlaskConical } from 'lucide-react';
import { tutor } from '../core/engines.ts';
import { timeline, pageAt, pageOf } from '../core/timeline.ts';
import { showNote } from './Notes.tsx';
import { pause, currentPlace } from '../core/media.ts';
import { sheet, toast, dismiss, work, close, requestClose, type Route } from '../core/navigation.ts';
import { openLesson, openMap } from '../core/open.ts';
import { exportText } from '../core/native.ts';
import { Rich, SourceRow } from './Rich.tsx';
import { PartnerAsk } from '../partner/Ask.tsx';
import { ServiceButton } from '../study/ServicePanel.tsx';
import { studyMode, plainAnswer, plainTurn } from '../study/marks.ts';
import { untracedNumbers, withoutMarks } from '../study/facts.ts';
import type { Scope } from '../study/packet.ts';
import { Pace } from '../study/Pace.tsx';
import {
  continueReading,
  generating,
  settleQuestion,
  stageUpdate,
  type TransferJob,
} from '../study/continue.ts';
import { ArithmeticCheck } from '../arithmetic/ArithmeticCheck.tsx';
import { AnnotatedAnswer, Citations, StudyAnswer } from './Citations.tsx';
import { resolveCitation, reviewedReference } from './citation.ts';
import { claimLinks } from './claimLinks.ts';
import { GapActions } from './GapActions.tsx';
import { checkedSource, revisions } from '../core/corrections.ts';
import { ResponseAction } from './AnswerDraft.tsx';
import { ConditionalCheck } from '../conditional/Check.tsx';
import { RingCheck } from '../ring/Check.tsx';
import {
  Btn,
  IconBtn,
  Field,
  Form,
  Badge,
  Callout,
  Empty,
  ErrorLine,
  Row,
  Section,
  Segments,
  Toggle,
  confirmAction,
  useLayer,
} from './common.tsx';
import { makeCard } from '../screens/Practice.tsx';
import '../styles/chat.css';
import '../styles/checked.css';

type AskOptions = {
  parentId?: string;
  hint?: boolean;
  reteach?: Reteach;
  note?: string;
  material?: string;
  time?: number;
  supplement?: boolean;
  checkNote?: boolean;
  previousFailure?: string;
};
const drafts = new WeakMap<Lesson['slides'][number], { text: string; hint: boolean; once?: OneTurn }>();
export function ask(l: Lesson, page: number, initial = '', opts: AskOptions = {}) {
  pause();
  const p = currentPlace(l);
  const t = opts.time ?? (p.page === page ? p.time : timeline(l)[page].start);
  sheet(
    opts.checkNote
      ? '核对笔记'
      : opts.reteach
        ? '同题重讲'
        : opts.supplement
          ? '对照课堂补记'
          : opts.parentId
            ? '继续追问'
            : '课堂讲解',
    <Composer id={l.id} page={page} start={initial} options={{ ...opts, time: t }} />,
    'm',
  );
}
export function showTurn(l: Lesson, id: string) {
  pause();
  openBranch(l.id, id);
}
function openBranch(lesson: string, id: string) {
  sheet('讲解分支', <Thread lesson={lesson} id={id} />, 'm');
}

export function QuestionReturn({
  origin,
  lesson,
  inactive,
}: {
  origin: NonNullable<Route['fromQuestion']>;
  lesson: Lesson;
  inactive: boolean;
}) {
  const [closed, setClosed] = useState(false);
  const owner = useData().lessons.find((l) => l.id === origin.lesson);
  const turn = origin.turn && owner?.history.find((h) => h.id === origin.turn);
  const note = origin.response && owner?.notes.find((n) => n.response && n.id === origin.response);
  const target =
    owner && note && note.response
      ? {
          page: pageOf(owner, note),
          question: note.response.question,
          refs: note.refs,
          open: () => showNote(owner, note.id),
        }
      : turn && {
          page: turn.page,
          question: turn.question,
          refs: turn.refs,
          open: () => openBranch(origin.lesson, turn.id),
        };
  // A manual check is a transient bookmark, never evidence added to the
  // answer. Keep the actual turn identity: a replacement workspace can
  // reuse both IDs. Ordinary citation jumps still require a saved source.
  const searched =
    origin.lookup &&
    origin.lookup === turn &&
    owner === lesson &&
    origin.source.lesson === lesson.id &&
    (origin.source.kind === '课件' || origin.source.kind === '转写');
  const valid =
    !inactive &&
    !closed &&
    lesson.page === origin.source.page &&
    target &&
    owner?.slides[target.page] &&
    (searched ||
      target.refs?.includes(origin.source) ||
      reviewedReference(lesson, target.refs, origin.source)) &&
    (searched
      ? resolveCitation(lesson, origin.source).state === 'found'
      : resolveCitation(lesson, origin.source).state !== 'unavailable');
  useEffect(() => {
    if (!valid) setClosed(true);
  }, [valid]);
  if (!valid) return null;
  const revised = owner && note && revisions(owner).responses.has(note.id);
  const label = revised ? '回到订正' : note ? '回到作答' : '回到提问';
  return (
    <div className="question-return">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={label}
        aria-describedby="return-question"
        onClick={target.open}
      >
        <CornerUpLeft size={17} />
        <b>{label}</b>
        <span className="cut" id="return-question">
          {owner.id !== lesson.id && owner.title + ' · '}P{target.page + 1} · {target.question}
        </span>
      </button>
      <IconBtn
        icon={X}
        label={revised ? '收起订正入口' : note ? '收起作答入口' : '收起提问入口'}
        size={16}
        onClick={() => setClosed(true)}
      />
    </div>
  );
}
export function askHint(l: Lesson, page: number) {
  ask(l, page, '只给提示，暂时不要给出答案。', { hint: true });
}
export function supplement(l: Lesson, page: number) {
  ask(l, page, '对照这页课件和转写，找出笔记遗漏的内容。', { supplement: true });
}

function CountCheck() {
  const [withNull, toggle] = useState(true);
  const rows = withNull ? ['A', 'A', null] : ['A', 'A'];
  const { total, nonempty, unique } = countExample({ kind: 'count', column: 'course_id', rows });
  return (
    <section className="count-check" aria-label="计数小例">
      <div className="row">
        <FlaskConical size={17} />
        <b>计数小例 · 独立复算</b>
      </div>
      <p>{countRule}</p>
      <div className="count-input">
        <span>课程号：{rows.map((v) => v ?? 'NULL').join('、')}</span>
        <button type="button" onClick={() => toggle(!withNull)}>
          {withNull ? '去掉 NULL 行' : '加回 NULL 行'}
        </button>
      </div>
      <dl aria-live="polite">
        <dt>COUNT(*)</dt>
        <dd>{total}</dd>
        <dt>COUNT(course_id)</dt>
        <dd>{nonempty.length}</dd>
        <dt>COUNT(DISTINCT course_id)</dt>
        <dd>{unique.length}</dd>
      </dl>
    </section>
  );
}

type Pending = { start: number; guide?: AbortController; engine: string; check: boolean };
type Stage = { message: string; useKeywords?: () => void };
function Waiting({
  task,
  stage,
  text,
  switchToGuide,
  keep,
  stop,
}: {
  task: Pending;
  stage: Stage;
  text: string;
  switchToGuide: (method: 'semantic' | 'keywords') => void;
  stop: () => void;
  keep?: () => void;
}) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setElapsed((performance.now() - task.start) / 1000), 1000);
    return () => window.clearInterval(timer);
  }, [task.start]);
  return (
    <div className="stack lesson-wait">
      <div className="between">
        <b>{task.engine}</b>
        <span className="wait-time">已用 {clock(elapsed)}</span>
      </div>
      <div className="ai-wait" role="status">
        <Sparkles size={18} />
        <b>{stage.message}</b>
      </div>
      {stage.useKeywords ? (
        <p className="sub">
          {task.guide
            ? '不等生成模型？用关键词可直接查原文，课堂导学会继续按语义查找。'
            : '关键词查找更快，可能漏掉近义说法。'}
        </p>
      ) : (
        task.guide && (
          <p className="sub">
            {keep
              ? '收起后可继续使用知隙，写好会放回原课堂。退出应用会停止。'
              : '生成可能需要几分钟。改用课堂材料更快，仅影响本次。'}
          </p>
        )
      )}
      <div className="actions">
        {keep && (
          <Btn icon={Minimize2} tone="accent" onClick={keep}>
            收起等待
          </Btn>
        )}
        {stage.useKeywords && (
          <Btn
            icon={Search}
            tone={task.guide ? 'outline' : 'soft'}
            className={task.guide ? 'keyword-alternative' : ''}
            onClick={() => switchToGuide('keywords')}
          >
            本次改用关键词
          </Btn>
        )}
        {task.guide && (
          <Btn icon={BookOpen} tone="soft" onClick={() => switchToGuide('semantic')}>
            改用课堂导学
          </Btn>
        )}
        <Btn icon={Square} onClick={stop}>
          停止
        </Btn>
      </div>
      {task.check && <CountCheck />}
      {text ? (
        <div className="model-draft">
          <span>生成草稿 · 未保存</span>
          <p className="pre">{text}</p>
        </div>
      ) : (
        !task.check && (
          <div className="skeleton" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
        )
      )}
    </div>
  );
}

export function Composer({
  id,
  page,
  start = '',
  inline = false,
  compact = false,
  options = {},
}: {
  id: string;
  page: number;
  start?: string;
  inline?: boolean;
  compact?: boolean;
  options?: AskOptions;
}) {
  const w = useData(),
    l = w.lessons.find((x) => x.id === id)!;
  const slide = l.slides[page];
  const noteToCheck = options.checkNote && l.notes.find((n) => n.id === options.note);
  const prefs = options.checkNote ? { ...w.prefs, model: '' } : w.prefs;
  const draft = inline ? drafts.get(slide) : undefined;
  const [q, setQ] = useState(draft?.text ?? start),
    [busy, setBusy] = useState<Pending>(),
    [stage, setStage] = useState<Stage>({ message: '' });
  const [text, preview] = useState(''),
    [error, setError] = useState(options.previousFailure ?? ''),
    [done, setDone] = useState<string>();
  const [studyScope, readScope] = useState<Scope>();
  const [quick, setQuick] = useState(false);
  const [hint, setHint] = useState(draft?.hint ?? !!options.hint);
  const [once, setOnce] = useState(draft?.once);
  const [retry, setRetry] = useState(options.reteach);
  const [suggestion, setSuggestion] = useState<{
    text: string;
    refs: Source[];
    time: number;
    mode: string;
  }>();
  const layer = useLayer();
  const fault = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!error || busy) return;
    const frame = requestAnimationFrame(() => fault.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [error, busy]);
  const handoff = useRef<TransferJob | null>(null);
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!inline) return;
    if (q.trim() || hint || once) drafts.set(slide, { text: q, hint, once });
    else drafts.delete(slide);
  }, [inline, slide, q, hint, once]);
  const question = options.supplement ? '帮我补充这页遗漏的要点。' : q.trim() || '请讲解这页：' + slide.title;
  const { profile, why, hint: guiding } = turnVoice(prefs, l, page, question, hint, once, options);
  const preset = !options.supplement && !q && examplePrompt(l.sample, slide.title, slide.text);
  const task = !options.supplement && !options.checkNote && parseExample(q);
  function fill(text: string) {
    setQ((current) => current || text);
    input.current?.focus();
  }
  const previous = options.parentId ? l.history.find((h) => h.id === options.parentId) : null;
  const plan = previous && retry ? reteachPlan(l, previous, w.prefs, retry) : undefined;
  const onlyHint = !options.supplement && (plan?.hint ?? guiding);
  const engine = task
    ? onlyHint
      ? '条件提示'
      : '条件复算'
    : onlyHint
      ? '本机提示'
      : engineName(plan?.profile ?? profile);
  const allowReading =
    !options.supplement &&
    !options.checkNote &&
    !retry &&
    !task &&
    !onlyHint &&
    engine !== '语义导学' &&
    !!profile.model &&
    profile.model !== '@qwen';
  function keep() {
    const pending = handoff.current;
    if (!pending || controller.current !== pending.controller || !continueReading(pending, stage.message))
      return;
    handoff.current = null;
    controller.current = null;
    setBusy(undefined);
    readScope(undefined);
    setQuick(false);
    setQ('');
    setHint(false);
    setOnce(undefined);
    preview('');
    if (inline) drafts.delete(slide);
    else close(layer);
  }
  function answered(id: string) {
    readScope(undefined);
    setQuick(false);
    setDone(id);
    setQ('');
    setHint(false);
    setOnce(undefined);
  }
  const runTask = () => generate(false);
  async function generate(guideOnly: boolean) {
    if (busy || controller.current || !live.current) return;
    const p = currentPlace(l);
    const time = options.time ?? (p.page === page ? p.time : timeline(l)[page].start);
    if (!guideOnly && !task && !onlyHint && engine !== '语义导学' && generating()) {
      confirmAction(
        '上一题还在生成',
        '这一题可以先用课堂导学，不调用模型，也不会中断上一题。',
        () => {
          void generate(true);
        },
        '这一题用课堂导学',
        false,
      );
      return;
    }
    pause();
    const guide = !task && !onlyHint && engine !== '语义导学' ? new AbortController() : undefined;
    if (guideOnly) guide?.abort();
    const startTime = performance.now();
    setBusy({
      start: startTime,
      engine: guideOnly ? '课堂导学' : engine,
      guide: guideOnly ? undefined : guide,
      check: !!guide && !guideOnly && !options.supplement && checksCount(l, page, question),
    });
    setStage({ message: '' });
    setError('');
    preview('');
    const ctl = new AbortController();
    controller.current = ctl;
    const active = () => live.current && !ctl.signal.aborted && controller.current === ctl;
    try {
      const result = teach({
        l,
        page,
        time,
        question,
        prefs: guideOnly ? { ...prefs, model: '' } : prefs,
        once,
        parentId: options.parentId,
        note: options.note,
        checkNote: options.checkNote,
        read: allowReading ? studyScope : undefined,
        quick: allowReading && !!studyScope && quick,
        hint,
        reteach: retry,
        material: options.material,
        purpose: options.supplement ? 'supplement' : 'qa',
        signal: ctl.signal,
        guide: guide?.signal,
        onText: (text) => {
          if (active()) preview(text);
        },
        onStage: (message, useKeywords) => {
          if (active()) setStage({ message, useKeywords });
          else if (!ctl.signal.aborted) stageUpdate(ctl, message);
        },
      });
      if (guide && !guideOnly && !options.supplement && !retry && !options.checkNote) {
        handoff.current = {
          origin: l,
          ask: {
            lesson: id,
            question,
            time,
            page,
            note: options.note,
            material: options.material,
            parentId: options.parentId,
          },
          controller: ctl,
          guide,
          engine,
          start: startTime,
          result,
        };
      }
      const { turn, warning } = await result;
      if (!active()) return;
      if (options.supplement) {
        setSuggestion({ text: turn.answer, refs: turn.refs, time, mode: turn.mode });
        return;
      }
      settleQuestion(id, turn);
      answered(turn.id);
      if (warning) toast(warning, 'info');
    } catch (e) {
      if (!active()) return;
      setError(e instanceof Error ? e.message : '讲解生成失败，请重试。');
    } finally {
      if (live.current && controller.current === ctl) {
        handoff.current = null;
        setBusy(undefined);
        controller.current = null;
      }
    }
  }
  if (done) return <Thread lesson={id} id={done} restart={inline ? () => setDone(undefined) : undefined} />;
  if (suggestion)
    return (
      <Form
        protect
        label="采纳为新笔记"
        icon={NotebookPen}
        onSubmit={(fd) => {
          const value = String(fd.get('suggestion')).trim();
          if (!value) throw Error('补记内容不能为空。');
          change(id, (x) =>
            x.notes.push({
              id: uid(),
              type: 'ai',
              created: today(),
              time: suggestion.time,
              updated: Date.now(),
              text: value,
              refs: suggestion.refs,
              star: false,
              pinnedPage: l.audio && pageAt(l, suggestion.time) === page ? undefined : page,
            }),
          );
          toast('补记单独保存，原笔记未改变。');
        }}
      >
        <Badge icon={Sparkles} className="suggestion-mode">
          {suggestion.mode}
        </Badge>
        <Field label="核对后再采纳">
          <textarea rows={6} name="suggestion" required defaultValue={suggestion.text} />
        </Field>
        <div>
          <Section title="核对依据" />
          {suggestion.refs.map((s, i) => (
            <SourceRow key={i} source={s} />
          ))}
        </div>
      </Form>
    );
  if (busy)
    return (
      <Waiting
        task={busy}
        stage={stage}
        text={text}
        switchToGuide={(method) => {
          if (method === 'keywords') {
            stage.useKeywords?.();
            setStage({ message: '正在按关键词查找原文…' });
          } else busy.guide?.abort();
          preview('');
          setBusy({
            start: busy.start,
            engine: method === 'keywords' ? '原文导学' : '课堂导学',
            check: false,
          });
        }}
        keep={
          busy.guide && !stage.useKeywords && !options.supplement && !retry && !options.checkNote
            ? keep
            : undefined
        }
        stop={() => {
          handoff.current = null;
          controller.current?.abort();
          controller.current = null;
          setBusy(undefined);
          preview('');
          setError('已取消这次请求。');
        }}
      />
    );
  const recovery = !!error && (
    <div ref={fault} className="answer-recovery">
      <ErrorLine message={error} />
      {!onlyHint && !task && engine !== '语义导学' && (
        <Btn tone="soft" icon={BookOpen} onClick={() => generate(true)}>
          改用课堂导学
        </Btn>
      )}
    </div>
  );
  if (retry) {
    if (!previous || !plan) return <Empty title="原问题已移除" />;
    const { profile: next, available } = plan;
    function choose(choice: Reteach) {
      setError('');
      setRetry(choice);
    }
    return (
      <div className="stack reteach-options">
        <div>
          <p className="prompt-box">{previous.question}</p>
          <div className="reteach-origin">
            P{previous.page + 1} · {clock(previous.time)}　原讲解：{previous.mode}
          </div>
        </div>
        {onlyHint ? (
          <Callout icon={Lightbulb}>只给提示，不揭晓答案。使用本机提示，不调用生成模型。</Callout>
        ) : (
          <div className="field">
            <span>这次怎么讲</span>
            <Segments
              label="这次怎么讲"
              value={next.style}
              options={available}
              onChange={(style) => choose({ style, depth: next.depth })}
            />
          </div>
        )}
        <div className="field">
          <span>详细程度</span>
          <Segments
            label="详细程度"
            value={next.depth}
            options={depths}
            onChange={(depth) => choose({ style: next.style, depth })}
          />
        </div>
        <div className="ai-meta" aria-live="polite">
          {task ? <FlaskConical size={16} /> : <Sparkles size={16} />}
          {engine} · {next.level} · 仅此一次，不改学习画像
        </div>
        {recovery}
        <div className="end">
          <Btn onClick={requestClose}>取消</Btn>
          <Btn icon={GitFork} tone="accent" onClick={runTask}>
            {onlyHint ? '生成提示' : '生成新讲解'}
          </Btn>
        </div>
      </div>
    );
  }
  return (
    <div className="stack composer" data-unsaved={!!q && q !== start}>
      {previous && (
        <div className="branch-head">
          <CornerDownRight size={16} />
          {previous.question}
        </div>
      )}
      {!inline && (
        <div className="source-title">
          <Badge tone={l.tone}>P{page + 1}</Badge>
          <span className="cut">{slide.title}</span>
        </div>
      )}
      {noteToCheck && (
        <div className="audit-excerpt">
          <small>待核对 · 原笔记</small>
          {noteToCheck.text}
        </div>
      )}
      {options.supplement ? (
        <Callout icon={NotebookPen}>
          只对照本页原文、课堂转写和笔记。可先核对引用并修改，再决定是否保存。
        </Callout>
      ) : (
        <>
          <div className="chat-input">
            <textarea
              ref={input}
              aria-label="你的问题"
              data-focus={!inline && !noteToCheck ? true : undefined}
              rows={inline ? 3 : 4}
              placeholder={compact ? '对这页有什么疑问？' : '这一步为什么成立？也可以留空，直接讲解本页…'}
              value={q}
              onFocus={pause}
              onChange={(e) => {
                setError('');
                setQ(e.target.value);
              }}
              maxLength={1800}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && (e.ctrlKey || e.metaKey) && e.key === 'Enter')
                  void runTask();
              }}
            />
            <div className="between chat-buttons">
              <button
                type="button"
                className={'hint-btn ' + (hint ? 'on' : '')}
                aria-pressed={hint}
                onClick={() => setHint(!hint)}
              >
                <Lightbulb size={15} />
                {hint ? '只给提示' : '提示模式'}
              </button>
              {!onlyHint && !task && !options.checkNote && !options.material && (
                <ServiceButton
                  prepare={() => {
                    const lesson = getLesson(id);
                    const p = currentPlace(lesson);
                    const time = options.time ?? (p.page === page ? p.time : timeline(lesson)[page].start);
                    return {
                      lesson,
                      page,
                      time,
                      question,
                      profile,
                      parentId: options.parentId,
                      onAnswer: answered,
                    };
                  }}
                />
              )}
              <button type="button" className="send" onClick={runTask} title="发送问题" aria-label="发送问题">
                {compact && !q.trim() && <span>{onlyHint ? '给我提示' : '讲解本页'}</span>}
                <ArrowUp size={21} />
              </button>
            </div>
          </div>
          {recovery}
          {!onlyHint && !options.checkNote && !options.parentId && !options.material && !retry && (
            <PartnerAsk lesson={l} page={page} question={q.trim()} profile={profile} />
          )}
          {allowReading && (
            <div className="read-options">
              <Toggle
                checked={!!studyScope}
                title="这次跨页研读"
                sub={
                  studyScope
                    ? '本机 Ollama 会读课件、校订或导入的转写、选中内容、上一问和学习目标。长课只读选段。'
                    : '对照课件和转写，让模型在回答里标出可点击的出处。'
                }
                onChange={(on) => {
                  setError('');
                  readScope(on ? 'lesson' : undefined);
                  setQuick(false);
                }}
              />
              {studyScope &&
                l.notes.some((n) => n.type === 'note' && !n.sample && !revisions(l).current.has(n.id)) && (
                  <Toggle
                    checked={studyScope === 'notes'}
                    title="带上我的文字笔记"
                    sub="仅本次。已另写订正的旧记不会加入。"
                    onChange={(on) => {
                      setError('');
                      readScope(on ? 'notes' : 'lesson');
                    }}
                  />
                )}
              {studyScope && <Pace quick={quick} change={setQuick} />}
            </div>
          )}
          {!q && (
            <div className="actions prompts">
              {preset && (
                <button type="button" className="check-preset" onClick={() => fill(preset.question)}>
                  <FlaskConical size={15} />
                  {preset.label}
                </button>
              )}
              {['举一个反例', '换个例子讲', '帮我推导这页'].map((s, i) => (
                <button
                  type="button"
                  key={s}
                  onClick={() =>
                    fill(
                      [
                        '这页结论的适用条件是什么？举一个反例。',
                        '用生活中的例子讲解这页。',
                        '请按步骤推导这页，说明每一步的条件。',
                      ][i],
                    )
                  }
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <button
        type="button"
        className="profile-link"
        onClick={() =>
          personalize(
            options.supplement
              ? undefined
              : {
                  profile,
                  why,
                  once,
                  lockHint: asksForHint(q, hint),
                  apply: setOnce,
                },
          )
        }
      >
        <span className="row-icon">
          <SlidersHorizontal size={17} />
        </span>
        <div className="item-text">
          <b>
            {prefs.adaptive && !once && '自动 · '}
            {profile.level} · {profile.style} · {profile.depth}
          </b>
          <small>{why}</small>
        </div>
        <ArrowRight size={16} />
      </button>
      <div className="ai-meta" aria-live="polite">
        {task ? (
          <>
            <FlaskConical size={14} />
            {guiding ? '条件提示 · 只给思路，不展示结果' : '条件复算 · 可修改题目中的参数'}
          </>
        ) : onlyHint ? (
          <>
            <Lightbulb size={14} />
            本机提示 · 不调用生成模型，不展示答案
          </>
        ) : (
          <>
            <Sparkles size={14} />
            {engine}
            {engine === '语义导学' ? ' · 本机检索与学习提示' : ' · 本机运行，请核对原文'}
          </>
        )}
      </div>
      {options.supplement && recovery}
      {!inline && (
        <Btn onClick={runTask} tone="accent" icon={Sparkles}>
          {options.supplement
            ? '生成补记建议'
            : guiding
              ? '给我一个提示'
              : options.checkNote
                ? '对照课堂原文'
                : '生成讲解'}
        </Btn>
      )}
      {inline && (
        <div className="recent-questions">
          <Section title="本页提问" count={l.history.filter((x) => x.page === page).length} />
          {l.history
            .filter((x) => x.page === page)
            .slice(-5)
            .reverse()
            .map((h) => (
              <Row
                key={h.id}
                title={h.question}
                sub={h.mode}
                icon={MessageCircle}
                onClick={() => showTurn(l, h.id)}
              />
            ))}
        </div>
      )}
    </div>
  );
}

function Thread({ lesson, id, restart }: { lesson: string; id: string; restart?: () => void }) {
  const [limit, more] = useState(20);
  const entry = useRef<HTMLDivElement>(null);
  const w = useData(),
    l = w.lessons.find((x) => x.id === lesson),
    h = l?.history.find((x) => x.id === id);
  if (!l || !h)
    return <Empty title="这条分支已移除">{restart && <Btn onClick={restart}>返回提问</Btn>}</Empty>;
  const children = l.history.filter((c) => c.parentId === id);
  const example = h.mode.startsWith('条件复算') ? parseExample(h.question) : undefined;
  const audit = checkedSource(h);
  const gap = h.mode.startsWith('资料不足') || h.mode.startsWith('出处对照');
  const retry = !gap && h.help === '没看懂' ? reteachPlan(l, h, w.prefs) : undefined;
  const original = isReteach(h) && l.history.find((t) => t.id === h.parentId);
  const generated = generatedMode(h.mode);
  const study = studyMode(h.mode);
  const opaque = study && generated ? untracedNumbers(h.answer, h.question, h.refs) : [];
  const links = claimLinks(h);
  const startRetry = (onlyHint: boolean) => {
    if (!retry) return;
    ask(l, h.page, h.question, {
      parentId: h.id,
      time: h.time,
      note: h.note,
      reteach: { style: onlyHint ? '启发' : retry.profile.style, depth: retry.profile.depth },
    });
  };
  function thumb(value: '有帮助' | '没看懂') {
    change(lesson, (x) => {
      const hit = x.history.find((v) => v.id === id)!;
      hit.help = hit.help === value ? undefined : value;
      if (hit.help) hit.feedbackAt = Date.now();
      else delete hit.feedbackAt;
    });
    if (value === '没看懂' && !retry)
      requestAnimationFrame(() => entry.current?.scrollIntoView({ block: 'nearest' }));
  }
  return (
    <div className={'stack thread' + (example ? ' checked-thread' : '')}>
      <div className="between thread-tools">
        {restart ? (
          <Btn small tone="quiet" icon={ChevronLeft} onClick={restart}>
            新提问
          </Btn>
        ) : (
          <Badge tone={l.tone}>
            P{h.page + 1} · {clock(h.time)}
          </Badge>
        )}
        <ResponseAction lesson={l} turn={h} />
        <Btn tone="quiet" small icon={Waypoints} onClick={() => openMap(lesson, id)}>
          对话地图
        </Btn>
      </div>
      <h3 className="prompt-box">{h.question}</h3>
      {generated && !wasHint(h) && checksCount(l, h.page, h.question) && <CountCheck />}
      <div className="answer-head">
        {study && !generated ? <MessageCircle size={18} /> : <Sparkles size={18} />}
        {gap && !h.mode.includes('仅本次') && !isReteach(h)
          ? h.mode
              .split(' · ')
              .filter((part, i) => !i || part === '关键词检索')
              .join(' · ')
          : h.mode}
      </div>
      {generated && (
        <div className="model-caution">
          {study
            ? h.refs.length
              ? '点出处标记，对照原文核实结论。'
              : '这次回答没有可核对的出处。请回到课堂原文确认。'
            : '生成内容未经核验，请对照课堂原文。'}
        </div>
      )}
      {study ? (
        <StudyAnswer lesson={l} turn={h} />
      ) : links ? (
        <AnnotatedAnswer lesson={l} page={h.page} turn={h.id} claims={links.claims} />
      ) : (
        <Rich lesson={l} page={h.page} text={h.answer} />
      )}
      {generated && !wasHint(h) && <ArithmeticCheck answer={study ? withoutMarks(h.answer) : h.answer} />}
      {opaque.length > 0 && (
        <div className="study-numbers">
          <b>再核对一下：{opaque.join('、')}</b>
          <span>题目和所引课件、转写里没直接找到这些数。它们可能是推算值，请检查计算过程和单位。</span>
        </div>
      )}
      {original && !gap && !wasHint(h) && (
        <Btn
          icon={Columns2}
          onClick={() => {
            const pair = fork(arrange(l.history), original.id, h.id);
            if (pair) compareQuestions(l, pair);
          }}
        >
          对照原讲解
        </Btn>
      )}
      {example && (
        <Btn icon={FlaskConical} tone="soft" onClick={() => openExperiment(l, h, example)}>
          换条件验证
        </Btn>
      )}
      <ConditionalCheck lesson={l} turn={h} />
      <RingCheck lesson={l} turn={h} />
      <Citations refs={h.refs} lesson={lesson} turn={h.id} folded={study || links?.complete} />
      {gap ? (
        <GapActions lesson={l} turn={h} />
      ) : (
        <>
          <div className="actions">
            <Btn
              tone="accent"
              icon={GitFork}
              small
              onClick={() => ask(l, h.page, '', { parentId: id, time: h.time, note: h.note })}
            >
              追问
            </Btn>
            {!audit && (
              <>
                <Btn
                  icon={NotebookPen}
                  small
                  onClick={() => {
                    change(lesson, (x) =>
                      x.notes.push({
                        id: uid(),
                        created: today(),
                        updated: Date.now(),
                        time: h.time,
                        pinnedPage: l.audio && pageAt(l, h.time) === h.page ? undefined : h.page,
                        type: 'quote',
                        text: h.question + '\n' + plainAnswer(h),
                        star: false,
                        refs: h.refs,
                      }),
                    );
                    toast('已记在 P' + (h.page + 1) + ' 的课堂笔记中。');
                  }}
                >
                  摘录
                </Btn>
                <Btn
                  icon={Plus}
                  small
                  onClick={() =>
                    makeCard(l, h.page, {
                      question: h.question,
                      answer: plainAnswer(h),
                      basis: { kind: 'turn', refs: h.refs },
                      time: h.time,
                      note: l.notes.find((n) => n.id === h.note),
                    })
                  }
                >
                  复习卡
                </Btn>
              </>
            )}
          </div>
          <div className="between feedback">
            <span className="sub small-text">这次讲解</span>
            <div className="actions">
              <Btn
                icon={ThumbsUp}
                aria-pressed={h.help === '有帮助'}
                tone={h.help === '有帮助' ? 'soft' : 'quiet'}
                onClick={() => thumb('有帮助')}
                small
              >
                有帮助
              </Btn>
              <Btn
                icon={ThumbsDown}
                aria-pressed={h.help === '没看懂'}
                tone={h.help === '没看懂' ? 'soft' : 'quiet'}
                onClick={() => thumb('没看懂')}
                small
              >
                没看懂
              </Btn>
            </div>
          </div>
        </>
      )}
      {retry && (
        <div className="reteach-entry" ref={entry}>
          <div className="between">
            <b>同题重讲</b>
            <span>保留原讲解</span>
          </div>
          <div className="actions">
            {!retry.hint && (
              <Btn icon={RefreshCw} tone="soft" onClick={() => startRetry(false)}>
                换个讲法
              </Btn>
            )}
            <Btn icon={Lightbulb} tone={retry.hint ? 'soft' : 'outline'} onClick={() => startRetry(true)}>
              只给提示
            </Btn>
          </div>
        </div>
      )}
      <div>
        <Row
          icon={AudioLines}
          title={l.slides[h.page]?.title}
          sub={'回到课堂 · P' + (h.page + 1) + ' · ' + clock(h.time)}
          onClick={() => openLesson(l, { page: h.page, time: h.time })}
        />
        {h.parentId && (
          <Row
            icon={CornerDownRight}
            title={l.history.find((x) => x.id === h.parentId)?.question}
            sub={original ? '原讲解 · ' + original.mode : '上一个问题'}
            onClick={() => showTurn(l, h.parentId!)}
          />
        )}
        {children
          .slice(-limit)
          .reverse()
          .map((c) => (
            <Row
              key={c.id}
              icon={GitFork}
              title={c.question}
              sub={gap && c.question === h.question ? '再问原题 · ' + c.mode : isReteach(c) ? c.mode : '追问'}
              onClick={() => showTurn(l, c.id)}
            />
          ))}
        {children.length > limit && (
          <Btn small onClick={() => more(limit + 30)}>
            较早的追问 · 余 {children.length - limit} 条
          </Btn>
        )}
      </div>
      <div className="between">
        <Btn
          small
          tone="quiet"
          icon={Download}
          onClick={() =>
            work(() =>
              exportText(
                l.title + '.jsonl',
                tutor.atlas(parents(l, id).map(plainTurn), l.course),
                'application/x-ndjson',
              ),
            )
          }
        >
          导出路径
        </Btn>
        <IconBtn
          icon={Trash2}
          label="删除这个分支"
          className="warn"
          onClick={() => {
            const branch = (l: Lesson) => {
              const ids = new Set([id]);
              for (const t of l.history) if (t.parentId && ids.has(t.parentId)) ids.add(t.id);
              return ids;
            };
            const previous = getLesson(lesson);
            const remove = branch(previous);
            const correcting = [...revisions(previous).responses.values()].some((t) => remove.has(t.id));
            confirmAction(
              '移除这个问题和后续追问？',
              correcting
                ? '订正和原笔记的文字会保留，但将失去关联。原笔记会重新参与讲解，旧卡也将不再提示订正。'
                : '摘录到笔记或复习卡里的文字会保留。',
              () => {
                if (getLesson(lesson) !== previous) return toast('课堂已变化，请重新确认删除。', 'info');
                change(l.id, (x) => {
                  x.history = x.history.filter((t) => !remove.has(t.id));
                });
                dismiss();
                restart?.();
              },
            );
          }}
        />
      </div>
    </div>
  );
}
export function ProfileFields({
  value,
  onChange,
  preview = true,
  single = false,
  lockHint = false,
}: {
  value: Prefs;
  onChange: (p: Prefs) => void;
  preview?: boolean;
  single?: boolean;
  lockHint?: boolean;
}) {
  const p = value;
  const auto = !single && p.adaptive;
  return (
    <div className="stack profile-fields">
      {!single && (
        <Segments
          label="偏好来源"
          options={['自动学习', '固定讲法']}
          value={auto ? '自动学习' : '固定讲法'}
          onChange={(mode) => onChange({ ...p, adaptive: mode === '自动学习' })}
        />
      )}
      {auto ? (
        <>
          <p className="sub">根据每个知识点的练习、疑问和讲解反馈，自动调整讲法和详略。</p>
          <Toggle
            title="默认只给提示"
            checked={p.style === '启发'}
            onChange={(on) => onChange({ ...p, style: on ? '启发' : '类比' })}
          />
        </>
      ) : (
        <>
          <div className="field">
            <span>当前基础</span>
            <Segments
              label="当前基础"
              value={p.level}
              options={levels}
              onChange={(level) => onChange({ ...p, level })}
            />
          </div>
          <div className="field">
            <span>讲解风格</span>
            {lockHint ? (
              <Callout icon={Lightbulb}>你要求只给提示。这次用启发式提问，不展示答案。</Callout>
            ) : (
              <Segments
                label="讲解风格"
                value={p.style}
                options={styles}
                onChange={(style) => onChange({ ...p, style })}
              />
            )}
          </div>
          <div className="field">
            <span>详细程度</span>
            <Segments
              label="详细程度"
              value={p.depth}
              options={depths}
              onChange={(depth) => onChange({ ...p, depth })}
            />
          </div>
          {preview && (
            <div className="preview box">
              <small>风格预览 · 为什么重修仍是一门课？</small>
              <p className="pre">{tutor.explain({ profile: p, question: '重修为什么要去重？' })}</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
type Context = {
  profile: Prefs;
  why: string;
  lockHint: boolean;
  once?: OneTurn;
  apply: (choice?: OneTurn) => void;
};
function QuickProfile({ context }: { context?: Context }) {
  const [draft, set] = useState(data().prefs);
  const [specific, choose] = useState(() =>
    context?.lockHint
      ? { ...context.profile, style: context.once?.style ?? draft.style }
      : (context?.profile ?? draft),
  );
  const [scope, switchScope] = useState(context ? '只改本次' : '默认画像');
  const single = scope === '只改本次';
  return (
    <Form
      label={single ? '应用到本次' : '保存默认画像'}
      extra={
        single &&
        context?.once && (
          <Btn
            tone="quiet"
            onClick={() => {
              context.apply();
              requestClose();
            }}
          >
            {draft.adaptive ? '恢复自动' : '恢复固定讲法'}
          </Btn>
        )
      }
      onSubmit={() => {
        if (single && context) {
          const { level, style, depth } = specific;
          context.apply({ level, style, depth });
          return;
        }
        update((w) => {
          const { level, style, depth, adaptive } = draft;
          Object.assign(w.prefs, { level, style, depth, adaptive });
        });
        context?.apply();
      }}
    >
      {context && (
        <>
          <Segments
            label="应用范围"
            value={scope}
            options={['只改本次', '默认画像']}
            onChange={switchScope}
          />
          <p className="sub">
            {single
              ? context.once
                ? '收到回答后，下一题恢复默认讲法。'
                : '当前建议：' + context.why + '。你可以为这一题单独选讲法。'
              : '保存后用于这道题和以后的提问。题目里的明确要求仍然优先。'}
          </p>
        </>
      )}
      <ProfileFields
        value={single ? specific : draft}
        onChange={single ? choose : set}
        single={single}
        lockHint={single && context?.lockHint}
        preview={!single}
      />
    </Form>
  );
}
export function personalize(context?: Context) {
  sheet('学习画像', <QuickProfile context={context} />);
}
