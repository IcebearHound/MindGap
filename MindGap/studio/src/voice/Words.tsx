import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Captions, Check, MousePointerClick, TextSelect, Undo2 } from 'lucide-react';
import type { Cue, Lesson } from '../core/model.ts';
import { close, sheet } from '../core/navigation.ts';
import { Btn, confirmAction } from '../ui/common.tsx';
import { aroundCue, suggestions } from './cue.ts';
import { PickPhrase } from './PickPhrase.tsx';
import { blankIn, checkBlank } from '../core/voice.ts';
import './words.css';

type Blanked = NonNullable<ReturnType<typeof blankIn>>;
export function Words({
  l,
  page,
  cue,
  question,
  answer,
  fill,
}: {
  l: Lesson;
  page: number;
  cue: Cue;
  question: string;
  answer: string;
  fill: (q: string, a: string) => void;
}) {
  const [custom, change] = useState('');
  const source = useRef<HTMLParagraphElement>(null);
  const [picked, pick] = useState('');
  const [made, show] = useState<Blanked & { before: [string, string] }>();
  const tokens = useMemo(
    () => suggestions(cue.text, l.terms, l.slides[page], aroundCue(l.cues, cue)),
    [cue, l.cues, l.terms, l.slides, page],
  );
  const current = made && made.question === question && made.answer === answer ? made : undefined;
  const checked = checkBlank(cue.text, custom);
  const typed = typeof checked === 'string' ? undefined : checked;
  const selected = blankIn(cue.text, picked);
  const priorScroll = useRef(0);
  useLayoutEffect(() => {
    const el = source.current;
    if (!el) return;
    const mark = el.querySelector('mark');
    if (!mark) el.scrollTop = priorScroll.current;
    else if (el.scrollHeight > el.clientHeight) {
      const at = mark.getBoundingClientRect();
      el.scrollTop += at.top - el.getBoundingClientRect().top - (el.clientHeight - at.height) / 2;
    }
  }, [current]);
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
  function apply(next?: Blanked, picker?: string) {
    if (!next) return;
    const update = () => {
      if (!current) priorScroll.current = source.current?.scrollTop ?? 0;
      if (picker) close(picker);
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
          ) : picked ? (
            <small className="sub">请选取较短的词句</small>
          ) : (
            <button
              type="button"
              className="link vc-choose"
              onClick={() => sheet('点字挖空', <PickPhrase text={cue.text} onChoose={apply} />)}
            >
              <MousePointerClick size={16} />
              点字挖空
            </button>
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
        <b>{tokens.length ? '选词挖空' : '也可以划选原文'}</b>
        <span className="sub">{tokens.length ? ' · 也可划词或在下方写题' : '，或在下方写题'}</span>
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
      <details>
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
        {custom.trim() && typeof checked === 'string' && (
          <small role="status" className="sub">
            {checked}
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
