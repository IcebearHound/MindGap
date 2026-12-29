import { useState, useMemo } from 'react';
import {
  ArrowRight,
  BrainCircuit,
  CheckCircle,
  ChevronRight,
  Flag,
  Headphones,
  Link2,
  MessageCircle,
  NotebookPen,
} from 'lucide-react';
import { type Note, type Lesson } from '../core/model.ts';
import { change, useData } from '../core/vault.ts';
import { clock } from '../core/time.ts';
import { gapFor, gaps, type Gap } from '../core/gaps.ts';
import { deckOf, isObjective, type ReviewDeck } from '../core/practice.ts';
import { sheet, toast, close, ui } from '../core/navigation.ts';
import { showNote } from './Notes.tsx';
import { showTurn, ask } from './Chat.tsx';
import {
  More,
  Row,
  Btn,
  Section,
  Empty,
  Badge,
  Segments,
  Callout,
  confirmAction,
  CourseIcon,
} from './common.tsx';
import { cardInfo, practice, proposals, makeCard } from '../screens/Practice.tsx';
import { rewind } from '../rewind/open.tsx';
import { usePlayer } from '../core/media.ts';
import '../styles/questions.css';

function useQuestions(deck?: ReviewDeck) {
  const w = useData();
  return useMemo(() => {
    const all = gaps(w);
    if (!deck) return all;
    return all.filter((g) => !!g.n.sample === (deck === '示例卡') || g.cards.some((c) => deckOf(c) === deck));
  }, [w, deck]);
}
export function gapList(deck?: ReviewDeck) {
  sheet('疑问追踪', <QuestionList deck={deck} />, 'l');
}
function QuestionList({ deck }: { deck?: ReviewDeck }) {
  const [filter, setFilter] = useState<'待解决' | '已解决' | '全部'>('待解决');
  const [query, search] = useState(''),
    [limit, more] = useState(40);
  const all = useQuestions(deck);
  const visible = all.filter(
    ({ n, l }) =>
      (filter === '全部' || !!n.solved === (filter === '已解决')) &&
      [l.course, l.title, n.text].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="stack">
      <div className="between wrap">
        <Segments
          value={filter}
          options={['待解决', '已解决', '全部']}
          onChange={setFilter}
          label="疑问状态"
        />
        <small className="sub">{visible.length} 条疑问</small>
      </div>
      <input
        aria-label="搜索疑问"
        type="search"
        value={query}
        onChange={(e) => search(e.target.value)}
        placeholder="搜索课程或当时的问题…"
      />
      <div>
        {visible.slice(0, limit).map(({ n, l, page, status, tested }) => (
          <Row
            key={n.id}
            lead={<CourseIcon lesson={l} size={38} />}
            title={<span className="clamp">{n.text}</span>}
            sub={
              l.course +
              ' · P' +
              (page + 1) +
              (l.audio ? ' · ' + clock(n.time) : '') +
              (n.sample ? ' · 示例' : '')
            }
            side={<Badge tone={tested ? 'jade' : n.solved ? 'gray' : 'peach'}>{status}</Badge>}
            onClick={() => showNote(l, n.id)}
          />
        ))}
        {visible.length > limit && <Btn onClick={() => more(limit + 40)}>显示更多</Btn>}
        {!visible.length && (
          <Empty
            title={filter === '待解决' && !query ? '没有待解决的疑问' : '没有相符的记录'}
            icon={CheckCircle}
            detail="在课堂点「没跟上」，就能从这里回到当时的原声和课件。"
          />
        )}
      </div>
    </div>
  );
}

function actionLabel(g: Gap) {
  if (!g.best?.sample) return g.action;
  return g.objective ? '用示例卡验证' : '用示例卡回忆';
}

