import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CircleCheck,
  CalendarDays,
  FileUp,
  Flag,
  Headphones,
  Mic,
  Network,
  NotebookPen,
  Play,
  Plus,
  MessagesSquare,
  Sunrise,
} from 'lucide-react';
import { useData } from '../core/vault.ts';
import { questionContext, resumeQuestion } from '../core/gaps.ts';
import { current, courseLabel, type Lesson } from '../core/model.ts';
import { useLessonAudio } from '../pwa/status.ts';
import { go } from '../core/navigation.ts';
import { openLesson, openMap } from '../core/open.ts';
import { clock, dateLabel, excerpt, relativeDay, today, onDay } from '../core/time.ts';
import { defaultDeck, dueCards } from '../core/practice.ts';
import { dailyFacts, digest } from '../core/digest.ts';
import { usePlayer } from '../core/media.ts';
import { proposals, ReviewList } from './Practice.tsx';
import { LectureRow } from './Library.tsx';
import { MigrationNotice } from './Transfer.tsx';
import { WeekStrip, EventList, editEvent } from './Planner.tsx';
import { noteEditor, showNote } from '../ui/Notes.tsx';
import { ask } from '../ui/Chat.tsx';
import { quickStart, importCourse, newClass } from '../ui/Resources.tsx';
import { Btn, PageHeader, Section, More, Empty } from '../ui/common.tsx';
import { waveform } from '../ui/waveform.ts';
import { Orbit } from '../brief/Orbit.tsx';
import { ReadingArt } from '../ui/icons.tsx';
import { usePhoneLayout } from '../ui/viewport.ts';
import { rewind } from '../rewind/open.tsx';
import { nextSession } from '../rewind/session.ts';
import { exampleQuestion, Invitation, untouched } from '../voice/intro.tsx';
import '../styles/today.css';

function ResumeMeter({ l }: { l: Lesson }) {
  const track = useLessonAudio(l) && l.duration > 0;
  const wave = useMemo(() => (track ? waveform(l.peaks, 52) : ''), [track, l.peaks]);
  const played = Math.min(1, track ? l.pos / l.duration : (l.page + 1) / l.slides.length);
  return (
    <button
      className="cover-meter"
      aria-label={'从第 ' + (l.page + 1) + ' 页继续'}
      onClick={() => openLesson(l)}
    >
      {wave ? (
        <svg
          viewBox="0 0 208 32"
          preserveAspectRatio="none"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.35"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d={wave} opacity=".28" />
          <path d={wave} style={{ clipPath: 'inset(0 ' + (1 - played) * 100 + '% 0 0)' }} />
        </svg>
      ) : (
        <span>
          <i style={{ width: played * 100 + '%' }} />
        </span>
      )}
      <small>
        {track ? clock(l.pos) + ' / ' + clock(l.duration) : l.page + 1 + ' / ' + l.slides.length + ' 页'}
      </small>
    </button>
  );
}

