import { useEffect, useMemo, useRef, useState } from 'react';
import { Captions, Check, TextSelect, Undo2 } from 'lucide-react';
import type { Cue, Lesson } from '../core/model.ts';
import { Btn, confirmAction } from '../ui/common.tsx';
import { suggestions } from './cue.ts';
import { blankIn } from '../core/voice.ts';
import './words.css';

type Blanked = NonNullable<ReturnType<typeof blankIn>>;
export function Words({
  l,
  cue,
  question,
  answer,
  fill,
}: {
  l: Lesson;
  cue: Cue;
  question: string;
  answer: string;
  fill: (q: string, a: string) => void;
}) {
  const [custom, change] = useState('');
  const source = useRef<HTMLParagraphElement>(null);
  const [picked, pick] = useState('');
  const [made, show] = useState<Blanked & { before: [string, string] }>();
  const tokens = useMemo(() => suggestions(cue.text, l.terms), [cue.text, l.terms]);
  const current = made && made.question === question && made.answer === answer ? made : undefined;
  const typed = blankIn(cue.text, custom);
  const selected = blankIn(cue.text, picked);
  useEffect(() => {
    if (current) return;
    const read = () => {
      const selection = document.getSelection();
      const line = source.current;
      // A selection spanning the caption, a different field, or another
      // dialog must never turn into the answer for this sentence.
      const local =
        selection &&
        !selection.isCollapsed &&
        line?.contains(selection.anchorNode) &&
        line.contains(selection.focusNode);
      pick(local ? selection.toString().trim() : '');
    };
    document.addEventListener('selectionchange', read);
    return () => document.removeEventListener('selectionchange', read);
  }, [current]);
  function apply(next?: Blanked) {
    if (!next) return;
    const update = () => {
      pick('');
      fill(next.question, next.answer);
      show({ ...next, before: current?.before ?? [question, answer] });
    };
    if (!current && (question.trim() || answer.trim())) {
      confirmAction(
        '用填空替换当前题目和要点？',
        <div className="stack">
          <p>{next.question}</p>
          <p>核对要点为「{next.answer}」。</p>
        </div>,
        update,
        '改用填空',
        false,
      );
    } else update();
  }
  return (
    <div className="vc-words">
      <div className="vc-said">
        <div className="between wrap vc-caption">
          <span className="row">
            <Captions size={17} />
            {current ? '填空预览' : '建卡时的转写'}
          </span>
          {current ? (
            <button
              type="button"
              className="link"
              onClick={() => {
                fill(...current.before);
                show(undefined);
              }}
            >
              <Undo2 size={15} />
              撤销挖空
            </button>
          ) : selected ? (
            <button
              type="button"
              className="link"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => apply(selected)}
            >
              <TextSelect size={15} />
              遮住所选
            </button>
          ) : (
            <small className="sub">{picked ? '请选取较短的词句' : '可划词挖空'}</small>
          )}
        </div>
        <p ref={source}>
          {current
            ? cue.text
                .trim()
                .split(current.answer)
                .map((part, i) => (
                  <span key={i}>
                    {i > 0 && (
                      <mark>
                        <span className="vc-sr">此处填空</span>
                        {'　'}
                      </mark>
                    )}
                    {part}
                  </span>
                ))
            : cue.text}
        </p>
      </div>
      <div>
        <b>选词挖空</b>
        <span className="sub"> · 也可以直接在下方写题</span>
      </div>
      {!!tokens.length && (
        <div className="vc-tokens" role="group" aria-label="遮住原句中的词">
          {tokens.map((word) => (
            <button
              key={word}
              type="button"
              aria-pressed={current?.answer === word}
              onClick={() => apply(blankIn(cue.text, word))}
            >
              {current?.answer === word && <Check size={15} />}
              {word}
            </button>
          ))}
        </div>
      )}
      <details open={!tokens.length || undefined}>
        <summary>
          <TextSelect size={15} />
          自选原句中的词
        </summary>
        <div className="vc-custom">
          <input
            aria-label="要遮住的词"
            autoComplete="off"
            placeholder="输入原句里的连续文字"
            value={custom}
            maxLength={60}
            onChange={(e) => change(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                apply(typed);
              }
            }}
          />
          <Btn small tone="soft" disabled={!typed} onClick={() => apply(typed)}>
            挖空
          </Btn>
        </div>
        {custom.trim() && !typed && (
          <small role="status" className="sub">
            请照原文输入一部分，并保留能帮助回忆的上下文。
          </small>
        )}
      </details>
      <small className="sub" role="status">
        {current
          ? '已遮住 ' + current.count + ' 处「' + current.answer + '」，可再编辑题目。'
          : '这句转写会随卡片保存，校对原稿不会改写已存卡片。'}
      </small>
    </div>
  );
}
