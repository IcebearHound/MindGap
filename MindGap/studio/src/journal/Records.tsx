import { useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  ChevronRight,
  MessageCircle,
  NotebookPen,
  RotateCcw,
  Target,
} from 'lucide-react';
import { recordName } from '../core/digest.ts';
import type { Journal, Source } from '../core/model.ts';
import { clock, dateLabel, excerpt, dayOf, asDate, weekdays } from '../core/time.ts';
import { sheet } from '../core/navigation.ts';
import { data } from '../core/vault.ts';
import { openLesson, openSource } from '../core/open.ts';
import { Badge, Btn, Callout, More, Row, Section, Segments } from '../ui/common.tsx';
import { showTurn } from '../ui/Chat.tsx';
import { showNote } from '../ui/Notes.tsx';
import { practice } from '../screens/Practice.tsx';
import { eventInfo } from '../screens/Planner.tsx';
import {
  courseLabel,
  evidenceText,
  resultLabel,
  support,
  passed,
  activity,
  totals,
  type Answer,
  type DayRecord,
} from './evidence.ts';
import { nextStep, when } from './step.ts';

function showAnswer(item: Answer) {
  const { l, a, prior, form } = item;
  const card = l.cards.find((c) => c.id === a.card && !c.archived);
  sheet(
    '这次练习',
    <div className="stack digest-record">
      <div className="row wrap">
        <Badge tone={l.tone}>{resultLabel(item)}</Badge>
        <span className="sub small-text">{a.day}</span>
      </div>
      <h3>{a.question}</h3>
      {a.prompt && (
        <div className="box">
          <b>当时的回答</b>
          <p className="pre">{a.prompt}</p>
        </div>
      )}
      {prior && (
        <div className="digest-contrast">
          <small>
            {form === 'repeat' ? '上次遇到这道题' : '此前同一张卡'} · {dateLabel(prior.day)} ·{' '}
            {resultLabel({ l, a: prior, sample: item.sample })}
          </small>
          <p>{prior.question}</p>
        </div>
      )}
      {a.self ? (
        <Callout>这是自评记录，不计入独立答对。</Callout>
      ) : (
        support(a) && (
          <Callout>
            {support(a) === 'solution' ? '这次对照过答案。' : '这次看过提示。'}这条记录不计入独立答对。
          </Callout>
        )
      )}
      <Row
        icon={BookOpen}
        title={courseLabel(l)}
        sub={'回到 P' + (a.page + 1) + ' 原页'}
        onClick={() => openLesson(l, { page: a.page, time: card?.time })}
      />
      {card && (
        <Btn tone="accent" icon={RotateCcw} onClick={() => practice(l, card)}>
          再练这张卡
        </Btn>
      )}
    </div>,
  );
}

type Category = '课堂笔记' | '提问' | '练习' | '独立答对' | '全部';
type Entry = { key: string; kind: Category; title: string; sub: string; open: () => void; item?: Answer };
function entries(d: DayRecord): Entry[] {
  const all: Entry[] = [];
  for (const item of d.attempts) {
    const { l, a } = item;
    all.push({
      kind: '练习',
      key: a.id,
      title: a.question,
      sub: resultLabel(item) + ' · ' + courseLabel(l) + ' · P' + (a.page + 1),
      item,
      open: () => showAnswer(item),
    });
  }
  for (const { l, n } of d.notes)
    all.push({
      kind: '课堂笔记',
      key: n.id,
      title: n.text || l.title,
      sub: recordName(l, n, d.day) + ' · ' + courseLabel(l) + ' · ' + clock(n.time),
      open: () => showNote(l, n.id),
    });
  for (const { l, h } of d.questions)
    all.push({
      kind: '提问',
      key: h.id,
      title: h.question,
      sub: '提问 · ' + courseLabel(l) + ' · P' + (h.page + 1),
      open: () => showTurn(l, h.id),
    });
  return all;
}

function EntryRows({ list }: { list: Entry[] }) {
  return (
    <>
      {list.map((r) => (
        <Row
          key={r.key}
          icon={r.kind === '练习' ? RotateCcw : r.kind === '提问' ? MessageCircle : NotebookPen}
          title={<span className="clamp">{r.title}</span>}
          sub={r.sub}
          onClick={r.open}
        />
      ))}
    </>
  );
}

function History({ days, category }: { days: DayRecord[]; category: Category }) {
  const [limit, more] = useState(45);
  const [filter, select] = useState('全部');
  const records = days
    .slice()
    .reverse()
    .flatMap((d) =>
      entries(d).map((item) => ({
        ...item,
        sub: (days.length > 1 ? dateLabel(d.day) + ' · ' : '') + item.sub,
      })),
    );
  const matches = records.filter((item) =>
    category === '独立答对'
      ? item.item && passed(item.item.a)
      : category === '全部' || item.kind === category,
  );
  const assisted = (r: Entry) => r.item && support(r.item.a);
  const cross = (r: Entry) => r.item?.form === 'cross' && passed(r.item.a);
  const filters = [
    '全部',
    ...(matches.some(assisted) ? ['辅助作答'] : []),
    ...(matches.some(cross) ? ['跨日答对'] : []),
  ];
  const list =
    filter === '辅助作答'
      ? matches.filter(assisted)
      : filter === '跨日答对'
        ? matches.filter(cross)
        : matches;
  return (
    <div className="digest-record">
      {matches.some((s) => s.item) && (
        <Callout>
          独立答对只算无提示、未对照答案的客观题。相同卡片中，重复题干算原题；此前做过这张卡且题干首次出现，按是否隔天区分变式。
        </Callout>
      )}
      {filters.length > 1 && <Segments options={filters} value={filter} label="筛选记录" onChange={select} />}
      <EntryRows list={list.slice(0, limit)} />
      {list.length > limit && <Btn onClick={() => more(limit + 45)}>显示更多</Btn>}
    </div>
  );
}

