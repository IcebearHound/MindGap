import { useMemo, useState, type KeyboardEvent } from 'react';
import { CornerDownLeft, RotateCcw, Space, TextSelect } from 'lucide-react';
import { Btn, Form, useLayer } from '../ui/common.tsx';
import { characters, point, range, type Ends, type Phrase } from './phrase.ts';
import { useLetters } from './useLetters.ts';
import './pick.css';

export function PickPhrase({
  text,
  onChoose,
}: {
  text: string;
  onChoose: (value: Phrase, layer: string) => void;
}) {
  const id = useLayer();
  const chars = useMemo(() => characters(text), [text]);
  const [ends, setEnds] = useState<Ends>();
  const [focus, move] = useState(0);
  const { box, view, syncView, focusAt, columns } = useLetters(chars.length);
  const entry = focus >= view.from && focus < view.to ? focus : view.first;
  const chosen = useMemo(() => range(chars, ends), [chars, ends]);
  const step = !ends ? 0 : ends.end === undefined ? 1 : 2;
  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const cols = columns();
    const jumps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -cols,
      ArrowDown: cols,
      Home: -focus,
      End: chars.length - 1 - focus,
    };
    if (!Object.hasOwn(jumps, e.key)) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(chars.length - 1, focus + jumps[e.key]));
    if (e.shiftKey) setEnds({ start: ends?.start ?? focus, end: next });
    focusAt(next);
  }
  return (
    <Form
      className="vc-picker"
      icon={TextSelect}
      label="遮住所选"
      disabled={!chosen?.result}
      onSubmit={() => {
        if (chosen?.result) onChoose(chosen.result, id);
        // Keep the selection when a draft replacement is cancelled.
        return false;
      }}
      extra={
        <Btn tone="quiet" icon={RotateCcw} disabled={!ends} onClick={() => setEnds(undefined)}>
          重选
        </Btn>
      }
    >
      <div className="vc-direction" aria-live="polite">
        <b>{['先点开头', '再点结尾', '核对选词'][step]}</b>
        <span className="sub">
          {['从结尾开始也可以。', '只选一个字可以直接遮住。', '再点一个字可重新选择。'][step]}
        </span>
      </div>
      <div
        className="vc-letters"
        ref={box}
        onScroll={syncView}
        role="group"
        aria-label="点选原句中的文字"
        aria-describedby="vc-keys"
        onKeyDown={navigate}
      >
        <div className="vc-matrix" style={{ paddingTop: view.top, paddingBottom: view.bottom }}>
          {chars.slice(view.from, view.to).map((char, offset) => {
            const i = offset + view.from;
            const selected = !!chosen && i >= chosen.from && i <= chosen.to;
            const edge = selected && (i === chosen.from || i === chosen.to);
            const gap = /^\s+$/.test(char);
            const name = gap ? (char.includes('\n') ? '换行' : '空格') : char;
            const repeat = chosen?.other.has(i);
            return (
              <button
                type="button"
                key={i}
                aria-label={name + '，第 ' + (i + 1) + ' 位' + (repeat ? '，也会遮住' : '')}
                aria-pressed={selected}
                tabIndex={entry === i ? 0 : -1}
                data-edge={edge || undefined}
                data-repeat={repeat || undefined}
                className={gap ? 'vc-space' : ''}
                onFocus={() => move(i)}
                onClick={() => {
                  move(i);
                  setEnds((prev) => point(prev, i));
                }}
              >
                {gap ? (
                  char.includes('\n') ? (
                    <CornerDownLeft aria-hidden size={18} />
                  ) : (
                    <Space aria-hidden size={19} />
                  )
                ) : (
                  char
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="vc-outcome" role="status">
        {chosen?.result ? (
          <>
            <b>{chosen.word}</b>
            <span>
              {chosen.result.count > 1 ? '将同时遮住' : '将遮住'} {chosen.result.count} 处
            </span>
          </>
        ) : null}
        {chosen?.problem || (!chosen ? '点首尾两个字，选中这个范围。' : '')}
      </div>
      <small id="vc-keys" className="sub">
        共 {chars.length} 位。方向键移动，空格键选字。按住 Shift 再按方向键可扩展选区。
      </small>
    </Form>
  );
}
