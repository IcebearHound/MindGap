import { ArrowUpLeft, BookOpen, ChevronRight, Focus, GitFork } from 'lucide-react';
import type { TreePoint } from '../core/graph.ts';
import type { Lesson, Turn } from '../core/model.ts';
import { sheet } from '../core/navigation.ts';
import { openLesson } from '../core/open.ts';
import { excerpt } from '../core/time.ts';
import { plainAnswer } from '../study/marks.ts';
import { showTurn } from '../ui/Chat.tsx';
import { Citations, inspectCitation } from '../ui/Citations.tsx';
import { Btn } from '../ui/common.tsx';
import { Rich } from '../ui/Rich.tsx';
import { place } from './compare.ts';
import type { Trace } from './trails.ts';

export type TrailView = {
  trace: Trace;
  filtered: boolean;
  choosing: boolean;
  open: (turn: Turn) => void;
};

type RowProps = TrailView & {
  l: Lesson;
  point: TreePoint;
  active: boolean;
  pinned: boolean;
  tab: boolean;
  select: (turn: Turn) => void;
};

export function TrailRow({
  l,
  point,
  active,
  pinned,
  tab,
  select,
  trace,
  filtered,
  choosing,
  open,
}: RowProps) {
  const { node } = point;
  const { number, parent, onPath, branches } = trace(point, filtered);
  const down = !filtered && point.level < 2 && point.children > 0;
  return (
    <>
      <button
        type="button"
        className="trail-node"
        aria-pressed={active}
        tabIndex={tab ? 0 : -1}
        data-turn={node.id}
        onClick={() => select(node)}
      >
        {branches.map(({ turn, through, activeTurn, activeLine }, i) => (
          <span className="trail-rail" aria-hidden key={i}>
            {through && <i className={'rail-line' + (activeLine ? ' lit' : '')} />}
            {turn && <i className={'rail-turn' + (activeTurn ? ' lit' : '')} />}
          </span>
        ))}
        <span className="trail-rail">
          {down && <i className={'rail-line down' + (onPath && !active ? ' lit' : '')} />}
          <b className={'trail-dot' + (onPath ? ' lit' : '')}>{number}</b>
        </span>
        <span className="trail-question">
          <b className="clamp">{excerpt(node.question, 180)}</b>
          <small className="cut">
            {parent ? '接第 ' + parent + ' 问' : '起点'} · {place(l, node)}
            {node.sample && ' · 示例'}
          </small>
        </span>
        {pinned && <span className="map-pin">A</span>}
      </button>
      {!choosing && (
        <button
          type="button"
          className="trail-read"
          tabIndex={-1}
          aria-label={'查看第 ' + number + ' 问讲解'}
          aria-haspopup="dialog"
          onClick={() => open(node)}
        >
          讲解
          <ChevronRight size={14} />
        </button>
      )}
    </>
  );
}

type FocusProps = {
  l: Lesson;
  current: TreePoint;
  parent?: Turn;
  browse: (t: Turn) => void;
  follow: () => void;
  compare?: () => void;
};

export function TrailFocus({ l, current, parent, browse, follow, compare }: FocusProps) {
  const { node: t, children } = current;
  function check() {
    if (!t.refs.length) return openLesson(l, { page: t.page, time: t.time });
    if (t.refs.length === 1) return inspectCitation(t.refs[0], l.id, t.id);
    sheet('讲解依据', <Citations lesson={l.id} turn={t.id} refs={t.refs} />);
  }
  return (
    <div className="trail-focus">
      {(parent || children > 0) && (
        <div className="trail-family">
          {parent && (
            <button type="button" className="trail-up" onClick={() => browse(parent)}>
              <ArrowUpLeft size={16} />
              上一问
              <span className="cut">{excerpt(parent.question, 90)}</span>
            </button>
          )}
          {children > 0 && (
            <button type="button" className="trail-down" onClick={follow}>
              <GitFork size={15} />
              {children} 条追问
            </button>
          )}
        </div>
      )}
      <button
        type="button"
        className="trail-current"
        title="定位当前问题"
        aria-label={'定位当前问题：' + excerpt(t.question, 120)}
        onClick={() => browse(t)}
      >
        <Focus size={16} />
        <b className="cut">{excerpt(t.question, 120)}</b>
      </button>
      {t.answer && (
        <div className="trail-preview clamp">
          <Rich text={excerpt(plainAnswer(t), 160)} page={t.page} lesson={l} clickable={false} as="span" />
        </div>
      )}
      <div className="trail-actions">
        <Btn small tone="accent" icon={BookOpen} onClick={() => showTurn(l, t.id)}>
          看讲解
        </Btn>
        <Btn small onClick={check}>
          {t.refs.length ? '核对原文' : '回课堂'}
        </Btn>
        {compare && (
          <Btn small tone="soft" onClick={compare}>
            对照两问
          </Btn>
        )}
      </div>
    </div>
  );
}
