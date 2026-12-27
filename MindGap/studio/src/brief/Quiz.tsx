import { useState } from 'react';
import { PencilLine, RefreshCw, ArrowUpRight, Check, X } from 'lucide-react';
import type { Lesson, Card } from '../core/model.ts';
import { assess, challenge, fromSource, isObjective } from '../core/practice.ts';
import { recordAttempt } from '../core/grade.ts';
import { getLesson } from '../core/vault.ts';
import { openLesson } from '../core/open.ts';
import { toast, work } from '../core/navigation.ts';
import { suggestQuestions } from '../questions/index.ts';
import { proposals } from '../screens/Practice.tsx';
import { importCourse } from '../ui/Resources.tsx';
import { Btn } from '../ui/common.tsx';
import { Rich } from '../ui/Rich.tsx';
import { Panel } from './Panels.tsx';
import type { Daily } from './plan.ts';

function choose(l: Lesson, index: number) {
  const cards = l.cards
    .filter((c) => !c.archived && isObjective(c))
    .sort((a, b) => a.due.localeCompare(b.due));
  if (cards.length > 1) return { card: cards[index % cards.length], fresh: false, count: cards.length };
  const candidates = suggestQuestions(l, undefined, 8).filter(
    (x) => x.options && !l.cards.some((c) => c.question === x.question && !c.archived),
  );
  const count = cards.length + candidates.length;
  if (!count) return;
  const i = index % count;
  if (i < cards.length) return { card: cards[i], fresh: false, count };
  const { question, answer, page, time, ...derived } = candidates[i - cards.length];
  const card: Card = { ...fromSource(page, time, question, answer), question, derived };
  return { card, fresh: true, count };
}
function Test({ l, index, next }: { l: Lesson; index: number; next: () => void }) {
  const [entry] = useState(() => choose(l, index));
  const [selected, pick] = useState(-1);
  const [graded, setGraded] = useState<ReturnType<typeof assess>>();
  const [initial] = useState(() => l);
  const [task] = useState(() => entry && challenge(l, entry.card));
  if (!entry || !task?.options || task.key == null)
    return (
      <div className="brief-empty vertical">
        这节课还没有可直接判分的题。
        <Btn small tone="soft" onClick={() => proposals(l)}>
          从课件出题
        </Btn>
      </div>
    );
  const { card, fresh, count } = entry;
  if (
    !graded &&
    (l.cards !== initial.cards ||
      l.attempts !== initial.attempts ||
      l.slides !== initial.slides ||
      l.cues !== initial.cues)
  ) {
    return (
      <div className="brief-empty vertical">
        课堂或练习已更新。
        <Btn small tone="soft" onClick={next}>
          刷新题目
        </Btn>
      </div>
    );
  }
  const result = graded?.attempt;
  function submit() {
    if (graded || selected < 0 || !task?.options) return;
    const live = getLesson(l.id);
    if (
      live.slides !== initial.slides ||
      live.cues !== initial.cues ||
      live.cards !== initial.cards ||
      live.attempts !== initial.attempts
    ) {
      toast('练习或课件有更新，请换一道再试。', 'info');
      return;
    }
    const record = assess(card, task, task.options[selected], selected === task.key, false);
    recordAttempt(l.id, card.id, record, fresh ? { ...card } : undefined);
    setGraded(record);
  }
  return (
    <>
      <div className="brief-row">
        <button
          className="brief-origin"
          style={{ flex: 1, minWidth: 0 }}
          onClick={() => openLesson(l, { page: card.page, time: card.time })}
        >
          <span className="cut">
            {card.sample ? '示例卡 · ' : ''}
            {l.course || l.title} · P{card.page + 1}
          </span>
          <ArrowUpRight size={14} />
        </button>
        {count > 1 && !result && (
          <button className="brief-more" onClick={next}>
            <RefreshCw size={14} />
            换一题
          </button>
        )}
      </div>
      <Rich lesson={l} page={card.page} text={task.question} clickable={false} className="brief-question" />
      <div className="brief-options" role="group" aria-label="选择答案">
        {task.options.map((choice, i) => (
          <button
            key={i}
            aria-pressed={selected === i}
            disabled={!!result}
            className={result && task.key === i ? 'correct' : result && selected === i ? 'wrong' : ''}
            onClick={() => pick(i)}
          >
            <b>{String.fromCharCode(65 + i)}</b>
            <span>{choice}</span>
            {result && task.key === i ? (
              <Check size={16} />
            ) : result && selected === i ? (
              <X size={16} />
            ) : null}
          </button>
        ))}
      </div>
      {result && (
        <div className="brief-rationale" role="status">
          <b>{result.correct ? (result.hint ? '答对了 · 用过辅助' : '独立答对') : '再看一下这一步'}</b>
          <Rich lesson={l} page={card.page} text={task.explanation} clickable={false} />
        </div>
      )}
      <div className="brief-row">
        <button className="brief-more" onClick={() => proposals(l)}>
          从课件出题
        </button>
        {result ? (
          <Btn small tone="soft" onClick={next}>
            {count > 1 ? '再练一题' : '再练一次'}
          </Btn>
        ) : (
          <Btn small tone="accent" disabled={selected < 0} onClick={() => work(submit)}>
            {fresh ? '提交并加入复习' : '提交答案'}
          </Btn>
        )}
      </div>
    </>
  );
}
export function Quiz({ d }: { d: Daily }) {
  const [seed, advance] = useState(0);
  const [course, setCourse] = useState(() => d.topic?.id);
  const l = d.lessons.find((x) => x.id === course) ?? d.topic;
  return (
    <Panel name="quiz" title="随堂一题" icon={<PencilLine />}>
      {l ? (
        <>
          {d.lessons.length > 1 && (
            <select
              className="brief-picker"
              aria-label="出题课堂"
              value={l.id}
              onChange={(e) => {
                setCourse(e.target.value);
                advance(0);
              }}
            >
              {d.lessons.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                  {x.sample ? ' · 示例' : ''}
                </option>
              ))}
            </select>
          )}
          <Test key={l.id + ':' + seed} l={l} index={seed} next={() => advance(seed + 1)} />
        </>
      ) : (
        <Btn tone="soft" small onClick={() => importCourse()}>
          导入课件
        </Btn>
      )}
    </Panel>
  );
}