export function QuestionPanel({ deck }: { deck?: ReviewDeck }) {
  const busy = usePlayer((p) => p.recording !== 'off');
  const all = useQuestions(deck);
  const pending = all.filter((g) => !g.n.solved);
  const toShow = pending[0] ?? all[0];
  return (
    <section className="surface pad question-panel">
      <Section title="疑问追踪" icon={Flag} count={pending.length}>
        <div className="row">
          {!busy && pending.length > 0 && (
            <button
              className="link rw-entry"
              onClick={() => {
                const scope = pending.map(({ l, n }) => ({ lesson: l.id, note: n.id }));
                rewind(!!pending[0].n.sample, scope[0], deck ? scope : undefined);
              }}
            >
              <Headphones size={16} />
              复盘
            </button>
          )}
          <More onClick={() => gapList(deck)}>全部</More>
        </div>
      </Section>
      {toShow ? (
        <>
          <button className="next-gap" onClick={() => showNote(toShow.l, toShow.n.id)}>
            <span>
              <b className="clamp">{toShow.n.text}</b>
              <small>
                {toShow.l.course} · P{toShow.page + 1}
                {toShow.l.audio ? ' · ' + clock(toShow.n.time) : ''}
                {toShow.n.sample ? ' · 示例' : ''}
              </small>
            </span>
            <ChevronRight size={17} />
          </button>
          <div className="between wrap">
            <Badge tone={toShow.tested ? 'jade' : 'peach'}>{toShow.status}</Badge>
            {toShow.best && !toShow.objective && (
              <button className="link" onClick={() => link(toShow, true)}>
                关联客观题
              </button>
            )}
            {toShow.best ? (
              <Btn small tone="soft" onClick={() => practice(toShow.l, toShow.best)}>
                {actionLabel(toShow)}
                <ArrowRight size={14} />
              </Btn>
            ) : (
              <Btn small tone="soft" onClick={() => showNote(toShow.l, toShow.n.id)}>
                查看疑问
              </Btn>
            )}
          </div>
        </>
      ) : (
        <p className="sub small-text">在课堂点「没跟上」，这里就会保留原页、讲解和复测记录。</p>
      )}
    </section>
  );
}

function link({ l, n, page }: Gap, objectiveOnly = false) {
  const choices = l.cards.filter(
    (c) => c.page === page && !c.archived && !c.note && (!objectiveOnly || isObjective(c)),
  );
  sheet(
    objectiveOnly ? '关联客观题' : '关联验证题',
    <div className="stack">
      <Callout>只关联能检验这条疑问的题目。同页出现不一定相关。</Callout>
      <p>{n.text}</p>
      {choices.length > 0 && (
        <div>
          <Section title={objectiveOnly ? '本页可关联的客观题' : '本页已有复习卡'} />
          {choices.map((c) => (
            <Row
              key={c.id}
              title={c.question}
              icon={Link2}
              sub={
                (c.sample ? '示例卡 · ' : '') +
                (isObjective(c) ? '客观题' : '自评卡') +
                (l.attempts.some((a) => a.card === c.id) ? ' · 含之前的练习记录' : '')
              }
              onClick={() => {
                change(l.id, (x) => {
                  const card = x.cards.find((a) => a.id === c.id)!;
                  card.note = n.id;
                });
                close();
                toast('已关联这张复习卡。');
              }}
            />
          ))}
        </div>
      )}
      <Row
        icon={BrainCircuit}
        title="根据本页出题"
        sub={objectiveOnly ? '只看可自动判定的客观题' : '先审阅题目，只加入与疑问相关的题'}
        onClick={() => proposals(l, page, n, objectiveOnly)}
      />
      {!objectiveOnly && (
        <Row
          icon={NotebookPen}
          title="自己写一题"
          sub="写下卡背，用于稍后自评"
          onClick={() => makeCard(l, page, { note: n })}
        />
      )}
    </div>,
  );
}
export function ObjectiveStep({ l, n }: { l: Lesson; n: Note }) {
  const path = gapFor(l, n);
  return (
    <Btn small tone="soft" onClick={() => (path.objective ? practice(l, path.objective) : link(path, true))}>
      {path.objective ? (path.objective.sample ? '做关联示例卡' : '做关联客观题') : '关联客观题'}
      <ArrowRight size={14} />
    </Btn>
  );
}

