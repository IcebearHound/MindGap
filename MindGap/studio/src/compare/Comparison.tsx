import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  Captions,
  Check,
  Columns2,
  Copy,
  Highlighter,
  NotebookPen,
  Replace,
  Volume2,
  X,
} from 'lucide-react';
import type { Source } from '../core/model.ts';
import { data, useData } from '../core/vault.ts';
import { pause, usePlayer } from '../core/media.ts';
import { sheet, toast, work, type QuestionOrigin } from '../core/navigation.ts';
import { Btn, Callout, IconBtn, Row } from '../ui/common.tsx';
import { resolveCitation, sourceKey } from '../ui/citation.ts';
import { returnToCitation } from '../ui/citationFocus.ts';
import { CitationDetails } from '../ui/Citations.tsx';
import { Rich } from '../ui/Rich.tsx';
import { copyText, location, selectExcerpt, verify, type Excerpt, type Pair } from './excerpts.ts';
import { differences } from './differences.ts';

export function SearchHit({
  source: s,
  origin,
  query,
  held,
  choose,
}: {
  source: Source;
  origin?: QuestionOrigin;
  query?: string;
  held?: Excerpt;
  choose: (pick: Excerpt) => void;
}) {
  const l = useData().lessons.find((lesson) => lesson.id === s.lesson);
  if (!l) return null;
  const selected = held && sourceKey(held.source) === sourceKey(s);
  const icon = {
    课件: BookOpen,
    笔记: NotebookPen,
    照片: Camera,
    批注: Highlighter,
    转写: l.audio ? Volume2 : Captions,
    词条: BookOpen,
  }[s.kind];
  return (
    <div className="compare-hit">
      <Row
        className="source-row"
        icon={icon}
        title={
          <Rich
            as="span"
            className="clamp"
            lesson={l}
            page={s.page}
            text={s.quote}
            query={query}
            clickable={false}
          />
        }
        sub={[location(l, s), l.course !== l.title ? l.course : '', l.title].filter(Boolean).join(' · ')}
        onClick={() => {
          const result = resolveCitation(l, s);
          if (result.state === 'unavailable') return toast(result.message, 'info');
          returnToCitation(l, s, result, origin);
        }}
      />
      <Btn
        small
        tone={selected ? 'soft' : 'quiet'}
        disabled={selected}
        icon={selected ? Check : Columns2}
        onClick={() => work(() => choose(selectExcerpt(data().lessons, s)))}
      >
        {selected ? '已选' : '对照'}
      </Btn>
    </div>
  );
}

export function Held({ pick, clear }: { pick: Excerpt; clear: () => void }) {
  const status = verify(useData().lessons, pick);
  return (
    <div className="compare-held row" role="status">
      <Columns2 size={18} />
      <div className="grow">
        <b className="cut">
          {pick.title} · {pick.source.quote}
        </b>
        <small>{typeof status === 'string' ? status : '可换词搜索，再选一处「对照」。'}</small>
      </div>
      <IconBtn icon={X} label="清空对照" onClick={clear} />
    </div>
  );
}

function Original({ pick, origin }: { pick: Excerpt; origin?: QuestionOrigin }) {
  const status = verify(useData().lessons, pick);
  const recording = usePlayer((p) => p.recording !== 'off');
  if (typeof status === 'string') return <Callout tone="peach">{status}</Callout>;
  const s = pick.source;
  function visit() {
    const current = verify(data().lessons, pick);
    if (typeof current === 'string') return toast(current, 'info');
    returnToCitation(current.lesson, s, current.result, origin);
  }
  return (
    <div className="stack">
      <CitationDetails source={s} previewOnly />
      {recording ? (
        <Callout>请先保存录音，再回到原文。</Callout>
      ) : (
        <div className="between wrap">
          <small className="sub">进入课堂后将结束本次对照。</small>
          <Btn tone="accent" onClick={visit}>
            {s.kind === '课件' ? '回到课件' : s.kind === '转写' ? '回到转写' : '回到笔记'}
          </Btn>
        </div>
      )}
    </div>
  );
}

export function Comparison({
  pair,
  origin,
  replace,
  clear,
}: {
  pair: Pair;
  origin?: QuestionOrigin;
  replace: (index: number) => void;
  clear: () => void;
}) {
  const lessons = useData().lessons;
  const [first, second] = pair;
  const parts = useMemo(() => differences(first.source.quote, second.source.quote), [first, second]);
  const same = first.source.quote === second.source.quote;
  const key = parts.some((side) => side.some((p) => p.style === 'key'));
  const [manualCopy, setManualCopy] = useState(false);
  const stale = pair.map((pick) => verify(lessons, pick));
  const valid = stale.every((value) => typeof value !== 'string');
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest('.sheet-content')?.scrollTo(0, 0);
  }, []);

  async function copy() {
    const text = copyText(data().lessons, pair);
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制两处原文与出处。');
    } catch {
      setManualCopy(true);
    }
  }
  return (
    <section className="stack compare-pair">
      <div className="between">
        <h2 ref={heading} tabIndex={-1} className="row">
          <Columns2 size={19} />
          原文对照
        </h2>
        <Btn small tone="quiet" onClick={clear}>
          清空对照
        </Btn>
      </div>
      <p className="sub">
        {same ? '两段摘录的文字相同，出处不同。' : '标色处是文字差异。'}
        {key && '请留意下划线标出的数字、单位或限定词。'}
      </p>
      <div className="compare-columns">
        {pair.map((pick, i) => {
          const label = i ? 'B' : 'A';
          const status = stale[i];
          return (
            <article key={label} className={i ? 'tone-peach' : 'tone-iris'} aria-label={'摘录 ' + label}>
              <div className="between">
                <span className="row grow">
                  <b className="compare-label">{label}</b>
                  <small>{[pick.course, pick.date].filter(Boolean).join(' · ')}</small>
                </span>
                <Btn
                  small
                  tone="quiet"
                  icon={Replace}
                  onClick={() => replace(i)}
                  aria-label={'更换摘录 ' + label}
                >
                  更换
                </Btn>
              </div>
              <h3>{pick.title}</h3>
              <small className="sub">{pick.where}</small>
              <blockquote>
                {parts[i].map((part, j) =>
                  part.style === 'same' ? (
                    part.text
                  ) : (
                    <mark key={j} className={part.style}>
                      {part.text}
                    </mark>
                  ),
                )}
              </blockquote>
              {typeof status === 'string' ? (
                <small className="bad">{status}</small>
              ) : (
                <>
                  {pick.warning && <small className="sub">{pick.warning}</small>}
                  <Btn
                    small
                    icon={BookOpen}
                    onClick={() => {
                      pause();
                      sheet('核对原文', <Original pick={pick} origin={origin} />);
                    }}
                  >
                    核对原文
                  </Btn>
                </>
              )}
            </article>
          );
        })}
      </div>
      <div className="between wrap">
        <small className="sub">仅本次搜索可见，关闭后清空。</small>
        <Btn tone="soft" small icon={Copy} disabled={!valid} onClick={() => work(copy)}>
          复制两处原文与出处
        </Btn>
      </div>
      {valid && manualCopy && (
        <label className="stack">
          <small className="sub">当前环境不允许直接复制。请选择下方文字，手动复制。</small>
          <textarea
            readOnly
            spellCheck={false}
            rows={6}
            value={copyText(lessons, pair)}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
      )}
    </section>
  );
}
