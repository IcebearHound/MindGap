import { useMemo } from 'react';
import {
  BookOpen,
  Camera,
  ChevronRight,
  Highlighter,
  Library,
  NotebookPen,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { Cue, Source } from '../core/model.ts';
import { pause, usePlayer } from '../core/media.ts';
import { sheet, useUI } from '../core/navigation.ts';
import { originLabel, timeline } from '../core/timeline.ts';
import { excerpt, precise } from '../core/time.ts';
import { useData } from '../core/vault.ts';
import { ask } from './Chat.tsx';
import { Btn, Callout, useLayer } from './common.tsx';
import { OriginalAudio } from './Memory.tsx';
import { Rich } from './Rich.tsx';
import { citationList, citationTime, resolveCitation } from './citation.ts';
import { returnToCitation } from './citationFocus.ts';

const icons = {
  课件: BookOpen,
  转写: Volume2,
  笔记: NotebookPen,
  批注: Highlighter,
  照片: Camera,
  词条: Library,
};

export function Citations({ refs, lesson, turn }: { refs: Source[]; lesson: string; turn: string }) {
  const lessons = useData().lessons;
  const list = useMemo(() => citationList(refs), [refs]);
  if (!list.length) return null;
  function row({ source: s, preview }: (typeof list)[number], index: number) {
    const l = lessons.find((x) => x.id === s.lesson);
    const Icon = icons[s.kind];
    const timed = citationTime(l, s);
    return (
      <button
        type="button"
        className="cite cite-passage"
        key={index}
        aria-haspopup="dialog"
        onClick={() => {
          pause();
          sheet('核对原文', <CitationDetails source={s} parentId={s.lesson === lesson ? turn : undefined} />);
        }}
      >
        <span className="cite-meta">
          <Icon size={15} />
          {s.kind} · P{s.page + 1}
          {(timed || s.kind === '转写') && ' · ' + precise(s.time)}
          <span className="cut">{l ? l.course || l.title : '课堂已移除'}</span>
        </span>
        <span className="cite-quote clamp">{preview || '查看来源位置'}</span>
        <ChevronRight className="cite-go" size={17} />
      </button>
    );
  }
  return (
    <section className="citations" aria-label="讲解依据">
      {list.slice(0, 2).map(row)}
      {list.length > 2 && (
        <details>
          <summary>另有 {list.length - 2} 条依据</summary>
          {list.slice(2).map(row)}
        </details>
      )}
    </section>
  );
}

function CitationDetails({ source: s, parentId }: { source: Source; parentId?: string }) {
  const l = useData().lessons.find((x) => x.id === s.lesson);
  const result = useMemo(() => resolveCitation(l, s), [l, s]);
  const recording = usePlayer((p) => p.recording !== 'off');
  const id = useLayer();
  const active = useUI((u) => u.layers.at(-1)?.id === id);
  const Icon = icons[s.kind];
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
            <small className="sub">回答时的摘录</small>
            <p className="pre">{s.quote}</p>
          </div>
        )}
        <Callout tone="peach">{result.message}</Callout>
      </div>
    );
  const neighbor = (cue: Cue) => (
    <div className="citation-neighbor">
      <small>{precise(cue.start)}</small>
      <Rich as="span" lesson={l} page={s.page} text={excerpt(cue.text, 78)} />
    </div>
  );
  return (
    <div className="stack citation-details">
      {metadata}
      {found && (
        <div className="citation-context">
          {found.previous && neighbor(found.previous)}
          {found.before && <Rich as="span" lesson={l} page={s.page} text={found.before} />}
          <mark>
            <Rich as="span" lesson={l} page={s.page} text={found.quote} />
          </mark>
          {found.after && <Rich as="span" lesson={l} page={s.page} text={found.after} />}
          {found.next && neighbor(found.next)}
        </div>
      )}
      {result.state === 'preview' && <Rich lesson={l} page={s.page} text={s.quote} />}
      {result.message && <small className="sub">{result.message}</small>}
      {time && pageRef && (
        <small className="sub">
          {time}时间 · {originLabel(timeline(l)[s.page])}，并非逐句定位。
        </small>
      )}
      {active && l.audio && time && !recording && <OriginalAudio key={l.audio} l={l} time={s.time} />}
      {recording ? (
        <Callout>保存本次录音后，就能回到来源位置。</Callout>
      ) : (
        <div className="actions">
          <Btn tone="accent" icon={Icon} onClick={() => returnToCitation(l, s, result)}>
            {pageRef ? '回到课件' : s.kind === '转写' ? '回到转写' : '回到笔记'}
          </Btn>
          {found && (
            <Btn
              icon={Sparkles}
              onClick={() =>
                ask(l, s.page, '这里的“' + excerpt(found.quote, 120) + '”怎么理解？', {
                  parentId,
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