export function QuestionTrace({ l, n }: { l: Lesson; n: Note }) {
  const path = gapFor(l, n);
  const { page, asked, best, objective, last, self, tested, status } = path;
  const lastAsk = asked.at(-1);
  const detail =
    best && !objective
      ? '这张卡用来回忆和自评。想验证能否独立答对，请关联一道客观题。'
      : last
        ? last.hint
          ? last.support === 'solution'
            ? '这次对照过答案，换一道题独立验证。'
            : '这次使用了提示。下一次先独立试试。'
          : last.correct
            ? '这条记录只反映这道题。下一次可以换个情境再试。'
            : '先回看当时的讲解，看看遗漏了哪条前提。'
        : self.length
          ? '这是自我评价，还没有无提示答对客观题的记录。'
          : null;
  return (
    <div className="gap-trace">
      <div className="between">
        <b>疑问追踪</b>
        <Badge tone={tested ? 'jade' : 'peach'}>{status}</Badge>
      </div>
      <div className="gap-steps">
        <button
          onClick={() =>
            lastAsk ? showTurn(l, lastAsk.id) : ask(l, page, n.text, { note: n.id, time: n.time })
          }
        >
          <span className={lastAsk ? 'complete' : ''}>
            <MessageCircle size={16} />
          </span>
          <span>
            <b>{lastAsk ? '查看讲解 · ' + asked.length + ' 次提问' : '还没问过助教'}</b>
            <small className="cut">{lastAsk?.question || '从当时的课堂继续问'}</small>
          </span>
          <ChevronRight size={16} />
        </button>
        <button onClick={() => (best ? cardInfo(l, best) : link(path))}>
          <span className={tested && objective?.id === last?.card ? 'complete' : ''}>
            <BrainCircuit size={16} />
          </span>
          <span>
            <b>{!best ? '未关联可练的题' : objective ? '客观题 · 可验证' : '自评卡 · 闭卷回忆'}</b>
            <small className="cut">{best?.question || '出一道题，看看能否独立回答'}</small>
          </span>
          <ChevronRight size={16} />
        </button>
      </div>
      {detail && <p>{detail}</p>}
      <div className="between wrap">
        <div className="actions">
          {path.cards.length > 0 && (
            <button className="link small-text" onClick={() => related(path)}>
              已关联 {path.cards.length} 张卡
            </button>
          )}
          {best && (
            <button className="link small-text" onClick={() => link(path, !objective)}>
              {objective ? '再关联' : '关联客观题'}
            </button>
          )}
        </div>
        <Btn
          small
          tone="soft"
          icon={best ? BrainCircuit : Link2}
          onClick={() => (best ? practice(l, best) : link(path))}
        >
          {actionLabel(path)}
        </Btn>
      </div>
    </div>
  );
}
function related(path: Gap) {
  const { l, n, cards } = path;
  sheet(
    '与这条疑问关联的练习',
    <div className="stack">
      {cards.map((c) => (
        <div key={c.id} className="between">
          <Row
            title={c.question}
            sub={
              (c.sample ? '示例卡 · ' : '') +
              (isObjective(c) ? '客观题' : '自评卡') +
              (c.archived ? ' · 已移出队列' : ' · 查看练习记录')
            }
            onClick={() => cardInfo(l, c)}
          />
          <Btn
            small
            tone="quiet"
            onClick={() =>
              confirmAction(
                '解除关联？',
                '练习和记录仍保留在复习页。',
                () => {
                  change(l.id, (x) => {
                    const card = x.cards.find((a) => a.id === c.id);
                    if (card && card.note === n.id) delete card.note;
                  });
                  close(ui().layers.at(-2)?.id);
                },
                '解除关联',
              )
            }
          >
            解除
          </Btn>
        </div>
      ))}
      <Btn
        icon={Link2}
        onClick={() => {
          close();
          link(path);
        }}
      >
        再关联
      </Btn>
    </div>,
  );
}