export function showHistory(days: DayRecord[], category: Category = '全部') {
  const name = category === '全部' ? (days.length > 1 ? '近七天的记录' : '当天记录') : category;
  sheet(name, <History days={days} category={category} />);
}

function SavedRow({ s }: { s: Source }) {
  const l = data().lessons.find((x) => x.id === s.lesson);
  const sub = (l?.sample && !s.label.includes('示例课') ? '示例课 · ' : '') + s.label + ' · P' + (s.page + 1);
  const title = <span className="clamp">{s.quote || s.label}</span>;
  if (!l || !l.slides[s.page])
    return (
      <div className="digest-missing">
        {title}
        <small>{sub} · 原页已不在资料库</small>
      </div>
    );
  return (
    <Row
      icon={s.kind === '笔记' ? NotebookPen : BookOpen}
      title={title}
      sub={sub}
      onClick={() => openSource(s)}
    />
  );
}

export function Sources({ record, archive }: { record: DayRecord; archive?: Journal }) {
  if (archive) {
    if (!archive.items.length) return null;
    return (
      <section className="surface pad digest-sources">
        <Section title="归档摘录" count={archive.items.length} />
        {archive.items.map((s, i) => (
          <SavedRow key={i} s={s} />
        ))}
      </section>
    );
  }
  const list = entries(record);
  if (!list.length) return null;
  return (
    <section className="surface pad digest-sources">
      <Section title="回到课堂" count={list.length}>
        {list.length > 5 && <More onClick={() => showHistory([record])}>全部记录</More>}
      </Section>
      <EntryRows list={list.slice(0, 5)} />
    </section>
  );
}

export function WeekReview({
  days,
  selected,
  choose,
}: {
  days: DayRecord[];
  selected: string;
  choose: (d: string) => void;
}) {
  const c = totals(days);
  if (!activity(c)) return null;
  const max = Math.max(...days.map((d) => activity(d.counts)));
  return (
    <section className="surface pad digest-week">
      <Section title="近七天" icon={CalendarDays}>
        <More onClick={() => showHistory(days)}>查看记录</More>
      </Section>
      <div className="digest-strip" role="group" aria-label="近七天实时学习记录">
        {days.map((d, i) => {
          const n = activity(d.counts);
          const date = asDate(d.day);
          const label = dateLabel(d.day, true) + ' · ' + n + ' 条记录';
          return (
            <button
              type="button"
              aria-pressed={selected === d.day}
              aria-label={label}
              key={d.day}
              title={label}
              onClick={() => choose(d.day)}
            >
              <b>{n || '·'}</b>
              <span className="digest-bar">
                <i style={{ height: n ? Math.max(8, Math.round((100 * n) / max)) + '%' : '0%' }} />
              </span>
              <span>{i === 6 ? '今' : weekdays[(date.getDay() + 6) % 7]}</span>
            </button>
          );
        })}
      </div>
      <small>
        实时 · 笔记 {c.notes} · 提问 {c.questions} · 练习 {c.attempts}
      </small>
      {c.attempts > 0 && (
        <p>
          {evidenceText(
            c,
            days.flatMap((d) => d.attempts),
          )}
        </p>
      )}
    </section>
  );
}

export function TodayStep({ days }: { days: DayRecord[] }) {
  const now = new Date();
  const step = nextStep(data(), days, now);
  if (!step) return null;
  const { event } = step;
  const label =
    step.kind === 'practice'
      ? '开始练习'
      : step.kind === 'note'
        ? step.revised
          ? '查看订正'
          : '查看笔记'
        : step.kind === 'page'
          ? '回到课堂'
          : '查看日程';
  function act() {
    if (!step) return;
    if (step.kind === 'practice') practice(step.l, step.c);
    else if (step.kind === 'note') showNote(step.l, step.n.id);
    else if (step.kind === 'page') openLesson(step.l, { page: step.page });
    else eventInfo(step.event.id);
  }
  return (
    <section className="surface pad digest-next">
      <Section title="今天的一步" icon={Target}>
        <small>实时</small>
      </Section>
      <small className="cut">
        {step.kind === 'practice' && step.c.sample && '示例卡 · '}
        {step.kind === 'event' ? when(step.event, dayOf(now)) : courseLabel(step.l)}
      </small>
      <h3 className="clamp">{excerpt(step.title, 160)}</h3>
      <p>{step.why}</p>
      {event && step.kind !== 'event' && (
        <button className="digest-when" onClick={() => eventInfo(event.id)}>
          <CalendarDays size={15} />
          <span className="cut">
            {when(event, dayOf(now))}
            {' · ' + event.title}
          </span>
          <ChevronRight size={14} />
        </button>
      )}
      <Btn tone="soft" small onClick={act}>
        {label}
        <ChevronRight size={15} />
      </Btn>
    </section>
  );
}
