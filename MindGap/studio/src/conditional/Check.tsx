import { useState } from 'react';
import { ArrowLeftRight, Check, FlaskConical, RotateCcw } from 'lucide-react';
import type { Lesson, Turn } from '../core/model.ts';
import { sheet } from '../core/navigation.ts';
import { Btn } from '../ui/common.tsx';
import { readExample, type Example } from './frequencies.ts';
import {
  direction,
  negated,
  pageRequest,
  percentage,
  reversed,
  selection,
  type Direction,
} from './direction.ts';
import './check.css';

export function ConditionalCheck({ lesson, turn }: { lesson: Lesson; turn: Turn }) {
  if (!turn.mode.startsWith('条件推演 · ') || turn.mode.includes('启发')) return null;
  const page = turn.refs.at(-1)?.page;
  if (page === undefined) return null;
  const x = readExample(lesson.slides, page);
  if (
    !x ||
    ![x.records, x.formulas, x.population, x.method].every(
      (line) =>
        !line ||
        turn.refs.some(
          (r) =>
            r.lesson === lesson.id && r.kind === '课件' && r.page === line.page && r.quote === line.quote,
        ),
    )
  )
    return null;
  const parent = lesson.history.find((t) => t.id === turn.parentId);
  const pageQuestion = pageRequest(turn.question, lesson.slides[turn.page]?.title);
  const d = direction(x, pageQuestion ? '分母为什么变？' : turn.question, parent?.question);
  if (!d || d === 'uncertain') return null;
  return (
    <Btn icon={FlaskConical} tone="soft" onClick={() => sheet('换条件验证', <Lab x={x} original={d} />, 'm')}>
      换条件验证
    </Btn>
  );
}

function Lab({ x, original }: { x: Example; original: Direction }) {
  const [d, set] = useState(() => reversed(original));
  const [picked, select] = useState<number[]>([]);
  const [checked, show] = useState(false);
  const { first, second, event, unit } = x;
  const result = selection(x, d);
  const swapped = selection(x, reversed(d));
  const counts = [first.hits, first.total - first.hits, second.hits, second.total - second.hits];
  const numerator = d.absent ? 1 : 0;
  const accepted = d.givenGroup ? [0, 1] : [numerator, numerator + 2];
  const correct = picked.length === 2 && accepted.every((i) => picked.includes(i));
  const selected = picked.reduce((s, i) => s + counts[i], 0);
  const active = checked ? accepted : picked;
  const values = active.map((i) => counts[i]);
  const axis = d.givenGroup ? '行' : '列';
  function reset(change = false) {
    if (change) set(reversed(d));
    select([]);
    show(false);
  }
  return (
    <div className="stack frequency-lab">
      <div className="between wrap">
        <span className="sub">
          P{x.records.page + 1} · 两组共 {first.total + second.total} {unit}
        </span>
        <Btn icon={ArrowLeftRight} tone="soft" small onClick={() => reset(true)}>
          交换条件和目标
        </Btn>
      </div>
      <div className="frequency-task">
        <span>
          已知<b>{result.given}</b>
        </span>
        <span aria-hidden="true">→</span>
        <span>
          求概率<b>{result.goal}</b>
        </span>
      </div>
      <p>
        {checked ? '高亮格合起来是分母，其中标绿的格子是分子。' : '分母怎么算？选出所有符合已知条件的格子。'}
      </p>
      <table aria-label="两组记录的计数">
        <thead>
          <tr>
            <th scope="col">单位：{unit}</th>
            <th scope="col">{event}</th>
            <th scope="col">{negated(event)}</th>
          </tr>
        </thead>
        <tbody>
          {[first, second].map((row, r) => (
            <tr key={row.name}>
              <th scope="row">{row.name}</th>
              {[event, negated(event)].map((column, c) => {
                const i = 2 * r + c;
                const on = active.includes(i);
                return (
                  <td key={column}>
                    <button
                      type="button"
                      aria-label={row.name + '，' + column + '，' + counts[i] + unit}
                      aria-pressed={on}
                      disabled={checked}
                      className={checked && i === numerator ? 'frequency-hit' : ''}
                      onClick={() => select(on ? picked.filter((v) => v !== i) : [...picked, i])}
                    >
                      {counts[i]}
                      {checked && i === numerator ? (
                        <small>分子</small>
                      ) : on ? (
                        <Check size={16} aria-hidden="true" />
                      ) : null}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div role="status" className="frequency-sum">
        {checked ? (
          <>
            <b>
              {correct ? '选对了' : '你选了 ' + selected + ' ' + unit + '，再看已知条件'} · 取「
              {d.givenGroup ? first.name : result.column}」这一{axis}
            </b>
            <p>
              分母是 {values.join(' + ')} = {result.total} {unit}。其中有 {result.both} {unit}也符合「
              {result.goal}」。
            </p>
            <strong>
              {result.both} / {result.total} {percentage(result.both, result.total)}
            </strong>
            <p>
              反过来，已知「{swapped.given}」就要按{d.givenGroup ? '列' : '行'}数。分子仍是同一格，分母是{' '}
              {swapped.total} {unit}。
            </p>
          </>
        ) : (
          <b>
            已选 {picked.length} 格{picked.length ? ' · 共 ' + selected + ' ' + unit : ''}
          </b>
        )}
      </div>
      {checked ? (
        <div className="actions">
          <Btn tone="accent" icon={ArrowLeftRight} onClick={() => reset(true)}>
            反过来试试
          </Btn>
          <Btn icon={RotateCcw} onClick={() => reset()}>
            重新选
          </Btn>
        </div>
      ) : (
        <Btn tone="accent" icon={Check} disabled={!picked.length} onClick={() => show(true)}>
          核对分母
        </Btn>
      )}
    </div>
  );
}
