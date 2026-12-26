import { Fragment, useMemo, useRef, useState } from 'react';
import { Calculator, ChevronDown, PencilLine, Undo2 } from 'lucide-react';
import { inspectArithmetic, type ArithmeticReview } from './check.ts';
import { calculate, inputLimit } from './evaluate.ts';
import css from './check.module.css';

export function ArithmeticCheck({ answer }: { answer: string }) {
  const items = useMemo(() => inspectArithmetic(answer), [answer]);
  if (!items.length) return null;
  const warnings = items.filter((r) => r.status === 'different' || r.status === 'undefined').length;
  const precision = items.filter((r) => r.status === 'precision').length;
  return (
    <details className={css.panel} key={answer}>
      <summary>
        <Calculator size={17} aria-hidden="true" />
        <b>复核算式</b>
        <span className={warnings ? css.warning : undefined}>
          {warnings
            ? warnings + ' 处需核对'
            : precision
              ? precision + ' 处需检查精度'
              : items.length + ' 处数值相符'}
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className={css.scope}>本机只核对下列数值。题设、公式和单位请对照原文。</div>
      {items.map((item, i) => (
        <Review key={i} item={item} />
      ))}
    </details>
  );
}

function Review({ item }: { item: ArithmeticReview }) {
  const { sides, status, index, unit, note } = item;
  const issue = status === 'different' || status === 'undefined';
  const left = sides[Math.max(0, index - 1)],
    right = sides[index];
  const compare = status === 'different' || status === 'precision';
  const trial =
    status === 'undefined' ? right : left.steps.length ? left : sides.find((s) => s.steps.length)!;
  const steps = (compare ? [left, right] : status === 'match' ? sides : [right]).flatMap((s) => s.steps);
  const equation = sides.map((s) => s.expression).join(' = ');
  return (
    <div className={css.review} role="group" aria-label={equation}>
      <div className={css.formula}>
        {sides.map((side, i) => (
          <Fragment key={i}>
            {!!i && <span className={compare && index === i ? css.warning : undefined}> = </span>}
            {side.expression}
          </Fragment>
        ))}
        {unit && ' ' + unit}
      </div>
      {(steps.length > 1 || (steps.length === 1 && steps[0] !== equation)) && (
        <ol className={css.steps} aria-label="复算过程">
          {steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      )}
      <div className={css.outcome}>
        <b className={issue ? css.warning : undefined}>
          {status === 'match' ? (
            '数值相符'
          ) : status === 'undefined' ? (
            '除数为 0，等式无定义'
          ) : (
            <>
              {sides.length > 2 && '第 ' + index + ' 个等号：'}
              {left.value} ≠ {right.value}
            </>
          )}
        </b>
        <Trial original={trial.expression} />
      </div>
      {note && <div className={css.note}>{note}</div>}
    </div>
  );
}

function Trial({ original }: { original: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const initial = original.length <= inputLimit ? original : original.replaceAll(' ', '');
  const result = draft !== null && calculate(draft);
  return (
    <>
      <button
        type="button"
        aria-expanded={draft !== null}
        onClick={() => setDraft(draft === null ? initial : null)}
      >
        <PencilLine size={15} aria-hidden="true" />
        {draft === null ? '改数试算' : '收起试算'}
      </button>
      {draft !== null && (
        <div className={css.trial}>
          <label>
            试算副本，不改原讲解
            <input
              autoFocus
              ref={input}
              spellCheck={false}
              autoComplete="off"
              maxLength={inputLimit}
              value={draft}
              onChange={(e) => setDraft(e.currentTarget.value)}
            />
          </label>
          <div className={css.outcome}>
            <output aria-live="polite">
              {!result
                ? '请输入一个四则算式，不含等号和单位。'
                : result.value === null
                  ? '除数不能为 0'
                  : '试算结果：' + result.value}
            </output>
            <button
              type="button"
              onClick={() => {
                setDraft(initial);
                input.current?.focus();
              }}
            >
              <Undo2 size={15} aria-hidden="true" />
              还原
            </button>
          </div>
        </div>
      )}
    </>
  );
}
