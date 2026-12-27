import { useMemo, useState } from 'react';
import {
  BookOpen,
  Camera,
  Captions,
  ChevronRight,
  Highlighter,
  Library,
  NotebookPen,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { citationLinks } from '../study/marks.ts';
import { needsCheck } from '../anchor/plan.ts';
import type { Cue, Lesson, Source, Turn } from '../core/model.ts';
import type { Claim } from './claimLinks.ts';
import { pause, usePlayer } from '../core/media.ts';
import { sheet, useUI, type QuestionOrigin } from '../core/navigation.ts';
import { originLabel, timeline } from '../core/timeline.ts';
import { excerpt, precise } from '../core/time.ts';
import { useData } from '../core/vault.ts';
import { ask } from './Chat.tsx';
import { Btn, Callout, useLayer } from './common.tsx';
import { OriginalAudio } from './Memory.tsx';
import { Rich } from './Rich.tsx';
import { citationList, citationTime, movedCitation, resolveCitation } from './citation.ts';
import { returnToCitation } from './citationFocus.ts';

const icons = {
  课件: BookOpen,
  转写: Volume2,
  笔记: NotebookPen,
  批注: Highlighter,
  照片: Camera,
  词条: Library,
};

function sourceIcon(s: Source, l?: Lesson) {
  return s.kind === '转写' && !l?.audio ? Captions : icons[s.kind];
}
export function inspectCitation(s: Source, lesson: string, turn?: string, response?: string) {
  pause();
  const origin = response ? { lesson, response } : turn ? { lesson, turn } : undefined;
  sheet('核对原文', <CitationDetails source={s} origin={origin} />);
}

export function StudyAnswer({ lesson: l, turn: h }: { lesson: Lesson; turn: Turn }) {
  const parts = citationLinks(h.answer, h.refs);
  const author = h.mode.startsWith('同伴答复') ? '同伴' : '模型';
  return (
    <div className="rich linked-answer study-answer">
      {parts.map((part, i) => {
        if (typeof part === 'string') return <Rich key={i} lesson={l} page={h.page} as="span" text={part} />;
        const { ref: s, index } = part;
        const Icon = sourceIcon(s, l);
        const tag = s.kind === '转写' ? precise(s.time) : (s.note ? '笔记 ' : '') + 'P' + (s.page + 1);
        return (
          <button
            key={i}
            type="button"
            className="claim-source"
            aria-haspopup="dialog"
            aria-label={'核对' + author + '标注的第' + (index + 1) + '条原文，' + s.kind + '，' + tag}
            title={'核对' + author + '标注 · ' + s.quote}
            onClick={() => inspectCitation(s, l.id, h.id)}
          >
            <Icon size={14} aria-hidden="true" />
            {tag} · {index + 1}
          </button>
        );
      })}
    </div>
  );
}

export function AnnotatedAnswer({
  claims,
  lesson: l,
  turn,
  page,
}: {
  claims: Claim[];
  lesson: Lesson;
  turn: string;
  page: number;
}) {
  return (
    <div className="rich linked-answer">
      {claims.map(({ text, after, label: caption, source: s, index }, i) => {
        const Icon = s && sourceIcon(s, l);
        const origin = s?.lesson === l.id && l.slides[s.page] ? s.page : page;
        const samePage =
          s && claims.some((c) => c.index !== index && c.source?.page === s.page && c.source.kind === s.kind);
        const label = s && (s.kind === '课件' ? 'P' + (s.page + 1) : s.kind);
        const chip = s && Icon && (
          <button
            type="button"
            className="claim-source"
            aria-haspopup="dialog"
            aria-label={'核对第' + (index + 1) + '条依据，' + s.kind + '第' + (s.page + 1) + '页'}
            title={'核对原文 · ' + s.label}
            onClick={() => inspectCitation(s, l.id, turn)}
          >
            <Icon size={14} aria-hidden="true" />
            {caption ? (s.kind === '转写' ? '转写 ' + precise(s.time) : caption) : label}
            {!caption && samePage ? ' · ' + (index + 1) : ''}
          </button>
        );
        return (
          <div
            className={
              'linked-claim' +
              (caption ? ' reading-claim' : '') +
              (s && /^\*\*(课件|笔记|批注|转写|照片) /.test(text) ? ' version-claim' : '')
            }
            key={i}
          >
            {caption && chip}
            <Rich lesson={l} page={origin} as="span" text={text} />
            {!caption && chip}
            {after && <Rich lesson={l} page={origin} as="span" text={'\n' + after} />}
          </div>
        );
      })}
    </div>
  );
}

export function Citations({
  refs,
  lesson,
  turn,
  response,
  folded,
}: {
  refs: Source[];
  lesson: string;
  turn?: string;
  response?: string;
  folded?: boolean;
}) {
  const lessons = useData().lessons;
  const list = useMemo(() => citationList(refs), [refs]);
  if (!list.length) return null;
  function row({ source: s, preview }: (typeof list)[number], index: number) {
    const l = lessons.find((x) => x.id === s.lesson);
    const Icon = sourceIcon(s, l);
    const timed = citationTime(l, s);
    return (
      <button
        type="button"
        className="cite cite-passage"
        key={index}
        aria-haspopup="dialog"
        onClick={() => inspectCitation(s, lesson, turn, response)}
      >
        <span className="cite-meta">
          <Icon size={15} />
          {s.kind} · P{s.page + 1}
          {(timed || s.kind === '转写') && ' · ' + precise(s.time)}
          <span className="cut">{l ? l.course || l.title : '课堂已移除'}</span>
        </span>
        <span className="cite-quote">{preview || '查看来源位置'}</span>
        <ChevronRight className="cite-go" size={17} />
      </button>
    );
  }
  return (
    <section className="citations" aria-label={turn ? '讲解依据' : '所选原文'}>
      {!folded && list.slice(0, 2).map(row)}
      {(folded || list.length > 2) && (
        <details>
          <summary>
            {folded ? '查看全部 ' + list.length + ' 条依据' : '另有 ' + (list.length - 2) + ' 条依据'}
          </summary>
          {list.slice(folded ? 0 : 2).map(row)}
        </details>
      )}
    </section>
  );
}

export function CitationDetails({
  source: saved,
  origin,
  previewOnly,
}: {
  source: Source;
  origin?: QuestionOrigin;
  previewOnly?: boolean;
}) {
  const l = useData().lessons.find((x) => x.id === saved.lesson);
  const archived = useMemo(() => resolveCitation(l, saved), [l, saved]);
  const recording = usePlayer((p) => p.recording !== 'off');
  const option = useMemo(
    () =>
      !previewOnly && !recording && l && archived.state === 'unavailable'
        ? movedCitation(l, saved)
        : undefined,
    [previewOnly, recording, l, saved, archived],
  );
  const [opened, show] = useState<Source>();
  // The choice is valid only for this exact snapshot. A further correction
  // makes the learner check the new location again.
  const reading = option && option.source === opened;
  const s = reading ? option.source : saved;
  const result = reading ? option.result : archived;
  const id = useLayer();
  const active = useUI((u) => u.layers.at(-1)?.id === id);
  const Icon = sourceIcon(s, l);
  const time = citationTime(l, s);
  const found = result.state === 'found' && result.match;
  const pageRef = s.kind === '课件' || s.kind === '词条';
  const titles = [l?.course, l?.title, found && l?.slides[s.page].title].filter(Boolean);
  const metadata = (
    <div>
      <div className="citation-heading">
        <Icon size={18} />
        <span>
          {result.state === 'found' ? result.label : s.kind} · P{s.page + 1}
          {(time || s.kind === '转写') && ' · ' + precise(s.time)}
        </span>
      </div>
      {l && <p className="sub">{Array.from(new Set(titles)).join(' · ')}</p>}
    </div>
  );
  if (!l || result.state === 'unavailable')
    return (
      <div className="stack">
        {metadata}
        {s.quote && (
          <div className="box">
            <small className="sub">{origin ? '回答时的摘录' : '保存时的摘录'}</small>
            <p className="pre">{s.quote}</p>
          </div>
        )}
        <Callout tone="peach">
          {result.message}
          {option && (
            <p>在原时刻找到了同一句话。核对现在的页码不会改写原{origin?.response ? '作答' : '回答'}。</p>
          )}
        </Callout>
        {option && (
          <Btn tone="accent" icon={Icon} onClick={() => show(option.open())}>
            核对现在的 P{option.source.page + 1}
          </Btn>
        )}
      </div>
    );
  const words = (text: string) => (
    <Rich as="span" lesson={l} page={s.page} text={text} clickable={!previewOnly} />
  );
  const neighbor = (cue: Cue) => (
    <div className="citation-neighbor">
      <small>{precise(cue.start)}</small>
      {words(excerpt(cue.text, 78))}
    </div>
  );
  return (
    <div className="stack citation-details">
      {metadata}
      {reading && (
        <div className="between wrap">
          <small className="sub">
            当时摘录在 P{saved.page + 1}，原{origin?.response ? '作答' : '回答'}未改。
          </small>
          <button type="button" className="link" onClick={() => show(undefined)}>
            查看当时摘录
          </button>
        </div>
      )}
      {s.kind === '转写' && time && needsCheck(timeline(l)[s.page]) && (
        <small className="sub">转写按句首定位，页码待核对（{originLabel(timeline(l)[s.page])}）。</small>
      )}
      {found && (
        <div className="citation-context">
          {found.previous && neighbor(found.previous)}
          {found.before && words(found.before)}
          <mark>{words(found.quote)}</mark>
          {found.after && words(found.after)}
          {found.next && neighbor(found.next)}
        </div>
      )}
      {result.state === 'preview' && (
        <Rich lesson={l} page={s.page} text={s.quote} clickable={!previewOnly} />
      )}
      {result.message && <small className="sub">{result.message}</small>}
      {time && pageRef && (
        <small className="sub">
          {time}时间 · {originLabel(timeline(l)[s.page])}，并非逐句定位。
        </small>
      )}
      {active && l.audio && time && !recording && <OriginalAudio key={l.audio} l={l} time={s.time} />}
      {previewOnly ? null : recording ? (
        <Callout>保存本次录音后，就能回到来源位置。</Callout>
      ) : (
        <div className="actions">
          <Btn tone="accent" icon={Icon} onClick={() => returnToCitation(l, s, result, origin)}>
            {pageRef ? '回到课件' : s.kind === '转写' ? '回到转写' : '回到笔记'}
          </Btn>
          {found && (
            <Btn
              icon={Sparkles}
              onClick={() =>
                ask(l, s.page, '这里的“' + excerpt(found.quote, 120) + '”怎么理解？', {
                  parentId: s.lesson === origin?.lesson ? origin.turn : undefined,
                  material: found.quote,
                  time: s.time,
                  note: s.note,
                })
              }
            >
              追问这句
            </Btn>
          )}
        </div>
      )}
    </div>
  );
}
