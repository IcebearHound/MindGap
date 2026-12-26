import { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CircleCheck,
  FileUp,
  Mic,
  Network,
  NotebookPen,
  Play,
  Plus,
  Sparkles,
  Sunrise,
} from 'lucide-react';
import { useData } from '../core/vault.ts';
import { current, type Lesson } from '../core/model.ts';
import { go } from '../core/navigation.ts';
import { openLesson, openMap } from '../core/open.ts';
import { clock, dateLabel, excerpt, relativeDay, today, onDay } from '../core/time.ts';
import { defaultDeck, dueCards } from '../core/practice.ts';
import { dailyFacts, digest } from '../core/digest.ts';
import { usePlayer } from '../core/media.ts';
import { proposals, ReviewList } from './Practice.tsx';
import { LectureRow } from './Library.tsx';
import { WeekStrip, EventList, editEvent } from './Planner.tsx';
import { noteEditor, showNote } from '../ui/Notes.tsx';
import { ask } from '../ui/Chat.tsx';
import { quickStart, importCourse, newClass } from '../ui/Resources.tsx';
import { Btn, PageHeader, Section, More, Empty } from '../ui/common.tsx';
import { ReadingArt } from '../ui/icons.tsx';
import '../styles/today.css';

function Cover({ l }: { l?: Lesson }) {
  const busy = usePlayer((p) => p.recording !== 'off');
  const pos = l?.slides[l.page];
  return (
    <section className="continue-cover">
      <ReadingArt />
      {l && pos ? (
        <div className="cover-body">
          <div className="cover-by">
            <span>{busy ? '正在记课' : '上次学到'}</span>
            <i />
            <span className="cut">{l.course}</span>
            {l.sample && <small>示例</small>}
          </div>
          <button type="button" className="cover-title" onClick={() => openLesson(l)}>
            <h2 className="clamp">{l.title}</h2>
          </button>
          <button type="button" className="last-known" title={pos.title} onClick={() => openLesson(l)}>
            <strong>P{l.page + 1}</strong>
            <span className="cut">{pos.title}</span>
          </button>
          {!busy && (
            <button
              className="cover-meter"
              aria-label={'从第 ' + (l.page + 1) + ' 页继续'}
              onClick={() => openLesson(l)}
            >
              <span>
                <i
                  style={{
                    width: (l.audio ? l.pos / l.duration : (l.page + 1) / l.slides.length) * 100 + '%',
                  }}
                />
              </span>
              <small>
                {l.audio
                  ? clock(l.pos) + ' / ' + clock(l.duration)
                  : l.page + 1 + ' / ' + l.slides.length + ' 页'}
              </small>
            </button>
          )}
          <div className="actions">
            <Btn
              icon={busy ? Mic : l.audio ? Play : BookOpen}
              tone="accent"
              onClick={() => openLesson(l, { node: l.audio && !busy ? 'autoplay' : undefined })}
            >
              {busy ? '回到课堂' : l.audio ? '继续回放' : '继续学习'}
            </Btn>
            {!busy && (
              <Btn icon={BookOpen} tone="glass" onClick={() => openLesson(l, { study: true })}>
                闭卷复习
              </Btn>
            )}
          </div>
        </div>
      ) : (
        <div className="cover-body start-here">
          <div className="cover-by">我的课堂</div>
          <h2>开始第一节课</h2>
          <p>带上课件，或只用一支麦克风。</p>
          <div className="actions">
            <Btn tone="accent" icon={FileUp} onClick={() => importCourse()}>
              导入课件
            </Btn>
            <Btn tone="glass" icon={Plus} onClick={() => newClass()}>
              新建课堂
            </Btn>
          </div>
        </div>
      )}
    </section>
  );
}
function Shortcuts({ l }: { l?: Lesson }) {
  const tools = [
    { icon: FileUp, title: '导入课件', tone: 'sky', fn: () => importCourse() },
    { icon: NotebookPen, title: '记一笔', tone: 'jade', fn: () => (l ? noteEditor(l) : newClass()) },
    { icon: Sparkles, title: 'AI 讲解', tone: 'iris', fn: () => (l ? ask(l, l.page) : quickStart()) },
    { icon: Network, title: '对话地图', tone: 'peach', fn: () => (l ? openMap(l.id) : go('map')) },
  ];
  return (
    <div className="home-tools">
      {tools.map((x) => (
        <button key={x.title} type="button" className={'tone-' + x.tone} onClick={x.fn}>
          <span>
            <x.icon size={20} />
          </span>
          {x.title}
        </button>
      ))}
    </div>
  );
}
function DayStory({ today: date }: { today: string }) {
  const w = useData(),
    facts = dailyFacts(w, date);
  const result = w.journals.find((j) => j.day === date) || digest(w, date);
  const empty = !facts.attempts.length && !facts.questions.length && !facts.notes.length;
  const issue =
    facts.issues[0] ??
    (defaultDeck(w.lessons) === '示例卡'
      ? w.lessons.flatMap((l) =>
          l.notes.filter((n) => n.type === 'question' && n.sample && !n.solved).map((n) => ({ l, n })),
        )[0]
      : undefined);
  return (
    <section className="day-story surface pad">
      <Section title="学习日报" icon={Sunrise}>
        <More onClick={() => go('digest')}>查看日报</More>
      </Section>
      <div className="story-rule" />
      <button type="button" onClick={() => go('digest')} className="story-main">
        <b className="clamp">{empty && issue?.n.sample ? '从这个问题开始复盘' : result.title}</b>
        <span className="clamp">{empty && issue?.n.sample ? '示例 · ' + issue.n.text : result.text}</span>
      </button>
      {empty && issue ? (
        <button className="link story-link" onClick={() => showNote(issue.l, issue.n.id)}>
          查看问题
          <ArrowRight size={15} />
        </button>
      ) : (
        <button className="link story-link" onClick={() => go('digest')}>
          {empty ? '了解日报' : '查看今日记录'}
          <ArrowRight size={15} />
        </button>
      )}
    </section>
  );
}
export default function Today() {
  const w = useData(),
    date = today();
  const [selected, setDay] = useState(date);
  const l = (w.pending ? w.lessons.find((l) => l.id === w.pending?.lesson) : null) ?? current(w);
  const due = dueCards(w.lessons, date);
  const recent = w.lessons
    .filter((x) => x.id !== l?.id)
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 3);
  const events = onDay(w.events, selected);
  return (
    <div className="page today">
      <PageHeader
        title={
          <span className="today-title">
            今日学习<span>{dateLabel(date, true)}</span>
          </span>
        }
      >
        <Btn tone="accent" icon={Mic} onClick={quickStart}>
          {w.pending ? '返回录音' : '开始记课'}
        </Btn>
      </PageHeader>
      <div className="today-grid">
        <div className="today-l">
          <Cover l={l} />
          <Shortcuts l={l} />
          <section className="surface pad today-review">
            <Section title="待复习" count={due.length}>
              <More onClick={() => go('review')}>全部复习</More>
            </Section>
            {due.length ? (
              <ReviewList limit={3} />
            ) : l && !l.sample && !w.lessons.some((x) => x.cards.some((c) => !c.sample)) ? (
              <Empty
                title="还没有自己的复习卡"
                icon={BookOpen}
                detail={'从「' + excerpt(l.title, 30) + '」里挑一道题。'}
              >
                <Btn small onClick={() => proposals(l)}>
                  从课件出题
                </Btn>
              </Empty>
            ) : (
              <Empty title="今天的复习已清空" icon={CircleCheck} detail="下次到期的卡片会自动出现在这里。">
                {l && (
                  <Btn small onClick={() => openLesson(l, { study: true })}>
                    {l.sample ? '回忆一页示例课' : '回忆一页课件'}
                  </Btn>
                )}
              </Empty>
            )}
          </section>
          {recent.length > 0 && (
            <section className="surface pad today-recent">
              <Section title="最近课堂">
                <More onClick={() => go('library')}>课程资料</More>
              </Section>
              {recent.map((item) => (
                <LectureRow key={item.id} l={item} compact />
              ))}
            </section>
          )}
        </div>
        <div className="today-r">
          <section className="surface pad today-agenda">
            <Section title={selected === date ? '今日日程' : relativeDay(selected) + '日程'}>
              <More onClick={() => go({ screen: 'schedule', day: selected })}>日程表</More>
            </Section>
            <WeekStrip day={selected} select={setDay} events={w.events} />
            <EventList day={selected} limit={4} />
            {events.length > 0 && (
              <div className="today-agenda-foot">
                <button type="button" onClick={() => editEvent({ date: selected })}>
                  <Plus size={16} />
                  添加日程
                </button>
                {events.length > 4 && (
                  <More onClick={() => go({ screen: 'schedule', day: selected })}>
                    还有 {events.length - 4} 项
                  </More>
                )}
              </div>
            )}
          </section>
          <DayStory today={date} />
        </div>
      </div>
    </div>
  );
}
