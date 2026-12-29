import { useRef, useState } from 'react';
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
import { precise } from '../core/time.ts';
import { sheet } from '../core/navigation.ts';
import { studyMode } from '../study/marks.ts';
import { showTurn } from '../ui/Chat.tsx';
import { inspectCitation, StudyAnswer } from '../ui/Citations.tsx';
import { Btn } from '../ui/common.tsx';
import { Rich } from '../ui/Rich.tsx';
import { noteEditor } from '../ui/Notes.tsx';
import { makeCard } from '../screens/Practice.tsx';
import { place, sameCitation, sharedQuestion, studyPair } from './compare.ts';
import '../styles/contrast.css';

export function compareQuestions(l: Lesson, pair: Pair) {
  sheet(sharedQuestion(pair) ? '同题对照' : '两问对照', <Comparison lesson={l} pair={pair} />, 'xl');
}

export function MapAnswer({ lesson, turn }: { lesson: Lesson; turn: Turn }) {
  return studyMode(turn.mode) ? (
    <StudyAnswer lesson={lesson} turn={turn} />
  ) : (
    <Rich lesson={lesson} page={turn.page} text={turn.answer || '没有记录讲解。'} />
  );
}

function Evidence({ turn, other, l, retry }: { turn: Turn; other?: Turn; l: Lesson; retry: boolean }) {
  const lessons = useData().lessons;
  if (!turn.refs.length) return <div className="pair-empty">这次讲解没有附引用，可回到提问页核对。</div>;
  const study = studyMode(turn.mode);
  function source(s: Source, i: number) {
    const target = lessons.find((item) => item.id === s.lesson);
    const available =
      target && target.slides[s.page] && (!s.note || target.notes.some((n) => n.id === s.note));
    const shared = other?.refs.some((ref) => sameCitation(ref, s));
    return (
      <button
        type="button"
        className="pair-source"
        key={i}
        onClick={() => (study ? inspectCitation(s, l.id, turn.id) : openSource(s))}
        aria-haspopup={study ? 'dialog' : undefined}
        disabled={!available && !study}
      >
        <span className="pair-source-line">
          <Quote size={14} />
          {s.kind} · P{s.page + 1}
          {target?.audio || target?.cues.length || s.kind === '转写' ? ' · ' + precise(s.time) : ''}
          {shared && <b>{retry ? '两版同引' : '两问同引'}</b>}
          <span className="grow" />
          {!available && <span>来源已移除</span>}
          {study ? <ChevronRight size={15} /> : available && <ArrowUpRight size={15} />}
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

type SideName = 'A' | 'B';
type SideProps = { l: Lesson; name: SideName; pair: Pair; covered: SideName[]; reveal: () => void };
function Side({ l, name, pair, covered, reveal }: SideProps) {
  const { turn: t, steps, via } = name === 'A' ? pair.a : pair.b;
  const hidden = covered.includes(name);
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
  const shared = sharedQuestion(pair);
  const version = t === shared ? '原讲解' : '新讲解';
  return (
    <article
      className={'pair-side ' + (name === 'A' ? 'tone-iris' : 'tone-jade')}
      aria-label={shared ? name + ' ' + version : '问题 ' + name}
      tabIndex={-1}
    >
      <div className="between wrap">
        <div className="row">
          <b className="pair-key">{name}</b>
          {shared ? <h3>{version}</h3> : <small>{distance}</small>}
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
      {!shared && (
        <h3>
          <Rich lesson={l} page={t.page} as="span" text={t.question} clickable={!hidden} />
        </h3>
      )}
      {hidden ? (
        <Btn tone="soft" icon={Eye} onClick={reveal}>
          核对 {name}
        </Btn>
      ) : (
        <>
          <div className="pair-answer">
            <small>{shared ? t.mode.replace(' · 同题重讲 · ', ' · ') : t.mode}</small>
            <MapAnswer lesson={l} turn={t} />
          </div>
          <Evidence turn={t} other={covered.length ? undefined : other} l={l} retry={!!shared} />
        </>
      )}
    </article>
  );
}

function Comparison({ lesson: l, pair }: { lesson: Lesson; pair: Pair }) {
  // Shared citations and the two editors would also reveal a covered side.
  const [covered, cover] = useState<SideName[]>([]);
  const sides = useRef<HTMLDivElement>(null);
  const recall = covered.length > 0;
  const { origin } = pair;
  const shared = sharedQuestion(pair);
  const originHidden =
    (origin === pair.a.turn && covered.includes('A')) || (origin === pair.b.turn && covered.includes('B'));
  function visit(index: number) {
    const side = sides.current?.children[index] as HTMLElement | undefined;
    side?.focus({ preventScroll: true });
    side?.scrollIntoView({ block: 'start' });
  }
  function make() {
    const draft = studyPair(l, pair);
    makeCard(l, draft.place.page, {
      time: draft.place.time,
      question: draft.question,
      answer: draft.answer,
      basis: { kind: 'turn', refs: draft.refs },
    });
  }
  function doubt() {
    const draft = studyPair(l, pair);
    noteEditor(l, { type: 'question', place: draft.place, text: draft.doubt, refs: draft.refs });
  }
  return (
    <div className="map-pair">
      <div className="pair-top">
        {shared ? (
          <div className="pair-prompt">
            <h3>
              <Rich lesson={l} page={shared.page} as="span" text={shared.question} clickable={!recall} />
            </h3>
          </div>
        ) : (
          <div className="pair-context">
            <GitFork size={19} />
            {origin ? (
              <div>
                <small>共同起点 · {place(l, origin)}</small>
                <button
                  className="pair-ancestor"
                  type="button"
                  disabled={originHidden}
                  onClick={() => showTurn(l, origin.id)}
                >
                  <span className="clamp">{origin.question}</span>
                  {!originHidden && <ChevronRight size={15} />}
                </button>
              </div>
            ) : (
              <div>
                <small>来自两条主线</small>
                <b>没有共同的上文</b>
              </div>
            )}
          </div>
        )}
        <div className="pair-switch">
          {['A', 'B'].map((name, i) => (
            <button
              key={name}
              type="button"
              className={'pair-jump tone-' + (i ? 'jade' : 'iris')}
              onClick={() => visit(i)}
            >
              {shared ? '讲解' : '问题'} {name}
            </button>
          ))}
          <Btn
            small
            icon={recall ? Eye : EyeOff}
            tone={recall ? 'soft' : 'outline'}
            aria-pressed={recall}
            onClick={() => cover(recall ? [] : ['A', 'B'])}
          >
            {recall ? '展开全部' : '遮住讲解'}
          </Btn>
        </div>
      </div>
      {recall && (
        <p className="pair-tip">
          {shared
            ? '先用自己的话回答，再逐个核对两种讲法。'
            : '先分别回答 A 和 B。每个答案能在哪一条课堂记录里找到依据？'}
        </p>
      )}
      <div className="pair-columns" ref={sides}>
        {(['A', 'B'] as const).map((name) => (
          <Side
            key={name}
            l={l}
            pair={pair}
            name={name}
            covered={covered}
            reveal={() => {
              cover(covered.filter((side) => side !== name));
              requestAnimationFrame(() => visit(name === 'A' ? 0 : 1));
            }}
          />
        ))}
      </div>
      {!recall && (
        <div className="actions pair-actions">
          <Btn icon={CircleHelp} onClick={doubt}>
            记下疑问
          </Btn>
          <Btn icon={Layers} tone="accent" onClick={make}>
            做成对照卡
          </Btn>
        </div>
      )}
    </div>
  );
}
