import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  CalendarDays,
  Camera,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Expand,
  MessageCircle,
  BookOpen,
  Plus,
  Check,
  CircleCheck,
  Play,
  ArrowUpRight,
  ChartNoAxesColumn,
  Layers3,
  ListChecks,
  Undo2,
} from 'lucide-react';
import { type Activity, type Lesson, type Note, typeTone, noteLabels } from '../core/model.ts';
import { explainNote, Photo, showNote, showPhoto } from '../ui/Notes.tsx';
import { MomentLink } from '../moment/Moment.tsx';
import { pageOf } from '../core/timeline.ts';
import {
  dateLabel,
  excerpt,
  eventEnd,
  eventStart,
  clock,
  relativeDay,
  weekdays,
  asDate,
} from '../core/time.ts';
import { go, toast, work } from '../core/navigation.ts';
import { openLesson } from '../core/open.ts';
import { update } from '../core/vault.ts';
import { Btn, CourseIcon } from '../ui/common.tsx';
import { importCourse } from '../ui/Resources.tsx';

import { editEvent, eventInfo } from '../screens/Planner.tsx';
import { practice, proposals } from '../screens/Practice.tsx';
import { support } from '../journal/evidence.ts';
import { showHistory } from '../journal/Records.tsx';
import { waveform } from '../ui/waveform.ts';
import { type Daily } from './plan.ts';

export function Panel({
  icon,
  title,
  action,
  children,
  name,
}: {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  name: string;
}) {
  return (
    <section className={'brief-panel panel-' + name} aria-label={title}>
      <header>
        <h2>
          {icon}
          {title}
        </h2>
        {action}
      </header>
      {children}
    </section>
  );
}
function PlusAction({ label, action }: { label: string; action: () => void }) {
  return (
    <button className="brief-more" onClick={action}>
      <Plus size={15} />
      {label}
    </button>
  );
}
function create(d: Daily, kind: Activity['kind']) {
  const l = d.lessons.length === 1 ? d.selected : undefined;
  editEvent({
    date: d.from,
    kind,
    ...(l ? { lesson: l.id, course: l.course } : {}),
    ...(kind === '作业' ? { time: '20:00', end: '21:00' } : {}),
  });
}
export function Agenda({ d, now }: { d: Daily; now: number }) {
  const [limit, more] = useState(4);
  const next = d.next;
  const ordered =
    next && d.agenda.indexOf(next) >= limit ? [next, ...d.agenda.filter((e) => e !== next)] : d.agenda;
  return (
    <Panel
      title="学习日程"
      name="agenda"
      icon={<CalendarDays />}
      action={<PlusAction label="添加日程" action={() => create(d, '课程')} />}
    >
      <div className="brief-times">
        {ordered.slice(0, limit).map((e) => {
          const past = eventEnd(e) <= now;
          return (
            <button
              className={'brief-event tone-' + typeTone[e.kind] + (e.completed || past ? ' muted-event' : '')}
              key={e.id}
              onClick={() => eventInfo(e.id)}
            >
              <span>
                {(d.to !== d.from || d.from !== e.date) && <small>{dateLabel(e.date)}</small>}
                <b>{e.time}</b>
                <small>
                  {e.endDate && e.endDate !== e.date ? dateLabel(e.endDate) + ' ' : ''}
                  {e.end}
                </small>
              </span>
              <i />
              <span className="brief-copy">
                <b className="cut">{e.title}</b>
                <small className="cut">
                  {e.location || e.kind}
                  {e.sample ? ' · 示例' : ''}
                </small>
              </span>
              {e.completed ? (
                <CircleCheck size={17} className="good" aria-label="已完成" />
              ) : e === next ? (
                <small className="brand-ink">{eventStart(e) <= now ? '进行中' : '下一项'}</small>
              ) : (
                <ChevronRight size={16} className="dim" />
              )}
            </button>
          );
        })}
      </div>
      {!d.agenda.length && <p className="brief-empty">这段时间没有安排。</p>}
      {ordered.length > limit && (
        <button className="brief-more" onClick={() => more(limit + 8)}>
          还有 {ordered.length - limit} 项<ChevronRight size={14} />
        </button>
      )}
      <button className="brief-foot" onClick={() => go({ screen: 'schedule', day: d.from })}>
        {dateLabel(d.from, true)}
        {d.from !== d.to ? ' – ' + dateLabel(d.to) : ''}
        <span />
        日程表
        <ArrowUpRight size={15} />
      </button>
    </Panel>
  );
}

