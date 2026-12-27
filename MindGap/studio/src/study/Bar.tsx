import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  CirclePause,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { clock } from '../core/time.ts';
import { data, useSpace } from '../core/vault.ts';
import { close, sheet, toast } from '../core/navigation.ts';
import { Badge, Btn, IconBtn, useLayer } from '../ui/common.tsx';
import { ask, showTurn } from '../ui/Chat.tsx';
import { clearReading, stopReading, switchGuide, useContinuation, type Continuation } from './continue.ts';
import './bar.css';

function elapsed(start: number) {
  return clock((performance.now() - start) / 1000);
}
function Duration({ start }: { start: number }) {
  const [value, set] = useState(() => elapsed(start));
  useEffect(() => {
    const timer = window.setInterval(() => set(elapsed(start)), 1000);
    return () => window.clearInterval(timer);
  }, [start]);
  return <span className="held-clock">{value}</span>;
}
function openAnswer(job: Continuation) {
  const l = data().lessons.find((l) => l.id === job.ask.lesson);
  if (job.state === 'running') return;
  const { page, question, time, note, parentId, material } = job.ask;
  clearReading(job);
  if (!l?.slides[page]) return toast('原课堂已移除。', 'info');
  if (job.state === 'ready') showTurn(l, job.turn);
  else
    ask(l, page, question, {
      time: Math.min(time, l.duration),
      note: note && l.notes.some((n) => n.id === note) ? note : undefined,
      parentId,
      material,
      previousFailure: job.state === 'failed' ? job.message : undefined,
    });
}

function Progress({ id }: { id: AbortController }) {
  const layer = useLayer();
  const job = useContinuation((s) => s.job);
  const lesson = useSpace((s) => s.data.lessons.find((l) => l.id === job?.ask.lesson));
  const gone = id !== job?.id || !lesson;
  useEffect(() => {
    if (gone) close(layer);
  }, [gone, layer]);
  if (gone || !job || !lesson) return null;
  return (
    <div className="stack held-progress">
      <div className="source-title">
        <Badge tone={lesson.tone}>P{job.ask.page + 1}</Badge>
        <span className="cut">
          {lesson.title} · {clock(job.ask.time)}
        </span>
      </div>
      <p className="prompt-box">{job.ask.question}</p>
      {job.state === 'running' ? (
        <>
          <div className="between">
            <b>{job.engine}</b>
            <Duration start={job.start} />
          </div>
          <div className="ai-wait" role="status">
            <Sparkles size={18} />
            <b>{job.stage}</b>
          </div>
          <p className="sub">
            可以继续使用知隙。讲解写好后会放回原课堂。关闭应用、刷新或修改原材料会中止这次讲解。
          </p>
          <div className="actions">
            {!job.guide.signal.aborted && (
              <Btn icon={BookOpen} tone="soft" onClick={() => switchGuide(job)}>
                改用课堂导学
              </Btn>
            )}
            <Btn icon={Square} onClick={() => stopReading(job)}>
              停止
            </Btn>
          </div>
        </>
      ) : (
        <>
          <p role="status">{job.state === 'ready' ? '讲解已放回原课堂。' : job.message}</p>
          <div className="end">
            <Btn
              onClick={() => {
                close(layer);
                clearReading(job);
              }}
            >
              收起
            </Btn>
            <Btn
              tone="accent"
              icon={ArrowUpRight}
              onClick={() => {
                close(layer);
                openAnswer(job);
              }}
            >
              {job.state === 'ready' ? '查看讲解' : '重新提问'}
            </Btn>
          </div>
        </>
      )}
    </div>
  );
}

export function ContinuationBar() {
  const job = useContinuation((s) => s.job);
  const title = useSpace((s) => s.data.lessons.find((l) => l.id === job?.ask.lesson)?.title);
  if (!job || title === undefined) return null;
  const active = job.state === 'running',
    ready = job.state === 'ready';
  const Icon = active ? Sparkles : ready ? CheckCircle2 : CirclePause;
  const label = active
    ? '查看讲解进度'
    : ready
      ? '查看讲解'
      : job.state === 'stopped'
        ? '讲解已停止'
        : '讲解未完成';
  const action = () => (ready ? openAnswer(job) : sheet('本次讲解', <Progress id={job.id} />));
  return (
    <div className={'held-bar ' + job.state} data-unsaved={active || undefined}>
      <button type="button" aria-haspopup="dialog" className="held-open" onClick={action} aria-label={label}>
        <Icon size={17} aria-hidden="true" />
        <b aria-live="polite">
          {active ? (job.guide.signal.aborted ? '导学中' : '讲解中') : ready ? '讲解已写好' : label}
        </b>
        <span className="cut held-course">{title}</span>
        <span>P{job.ask.page + 1}</span>
        {active ? <Duration start={job.start} /> : ready ? <strong>查看</strong> : null}
        <ChevronRight aria-hidden="true" size={16} />
      </button>
      {active ? (
        <IconBtn icon={Square} label="停止这次讲解" onClick={() => stopReading(job)} size={15} />
      ) : (
        <IconBtn icon={X} label="收起讲解消息" onClick={() => clearReading(job)} size={16} />
      )}
    </div>
  );
}
