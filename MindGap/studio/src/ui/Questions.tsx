import { useState, useMemo } from 'react';
import {
  ArrowRight,
  BrainCircuit,
  CheckCircle,
  ChevronRight,
  Flag,
  Link2,
  MessageCircle,
  NotebookPen,
} from 'lucide-react';
import { type Note, type Lesson } from '../core/model.ts';
import { change, useData } from '../core/vault.ts';
import { clock } from '../core/time.ts';
import { gapFor, gaps, type Gap } from '../core/gaps.ts';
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
import '../styles/questions.css';

export function gapList() {
  sheet('疑问追踪', <QuestionList />, 'l');
}
function QuestionList() {
  const w = useData(),
    [filter, setFilter] = useState<'待解决' | '已解决' | '全部'>('待解决');
  const [query, search] = useState(''),
    [limit, more] = useState(40);
  const all = useMemo(() => gaps(w), [w]);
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

export function QuestionPanel() {
  const w = useData();
  const all = useMemo(() => gaps(w), [w]);
  const pending = all.filter((g) => !g.n.solved);
  const toShow = pending[0] ?? all[0];
  return (
    <section className="surface pad question-panel">
      <Section title="疑问追踪" icon={Flag} count={pending.length}>
        <More onClick={gapList}>全部</More>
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
            {toShow.best ? (
              <Btn small tone="soft" onClick={() => practice(toShow.l, toShow.best)}>
                验证一下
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

export function QuestionTrace({ l, n }: { l: Lesson; n: Note }) {
  const path = gapFor(l, n);
  const { page, asked, best, last, self, attempts, tested, status } = path;
  const lastAsk = asked.at(-1);
  function link() {
    const choices = l.cards.filter((c) => c.page === page && !c.archived && !c.note);
    sheet(
      '关联验证题',
      <div className="stack">
        <Callout>选择真正能检验这条疑问的题目。仅在同一页出现，不代表它们相关。</Callout>
        {choices.length > 0 && (
          <div>
            <Section title="本页已有复习卡" />
            {choices.map((c) => (
              <Row
                key={c.id}
                title={c.question}
                icon={Link2}
                sub={
                  (c.topic || c.derived?.options ? '客观题' : '原文自评') +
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
          sub="先审阅题目，只加入与疑问相关的题"
          onClick={() => proposals(l, page, n)}
        />
        <Row
          icon={NotebookPen}
          title="自己写一题"
          sub="写下核对依据，用于稍后自评"
          onClick={() => makeCard(l, page, { note: n })}
        />
      </div>,
    );
  }
  const label = !best ? '关联验证题' : last?.hint || (last && !last.correct) ? '再试一次' : '开始练习';
  const detail = last
    ? last.hint
      ? last.support === 'solution'
        ? '这次对照过答案，换一道题独立验证。'
        : '这次使用了提示。下一次先独立试试。'
      : last.correct
        ? '这条记录只反映这道题。下一次可以换个情境再试。'
        : '先回听当时的讲解，看看遗漏了哪条前提。'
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
        <button onClick={() => (best ? cardInfo(l, best) : link())}>
          <span className={tested ? 'complete' : ''}>
            <BrainCircuit size={16} />
          </span>
          <span>
            <b>{best ? '验证题 · ' + (attempts.length + self.length) + ' 次练习' : '未关联验证题'}</b>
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
            <button className="link small-text" onClick={link}>
              再关联
            </button>
          )}
        </div>
        <Btn
          small
          tone="soft"
          icon={best ? BrainCircuit : Link2}
          onClick={() => (best ? practice(l, best) : link())}
        >
          {label}
        </Btn>
      </div>
    </div>
  );
}
function related({ l, n, cards }: Gap) {
  sheet(
    '与这条疑问关联的练习',
    <div className="stack">
      {cards.map((c) => (
        <div key={c.id} className="between">
          <Row
            title={c.question}
            sub={c.archived ? '已移出队列' : '查看复习卡与答题记录'}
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
    </div>,
  );
}