function mark(e: Activity) {
  work(() => {
    update((w) => {
      const item = w.events.find((x) => x.id === e.id);
      if (!item || item.completed !== e.completed) throw Error('日程已更新，请重新查看。');
      item.completed = !e.completed;
    });
    toast(e.completed ? '已移回待办' : '已标记完成', 'ok', {
      label: '撤销',
      fn: () =>
        work(() =>
          update((w) => {
            const item = w.events.find((x) => x.id === e.id);
            if (item && item.completed === !e.completed) item.completed = e.completed;
          }),
        ),
    });
  });
}
export function Homework({ d, now }: { d: Daily; now: number }) {
  const [limit, more] = useState(4);
  return (
    <Panel
      title="作业"
      name="homework"
      icon={<ListChecks />}
      action={<PlusAction label="添加作业" action={() => create(d, '作业')} />}
    >
      {d.homework.slice(0, limit).map((e) => (
        <div key={e.id} className={'brief-task' + (e.completed ? ' finished' : '')}>
          <button
            role="checkbox"
            aria-checked={!!e.completed}
            aria-label={(e.completed ? '移回待办：' : '标记完成：') + e.title}
            onClick={() => mark(e)}
          >
            <span>{e.completed && <Check size={15} />}</span>
          </button>
          <button onClick={() => eventInfo(e.id)}>
            <span className="brief-copy">
              <b className="clamp">{e.title}</b>
              <small className="cut">
                {e.sample && '示例 · '}
                {e.course && e.course + ' · '}
                <span className={!e.completed && eventEnd(e) < now ? 'bad' : ''}>
                  {e.completed ? '已完成' : eventEnd(e) < now ? '已逾期 · ' : ''}
                  {!e.completed && relativeDay(e.endDate || e.date) + ' ' + e.end + ' 截止'}
                </span>
              </small>
            </span>
            <ChevronRight size={16} className="dim" />
          </button>
        </div>
      ))}
      {d.homework.length > limit && (
        <button className="brief-more" onClick={() => more(limit + 8)}>
          再看 {d.homework.length - limit} 项
        </button>
      )}
      {!d.homework.length && (
        <div className="brief-empty">
          <CircleCheck size={18} />
          没有待交作业
        </div>
      )}
    </Panel>
  );
}

// A playable voice message uses the recording's real peaks and playhead.
export function Resume({ l, explain }: { l: Lesson; explain: () => void }) {
  const audio = !!l.audio && l.duration > 0;
  const wave = audio && waveform(l.peaks, 56);
  const progress = Math.max(0, Math.min(1, audio ? l.pos / l.duration : (l.page + 1) / l.slides.length));
  return (
    <section className="brief-panel panel-resume" aria-label="继续上次课堂">
      <button
        className="msg-play"
        onClick={() => openLesson(l, audio ? { node: 'autoplay' } : {})}
        aria-label={(audio ? '继续回放：' : '回到课堂：') + l.title}
      >
        <span className="msg-play-glyph">
          {audio ? <Play size={19} fill="currentColor" /> : <BookOpen size={20} />}
        </span>
        <span className="msg-track">
          <b className="cut">{l.title}</b>
          {wave ? (
            <svg
              viewBox="0 0 224 32"
              preserveAspectRatio="none"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.25"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d={wave} opacity={0.28} />
              <path d={wave} style={{ clipPath: 'inset(0 ' + (1 - progress) * 100 + '% 0 0)' }} />
            </svg>
          ) : (
            <span className="msg-progress">
              <i style={{ width: progress * 100 + '%' }} />
            </span>
          )}
        </span>
        <small>{audio ? clock(l.pos) : 'P' + (l.page + 1)}</small>
      </button>
      <div>
        <button className="cut" onClick={() => openLesson(l)}>
          {l.sample ? '示例 · ' : ''}
          {l.course || l.title} · 第 {l.page + 1} 页
        </button>
        <button className="brief-more" onClick={explain}>
          讲解本页
          <ChevronRight size={14} />
        </button>
      </div>
    </section>
  );
}

function PhotoReadout({ l, n }: { l: Lesson; n: Note }) {
  const area = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    area.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  if (!n.file) return null;
  return (
    <div className="brief-photo-read" ref={area}>
      <button
        type="button"
        className="brief-photo-view"
        aria-label={n.board ? '放大板面' : '放大照片'}
        onClick={() => showPhoto(n.file!, n.text, n.board)}
      >
        <Photo id={n.file} board={n.board} alt={n.text} />
        <Expand size={16} />
      </button>
      <MomentLink l={l} n={n} transcript />
      {(n.ocr?.trim() || (n.text.trim() && n.text !== noteLabels.photo)) && (
        <button type="button" className="brief-more" onClick={() => explainNote(l, n)}>
          <MessageCircle size={15} />
          结合课件讲解
        </button>
      )}
    </div>
  );
}

