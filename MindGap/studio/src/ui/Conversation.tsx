import { useRef, useState } from 'react';
import {
  AudioLines,
  ChevronLeft,
  Columns2,
  CornerDownRight,
  Download,
  GitFork,
  Lightbulb,
  MessageCircle,
  NotebookPen,
  Plus,
  RefreshCw,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Waypoints,
} from 'lucide-react';
import { uid, type Lesson } from '../core/model.ts';
import { change, getLesson, useData } from '../core/vault.ts';
import { clock, today } from '../core/time.ts';
import { parents } from '../intelligence/coach.ts';
import { isReteach, reteachPlan, wasHint } from '../intelligence/reteach.ts';
import { arrange, fork } from '../core/graph.ts';
import { compareQuestions } from '../map/Contrast.tsx';
import { parseExample } from '../intelligence/checked.ts';
import { checksCount, generatedMode } from '../intelligence/generation.ts';
import { openExperiment } from './Experiment.tsx';
import { FlaskConical } from 'lucide-react';
import { tutor } from '../core/engines.ts';
import { pageAt } from '../core/timeline.ts';
import { toast, dismiss, work } from '../core/navigation.ts';
import { openLesson, openMap } from '../core/open.ts';
import { exportText } from '../core/native.ts';
import { Rich } from './Rich.tsx';
import { studyMode, plainAnswer, plainTurn } from '../study/marks.ts';
import { untracedNumbers, withoutMarks } from '../study/facts.ts';
import { ArithmeticCheck } from '../arithmetic/ArithmeticCheck.tsx';
import { AnnotatedAnswer, Citations, StudyAnswer } from './Citations.tsx';
import { claimLinks } from './claimLinks.ts';
import { GapActions } from './GapActions.tsx';
import { checkedSource, revisions } from '../core/corrections.ts';
import { ResponseAction } from './AnswerDraft.tsx';
import { ConditionalCheck } from '../conditional/Check.tsx';
import { RingCheck } from '../ring/Check.tsx';
import { Btn, IconBtn, Badge, Empty, Row, confirmAction } from './common.tsx';
import { makeCard } from '../screens/Practice.tsx';
import { CountCheck, ask, showTurn } from './Chat.tsx';

export default function Thread({
  lesson,
  id,
  restart,
}: {
  lesson: string;
  id: string;
  restart?: () => void;
}) {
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