function Cover({ l }: { l?: Lesson }) {
  const busy = usePlayer((p) => p.recording !== 'off');
  const canPlay = useLessonAudio(l);
  const pos = l?.slides[l.page];
  const { lessons } = useData();
  const session = useMemo(() => nextSession(lessons), [lessons]);
  const trial = !busy && l && untouched(lessons) ? exampleQuestion(l) : undefined;
  const gap = useMemo(() => {
    if (busy || !l) return;
    const latest = resumeQuestion(l);
    return latest && { ...latest, ...questionContext(l, latest) };
  }, [l, busy]);
  return (
    <section className={'continue-cover' + (gap || trial ? ' has-question' : '')}>
      <div className="cover-figure">
        <ReadingArt />
        {!busy && !!session.count && (
          <button
            type="button"
            className="cover-rewind"
            aria-label={
              session.sample ? '疑问复盘 · 试一处示例' : '疑问复盘 · ' + session.count + ' 处待解决'
            }
            onClick={() => rewind(session.sample, l && gap ? { lesson: l.id, note: gap.note.id } : undefined)}
          >
            <Headphones size={17} />
            疑问复盘{!session.sample && <b>{session.count > 99 ? '99+' : session.count}</b>}
            <ArrowRight size={15} />
          </button>
        )}
      </div>
      {l && pos ? (
        <div className="cover-body">
          <div className="cover-by">
            <span>{busy ? '正在记课' : trial ? '示例课堂' : '上次学到'}</span>
            <i />
            <span className="cut">{courseLabel(l) || dateLabel(l.date)}</span>
            {l.sample && !trial && <small>示例</small>}
          </div>
          <button type="button" className="cover-open" onClick={() => openLesson(l)}>
            <h2 className="cover-title clamp">{l.title}</h2>
            {pos.title.trim() !== l.title.trim() && (
              <span className="last-known" title={pos.title}>
                <strong>P{l.page + 1}</strong>
                <span className="cut">{pos.title}</span>
              </span>
            )}
          </button>
          {!busy && <ResumeMeter l={l} />}
          <div className="actions">
            <Btn
              icon={busy ? Mic : canPlay ? Play : BookOpen}
              tone="accent"
              onClick={() => openLesson(l, { node: canPlay && !busy ? 'autoplay' : undefined })}
            >
              {busy ? '回到课堂' : canPlay ? '继续回放' : '继续学习'}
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
          <p>可以先导入课件，也可以直接录音。</p>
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
      {l && trial && !gap && <Invitation l={l} n={trial} />}
      {l && gap && (
        <div className="question-strip">
          <button type="button" className="resume-question" onClick={() => showNote(l, gap.note.id)}>
            <Flag size={16} />
            <b>继续解惑</b>
            <span className="gap-at">P{gap.page + 1}</span>
            <span className="cut">{excerpt(gap.preview, 88)}</span>
            {!gap.listen && <ArrowRight size={16} />}
          </button>
          {gap.listen && canPlay && (
            <button
              type="button"
              className="resume-listen"
              aria-label={'从 ' + clock(gap.note.time) + ' 回听这处疑问'}
              onClick={() => openLesson(l, { page: gap.page, time: gap.note.time, node: 'autoplay' })}
            >
              <Play size={14} fill="currentColor" /> {clock(gap.note.time)}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
function Shortcuts({ l }: { l?: Lesson }) {
  const tools = [
    { icon: FileUp, title: '导入课件', tone: 'sky', fn: () => importCourse() },
    { icon: NotebookPen, title: '记一笔', tone: 'jade', fn: () => (l ? noteEditor(l) : newClass()) },
    { icon: MessagesSquare, title: 'AI 讲解', tone: 'iris', fn: () => (l ? ask(l, l.page) : quickStart()) },
    { icon: Network, title: '对话地图', tone: 'peach', fn: () => (l ? openMap(l.id) : go('map')) },
  ];
  return (
    <div className="home-tools">
      <button type="button" className="tone-iris brief-home" onClick={() => go('brief')}>
        <span>
          <Orbit size={24} />
        </span>
        AI 日报
      </button>
      {tools.map((x) => (
        <button key={x.title} aria-label={x.title} type="button" className={'tone-' + x.tone} onClick={x.fn}>
          <span>
            <x.icon size={20} />
          </span>
          {x.title}
        </button>
      ))}
    </div>
  );
}
function DayStory({ today: date, inline }: { today: string; inline?: boolean }) {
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
      {!inline && (
        <Section title="学习日报" icon={Sunrise}>
          <More onClick={() => go('digest')}>查看日报</More>
        </Section>
      )}
      {!inline && <div className="story-rule" />}
      {inline && (
        <button className="brief-jump" onClick={() => go('brief')}>
          <Orbit size={19} />
          打开 AI 日报
          <ArrowRight size={15} />
        </button>
      )}
      <button type="button" onClick={() => go('digest')} className="story-main">
        <b className="clamp">{empty && issue?.n.sample ? issue.n.text : result.title}</b>
        <span className="clamp">
          {empty && issue?.n.sample ? '示例 · ' + (courseLabel(issue.l) || issue.l.title) : result.text}
        </span>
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
const panels = { plan: '今日日程', review: '待复习', story: '日报' } as const;
type Panel = keyof typeof panels;

export default function Today() {
  const w = useData(),
    date = today();
  const [selected, setDay] = useState(date);
  const phone = usePhoneLayout();
  const [week, setWeek] = useState(false);
  const [chosen, showPanel] = useState<Panel>();
  const l = (w.pending ? w.lessons.find((l) => l.id === w.pending?.lesson) : null) ?? current(w);
  const due = dueCards(w.lessons, date);
  const recent = w.lessons
    .filter((x) => x.id !== l?.id)
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 3);
  const events = onDay(w.events, selected);
  // Give the first saved card a visible place on a phone. Never cover a
  // personal timetable or move a tab the learner explicitly chose.
  const firstVoice =
    phone &&
    events.every((event) => event.sample) &&
    due.slice(0, 3).some(({ l, c }) => c.voice && !c.sample && !l.attempts.some((a) => a.card === c.id));
  const panel = chosen ?? (firstVoice ? 'review' : 'plan');
  const count = phone ? 3 : 4;
  const showWeek = week || selected !== date;
  const weekLabel = selected !== date ? '返回今天' : week ? '收起本周' : '查看本周';
  return (
    <div className="page today">
      {phone ? (
        <h1 className="visually-hidden">今日学习</h1>
      ) : (
        <PageHeader
          title={
            <span className="today-title">
              今日学习<span>{dateLabel(date, true)}</span>
            </span>
          }
        >
          <Btn tone="soft" onClick={() => go('brief')}>
            <Orbit size={18} />
            AI 日报
          </Btn>
          <Btn tone="accent" icon={Mic} onClick={quickStart}>
            {w.pending ? '返回录音' : '开始记课'}
          </Btn>
        </PageHeader>
      )}
      <MigrationNotice home />
      <div className="today-grid">
        <div className="today-l">
          <Cover l={l} />
          <Shortcuts l={l} />
          {phone && (
            <div className="day-tabs" role="group" aria-label="今天的学习">
              {(Object.keys(panels) as Panel[]).map((key) => (
                <button key={key} type="button" aria-pressed={key === panel} onClick={() => showPanel(key)}>
                  {key === 'plan' && selected !== date ? '本周日程' : panels[key]}
                  {key === 'review' && due.length > 0 && <span>{due.length > 99 ? '99+' : due.length}</span>}
                </button>
              ))}
              {panel === 'plan' && (
                <button
                  type="button"
                  className="week-toggle"
                  aria-label={weekLabel}
                  title={weekLabel}
                  aria-expanded={showWeek}
                  onClick={() => {
                    setDay(date);
                    setWeek(!showWeek);
                  }}
                >
                  <CalendarDays size={19} />
                  <b>{selected !== date ? '今天' : week ? '收起' : '本周'}</b>
                </button>
              )}
            </div>
          )}
          {(!phone || panel === 'review') && (
            <section className="surface pad today-review">
              {!phone && (
                <Section title="待复习" count={due.length}>
                  <More onClick={() => go('review')}>全部复习</More>
                </Section>
              )}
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
              {phone && <More onClick={() => go('review')}>全部复习</More>}
            </section>
          )}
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
          {(!phone || panel === 'plan') && (
            <section className="surface pad today-agenda">
              {!phone && (
                <Section title={selected === date ? '今日日程' : relativeDay(selected) + '日程'}>
                  <More onClick={() => go({ screen: 'schedule', day: selected })}>日程表</More>
                </Section>
              )}
              {(!phone || showWeek) && <WeekStrip day={selected} select={setDay} events={w.events} />}
              <EventList day={selected} limit={count} upcoming={selected === date} />
              {(phone || events.length > 0) && (
                <div className="today-agenda-foot">
                  {events.length > 0 && (
                    <button
                      className="add-agenda"
                      type="button"
                      onClick={() => editEvent({ date: selected })}
                    >
                      <Plus size={16} />
                      添加日程
                    </button>
                  )}
                  {(phone || events.length > count) && (
                    <More onClick={() => go({ screen: 'schedule', day: selected })}>
                      {events.length > count ? '还有 ' + (events.length - count) + ' 项' : '日程表'}
                    </More>
                  )}
                </div>
              )}
            </section>
          )}
          {(!phone || panel === 'story') && <DayStory today={date} inline={phone} />}
        </div>
      </div>
    </div>
  );
}