export function BoardNotes({ d }: { d: Daily }) {
  const [focus, toggle] = useState<string>();
  const photos = d.photos ?? [];
  const [limit, more] = useState(3);
  if (!photos.length) return null;
  return (
    <Panel name="photos" title="板书与课堂照片" icon={<Camera />}>
      {photos.slice(0, limit).map(({ l, n, hit }) => {
        const page = pageOf(l, n);
        const title = n.text.trim();
        const ocr = n.ocr?.trim();
        const label = title && title !== noteLabels.photo ? title : ocr || title || noteLabels.photo;
        const key = l.id + ':' + n.id;
        const expanded = key === focus;
        return (
          <div className="brief-photo" key={key}>
            <button type="button" onClick={() => showNote(l, n.id)}>
              <span className="brief-copy">
                <small className="cut">
                  {relativeDay(n.created)}存入 · {hit && hit.kind + ' · '}
                  {l.title}
                </small>
                {hit ? (
                  <b>
                    {hit.before}
                    <mark>{hit.matched}</mark>
                    {hit.after}
                  </b>
                ) : (
                  <>
                    <b>{excerpt(label, 52)}</b>
                    {ocr && label !== ocr && <small className="cut">{excerpt(ocr, 48)}</small>}
                  </>
                )}
              </span>
              <ChevronRight size={17} className="dim" />
            </button>
            <div className="brief-photo-links">
              <button
                type="button"
                className="brief-more"
                onClick={() => openLesson(l, { page, time: n.time, node: l.audio ? 'autoplay' : undefined })}
              >
                {l.audio ? <Play size={14} /> : <BookOpen size={15} />}
                {l.audio ? '回听' : '回到'} P{page + 1}
                {l.audio || l.cues.length ? ' · ' + clock(n.time) : ''}
              </button>
              <button
                type="button"
                className="brief-more"
                aria-expanded={expanded}
                onClick={() => toggle(expanded ? undefined : key)}
              >
                {expanded ? '收起' : '看图'}
                {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
            </div>
            {expanded && <PhotoReadout l={l} n={n} />}
          </div>
        );
      })}
      {limit < photos.length && (
        <button className="brief-foot" onClick={() => more(limit + 6)}>
          再看几张
          <ChevronRight size={16} />
        </button>
      )}
    </Panel>
  );
}

export function Classes({ d }: { d: Daily }) {
  const [limit, more] = useState(3);
  const { selected: l } = d;
  return (
    <Panel
      title="最近课堂"
      name="classes"
      icon={<BookOpen />}
      action={
        <button className="brief-more" onClick={() => go('library')}>
          课程资料
          <ChevronRight size={14} />
        </button>
      }
    >
      {d.lessons.slice(0, limit).map((x) => (
        <div className="brief-course" key={x.id}>
          <button onClick={() => openLesson(x)}>
            <CourseIcon lesson={x} size={39} />
            <span className="brief-copy">
              <b className="cut">{x.title}</b>
              <small className="cut">
                {x.sample ? '示例 · ' : ''}
                {x.course} · P{x.page + 1}
                {x.audio ? ' · ' + clock(x.pos) : ''}
              </small>
            </span>
          </button>
          {x.audio ? (
            <button
              className="brief-play"
              aria-label={'继续回放：' + x.title}
              onClick={() => openLesson(x, { node: 'autoplay' })}
            >
              <Play size={15} fill="currentColor" />
            </button>
          ) : (
            <button className="brief-more" onClick={() => openLesson(x, { tab: 'notes' })}>
              笔记
              <ChevronRight size={14} />
            </button>
          )}
        </div>
      ))}
      {!l && (
        <Btn tone="soft" small onClick={() => importCourse()}>
          导入课件
        </Btn>
      )}
      {d.lessons.length > limit && (
        <button className="brief-more" onClick={() => more(limit + 6)}>
          更多课堂
        </button>
      )}
    </Panel>
  );
}

export function Review({ d }: { d: Daily }) {
  const [limit, more] = useState(3);
  const focus = d.focus;
  const cards = focus?.c
    ? [{ l: focus.l, c: focus.c }, ...d.due.filter(({ c }) => c.id !== focus.c?.id)]
    : d.due;
  return (
    <Panel
      name="review"
      title={focus?.c ? '复习建议' : '待复习'}
      icon={<Layers3 />}
      action={
        <button className="brief-more" onClick={() => go('review')}>
          全部复习
          <ChevronRight size={15} />
        </button>
      }
    >
      {cards.slice(0, limit).map(({ l, c }) => (
        <div className="brief-course" key={c.id}>
          <button onClick={() => openLesson(l, { page: c.page, time: c.time })}>
            <CourseIcon lesson={l} size={38} />
            <span className="brief-copy">
              <b className="clamp">{c.question}</b>
              <small className="cut">
                {c.sample ? '示例卡 · ' : ''}
                {focus?.c === c && c.due > d.day ? '提前加练 · ' : ''}
                {l.course || l.title} · P{c.page + 1}
              </small>
            </span>
          </button>
          <Btn small tone="soft" aria-label={'练习：' + c.question} onClick={() => practice(l, c)}>
            练习
          </Btn>
        </div>
      ))}
      {cards.length > limit && (
        <button className="brief-more" onClick={() => more(limit + 5)}>
          还有 {cards.length - limit} 张
        </button>
      )}
      {!cards.length && (
        <div className="brief-empty">
          今天没有到期的卡片。
          {d.selected && (
            <button className="link" onClick={() => proposals(d.selected!)}>
              从课件出题
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}
function revisit(l: Lesson, id: string, page: number) {
  const card = l.cards.find((c) => c.id === id && !c.archived);
  if (card) practice(l, card);
  else openLesson(l, { page });
}
export function Mastery({ d }: { d: Daily }) {
  const total = d.objective.length;
  const top = Math.max(1, ...d.days.map((x) => x.attempts.length));
  const samples = d.answers.filter((x) => x.sample).length;
  return (
    <Panel
      title="掌握情况"
      icon={<ChartNoAxesColumn />}
      name="mastery"
      action={
        <button className="brief-more" onClick={() => go('digest')}>
          学习记录
          <ChevronRight size={14} />
        </button>
      }
    >
      {d.answers.length ? (
        <>
          <div className="brief-score">
            <b>
              {d.independent.length} <span>/ {total}</span>
            </b>
            <small>近七天独立答对 / 客观作答</small>
          </div>
          <div className="brief-bars">
            {d.days.map((x) => (
              <button
                key={x.day}
                disabled={!x.attempts.length}
                aria-label={
                  dateLabel(x.day) +
                  '，练习 ' +
                  x.attempts.length +
                  ' 次，独立答对 ' +
                  x.independent.length +
                  ' 次'
                }
                onClick={() => showHistory([x])}
              >
                <span>
                  <i style={{ height: (x.attempts.length * 100) / top + '%' }} />
                  <i style={{ height: (x.independent.length * 100) / top + '%' }} />
                </span>
                <small>{x.day === d.day ? '今天' : weekdays[(asDate(x.day).getDay() + 6) % 7]}</small>
              </button>
            ))}
          </div>
          <button className="brief-legend" onClick={() => showHistory(d.days)}>
            <span>练习 {d.answers.length}</span>
            <span>独立答对 {d.independent.length}</span>
            <ChevronRight size={14} />
          </button>
          <p className="brief-note">
            用过辅助 {d.assisted} 次 · 自评 {d.answers.length - total} 次
            {samples ? ' · 含示例卡练习 ' + samples + ' 次' : ''}
          </p>
          {d.weak.slice(0, 2).map(({ l, a }) => (
            <button key={a.id} className="brief-weak" onClick={() => revisit(l, a.card, a.page)}>
              <span className="brief-copy">
                <small>
                  {support(a) ? '借助过提示或答案' : '上次答错'} · {l.course || l.title}
                </small>
                <b className="cut">{a.question}</b>
              </span>
              <Undo2 size={16} />
            </button>
          ))}
          {d.strong.slice(0, 2 - Math.min(2, d.weak.length)).map(({ l, a }) => (
            <button key={a.id} className="brief-weak" onClick={() => openLesson(l, { page: a.page })}>
              <span className="brief-copy">
                <small>
                  独立答对 · {l.course || l.title} · P{a.page + 1}
                </small>
                <b className="cut">{a.question}</b>
              </span>
              <ArrowUpRight size={16} />
            </button>
          ))}
        </>
      ) : (
        <div className="brief-empty vertical">
          <b>近七天还没有作答</b>
          <span>做一道题，看看哪些步骤能独立完成。</span>
          {d.due[0] && (
            <Btn small tone="soft" onClick={() => practice(d.due[0].l, d.due[0].c)}>
              {d.due[0].c.sample ? '试做示例题' : '练习第一题'}
            </Btn>
          )}
        </div>
      )}
    </Panel>
  );
}
