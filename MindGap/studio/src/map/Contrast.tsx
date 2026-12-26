import { useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  CircleHelp,
  CornerDownRight,
  Eye,
  EyeOff,
  GitFork,
  Layers,
  Quote,
} from 'lucide-react';
import type { Lesson, Source, Turn } from '../core/model.ts';
import type { Pair } from '../core/graph.ts';
import { useData } from '../core/vault.ts';
import { openSource, openLesson } from '../core/open.ts';
import { clock } from '../core/time.ts';
import { sheet } from '../core/navigation.ts';
import { showTurn } from '../ui/Chat.tsx';
import { Btn } from '../ui/common.tsx';
import { Rich } from '../ui/Rich.tsx';
import { noteEditor } from '../ui/Notes.tsx';
import { makeCard } from '../screens/Practice.tsx';
import { place, sameCitation, studyPair } from './compare.ts';

export function compareQuestions(l: Lesson, pair: Pair) {
  sheet('两问对照', <Comparison lesson={l} pair={pair} />, 'xl');
}

function Evidence({ turn, other, l }: { turn: Turn; other: Turn; l: Lesson }) {
  const lessons = useData().lessons;
  if (!turn.refs.length) return <div className="pair-empty">这次讲解没有附引用，可回到提问页核对。</div>;
  function source(s: Source, i: number) {
    const target = lessons.find((item) => item.id === s.lesson);
    const available =
      target && target.slides[s.page] && (!s.note || target.notes.some((n) => n.id === s.note));
    const shared = other.refs.some((ref) => sameCitation(ref, s));
    return (
      <button
        type="button"
        className="pair-source"
        key={i}
        onClick={() => openSource(s)}
        disabled={!available}
      >
        <span className="pair-source-line">
          <Quote size={14} />
          {s.kind} · P{s.page + 1}
          {target?.audio || target?.cues.length || s.kind === '转写' ? ' · ' + clock(s.time) : ''}
          {shared && <b>两问同引</b>}
          <span className="grow" />
          {available ? <ArrowUpRight size={15} /> : <span>来源已移除</span>}
        </span>
        {target && s.lesson !== l.id && (
          <small className="cut">
            {target.course} · {target.title}
          </small>
        )}
        <span>{s.quote || s.label}</span>
      </button>
    );
  }
  return (
    <div className="pair-evidence">
      {source(turn.refs[0], 0)}
      {turn.refs.length > 1 && (
        <details>
          <summary>另有 {turn.refs.length - 1} 条引用</summary>
          {turn.refs.slice(1).map(source)}
        </details>
      )}
    </div>
  );
}

function Side({ l, name, pair, hide }: { l: Lesson; name: 'A' | 'B'; pair: Pair; hide: boolean }) {
  const { turn: t, steps, via } = name === 'A' ? pair.a : pair.b;
  const [revealed, reveal] = useState(false);
  const other = name === 'A' ? pair.b.turn : pair.a.turn;
  const distance = !pair.origin
    ? steps === 1
      ? '新话题'
      : '第 ' + (steps - 1) + ' 层追问'
    : !steps
      ? '共同起点'
      : steps === 1
        ? '直接追问'
        : steps + ' 层追问';
  const prior = via.at(-1);
  return (
    <article
      className={'pair-side ' + (name === 'A' ? 'tone-iris' : 'tone-jade')}
      aria-label={'问题 ' + name}
    >
      <div className="between wrap">
        <div className="row">
          <b className="pair-key">{name}</b>
          <small>{distance}</small>
        </div>
        <button
          type="button"
          className="link pair-origin"
          title="回到提问位置"
          onClick={() => openLesson(l, { page: t.page, time: t.time })}
        >
          <BookOpen size={15} />
          {place(l, t)}
          <ArrowUpRight size={15} />
        </button>
      </div>
      {prior && (
        <button className="pair-via" type="button" onClick={() => showTurn(l, prior.id)}>
          <CornerDownRight size={14} />
          <span className="cut">上一问：{prior.question}</span>
          <ChevronRight size={14} />
        </button>
      )}
      <h3>{t.question}</h3>
      {hide && !revealed ? (
        <Btn tone="soft" icon={Eye} onClick={() => reveal(true)}>
          核对 {name}
        </Btn>
      ) : (
        <>
          <div className="pair-answer">
            <small>{t.mode}</small>
            <Rich lesson={l} page={t.page} text={t.answer || '没有记录讲解。'} />
          </div>
          <Evidence turn={t} other={other} l={l} />
        </>
      )}
    </article>
  );
}

function Comparison({ lesson: l, pair }: { lesson: Lesson; pair: Pair }) {
  const [recall, toggle] = useState(false);
  const { origin } = pair;
  function make() {
    const draft = studyPair(l, pair);
    makeCard(l, draft.place.page, { time: draft.place.time, question: draft.question, answer: draft.answer });
  }
  function doubt() {
    const draft = studyPair(l, pair);
    noteEditor(l, { type: 'question', place: draft.place, text: draft.doubt, refs: draft.refs });
  }
  return (
    <div className="map-pair">
      <div className="pair-top">
        <div className="pair-context">
          <GitFork size={19} />
          {origin ? (
            <div>
              <small>共同起点 · {place(l, origin)}</small>
              <button className="pair-ancestor" type="button" onClick={() => showTurn(l, origin.id)}>
                <span className="clamp">{origin.question}</span>
                <ChevronRight size={15} />
              </button>
            </div>
          ) : (
            <div>
              <small>来自两条主线</small>
              <b>没有共同的上文</b>
            </div>
          )}
        </div>
        <Btn
          small
          icon={recall ? Eye : EyeOff}
          tone={recall ? 'soft' : 'outline'}
          aria-pressed={recall}
          onClick={() => toggle(!recall)}
        >
          {recall ? '展开全部' : '遮住讲解'}
        </Btn>
      </div>
      {recall && <p className="pair-tip">先分别回答 A 和 B。每个答案能在哪一条课堂记录里找到依据？</p>}
      <div className="pair-columns" key={String(recall)}>
        <Side l={l} pair={pair} name="A" hide={recall} />
        <Side l={l} pair={pair} name="B" hide={recall} />
      </div>
      <div className="actions pair-actions">
        <Btn icon={CircleHelp} onClick={doubt}>
          记下疑问
        </Btn>
        <Btn icon={Layers} tone="accent" onClick={make}>
          做成对照卡
        </Btn>
      </div>
    </div>
  );
}
