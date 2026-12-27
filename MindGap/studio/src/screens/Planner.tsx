import { useEffect, useState, useMemo, useRef } from 'react';
import { readIcs, extractNotice } from '../agenda/index.ts';
import { prepareExam } from '../agenda/ExamReview.tsx';
import { TimetableView } from '../agenda/TimetableView.tsx';
import { dayTimes } from '../agenda/timetable.ts';
import { TermFields, reviewTerm } from '../agenda/TermSchedule.tsx';
import { termHint, type Term } from '../agenda/term.ts';
import { canPrepare } from '../agenda/review.ts';
import { newActivities, toTimeScheduler } from '../agenda/transfer.ts';
import { recognizePhoto } from '../perception/index.ts';
import { stopIndex } from '../intelligence/retrieval.ts';
import {
  Camera,
  ScanLine,
  Image as Picture,
  ArrowLeftRight,
  Bell,
  BookOpen,
  Calendar,
  CalendarDays,
  CheckCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  FlaskConical,
  MapPin,
  Plus,
  Repeat2,
  Trash2,
  Upload,
  FileText,
} from 'lucide-react';
import { useData, data, update } from '../core/vault.ts';
import { uid, kinds, titleOf, type Lesson, type Activity, type Card } from '../core/model.ts';
import {
  asDate,
  dateLabel,
  dayOf,
  eventEnd,
  eventStart,
  onDay,
  overlaps,
  relativeDay,
  reviewTime,
  shift,
  sortEvents,
  today,
  week,
  weekdays,
} from '../core/time.ts';
import { schedule } from '../core/engines.ts';
import { nextEvent } from '../core/practice.ts';
import { openLesson } from '../core/open.ts';
import { go, pick, sheet, toast, useUI, close, dismiss } from '../core/navigation.ts';
import { isAndroid, setAlarms, exportText } from '../core/native.ts';
import {
  Badge,
  Btn,
  Callout,
  Empty,
  Field,
  Form,
  IconBtn,
  More,
  PageHeader,
  Row,
  Section,
  Segments,
  confirmAction,
  task,
} from '../ui/common.tsx';
import { practice } from './Practice.tsx';
import { usePhoneLayout } from '../ui/viewport.ts';
import { typeTone } from '../core/model.ts';
import '../styles/list-page.css';
import '../styles/calendar.css';
export const eventIcons = {
  课程: BookOpen,
  考试: FileText,
  实验: FlaskConical,
  复习: Repeat2,
  作业: FileText,
  其他: CalendarDays,
};

export function addReview(l: Lesson, c: Card) {
  const existing = data().events.find((e) => e.card === c.id && !e.completed && eventEnd(e) > Date.now());
  if (existing) return eventInfo(existing.id);
  const day = c.due > today() ? c.due : today(1);
  editEvent(nextEvent(l, c, data().events, day));
}
export function planPage(l: Lesson, page: number) {
  editEvent({
    title: '复习 · ' + l.slides[page].title,
    kind: '复习',
    lesson: l.id,
    course: l.course,
    page,
    ...reviewTime(data().events, today(1)),
  });
}
export function editEvent(original: Partial<Activity> = {}) {
  return sheet(
    original.id && data().events.some((e) => e.id === original.id) ? '编辑日程' : '添加日程',
    <EventEditor original={original} />,
    'm',
  );
}
export function noticeEditor(text = '', picture?: File) {
  if (picture) {
    stopIndex();
    return task(
      '从通知图片提取文字',
      (onProgress, signal) => recognizePhoto(picture, { onProgress, signal }),
      (s) => noticeEditor(s),
    );
  }
  return sheet('识别日程通知', <NoticeInput initial={text} />);
}
function NoticeInput({ initial }: { initial: string }) {
  const [text, set] = useState(initial);
  function fromPhoto(file: File) {
    stopIndex();
    task(
      '从通知图片提取文字',
      (onProgress, signal) => recognizePhoto(file, { onProgress, signal }),
      (s) => set(s),
    );
  }
  return (
    <Form
      label="识别并核对"
      icon={ScanLine}
      disabled={!text.trim()}
      onSubmit={() => {
        const parsed = extractNotice(text);
        const original = { date: '', time: '', end: '', ...parsed.draft };
        const matches = data().lessons.filter((l) => l.course === original.course);
        if (matches.length === 1) original.lesson = matches[0].id;
        sheet('核对识别结果', <EventEditor original={original} preview={parsed} />);
      }}
    >
      <Field label="老师的通知" hint="时间、地点都会保留原文。核对并点击添加后才会写入。">
        <textarea
          data-focus
          rows={6}
          maxLength={18000}
          placeholder="粘贴文字，例如：下周二 15:00–16:40，数据库实验，明德楼 A203。"
          value={text}
          onChange={(e) => set(e.target.value)}
        />
      </Field>
      <div className="actions">
        <Btn icon={Picture} onClick={() => pick('image/*', fromPhoto)}>
          从截图识别
        </Btn>
        {isAndroid && (
          <Btn icon={Camera} onClick={() => pick('image/*', fromPhoto, true)}>
            拍照
          </Btn>
        )}
      </div>
    </Form>
  );
}
function EventEditor({
  original: o,
  preview,
}: {
  original: Partial<Activity>;
  preview?: ReturnType<typeof extractNotice>;
}) {
  const w = useData();
  const [form, set] = useState<Activity>(() => ({
    id: uid(),
    title: '',
    kind: '课程',
    course: '',
    location: '',
    detail: '',
    date: today(),
    time: '08:00',
    end: '09:40',
    ...o,
  }));
  const [repeat, setRepeat] = useState(1);
  const [byWeek, setByWeek] = useState(false);
  const termChoices = useRef(new Map<string, boolean>());
  const [term, setTerm] = useState<Term>(() => ({
    monday: '',
    first: 0,
    last: 0,
    weekday: 0,
    cycle: '每周',
    ...termHint(preview?.draft.detail || ''),
    // Ordinary appointments have default hours. Only carry explicit times
    // (e.g. a selected timetable slot or a clock printed in the notice).
    time: o.time || '',
    end: o.endDate ? '' : o.end || '',
  }));
  const exists = w.events.some((e) => e.id === form.id);
  const prop = (key: keyof Activity) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    set((prev) => ({ ...prev, [key]: value }));
    if (key === 'time' || key === 'end') setTerm((prev) => ({ ...prev, [key]: value }));
  };
  const conflict = !byWeek && w.events.find((e) => overlaps(e, form));
  return (
    <Form
      label={byWeek ? '核对上课日期' : exists ? '保存更改' : '添加到日程'}
      onSubmit={() => {
        const title = form.title.trim();
        if (!title) throw Error('请填写标题。');
        const item = { ...form, title };
        if (item.endDate === item.date || !item.endDate) delete item.endDate;
        if (item.kind !== o.kind) {
          delete item.taskKind;
          if (item.kind !== '复习') {
            delete item.card;
            delete item.page;
          }
        }
        if (item.externalId?.startsWith('prep:') && (item.kind !== '复习' || item.lesson !== o.lesson))
          delete item.externalId;
        if (byWeek) {
          reviewTerm(term, item, termChoices.current);
          return false;
        }
        const batch = Array.from({ length: repeat }, (_, i) => ({
          ...item,
          id: i ? uid() : item.id,
          date: shift(item.date, 7 * i),
          endDate: item.endDate ? shift(item.endDate, 7 * i) : undefined,
        }));
        if (repeat > 1) {
          const id = uid();
          for (const e of batch) e.series = id;
        }
        if (!(eventStart(item) < eventEnd(item))) throw Error('结束时间应晚于开始时间。');
        schedule.exportEvents(toTimeScheduler(batch));
        update((s) => {
          if (exists) s.events = s.events.map((e) => (e.id === item.id ? item : e));
          else s.events.push(...batch);
        });
        if (preview) dismiss();
        toast(
          repeat > 1
            ? '已安排 ' + repeat + ' 周日程'
            : '已记录 · ' + relativeDay(item.date) + ' ' + item.time,
          'ok',
          { label: '查看', fn: () => go({ screen: 'schedule', day: item.date }) },
        );
      }}
    >
      {preview && (
        <Callout tone={preview.warnings.length ? 'peach' : 'iris'}>
          <b>请核对日期与地点</b>
          {preview.evidence.length > 0 && <p>{preview.evidence.join(' · ')}</p>}
          {preview.warnings.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </Callout>
      )}
      <Field label="日程类型">
        <Segments
          value={form.kind}
          onChange={(kind) => set({ ...form, kind })}
          label="日程类型"
          options={kinds}
          className="event-kinds"
        />
      </Field>
      <div className="event-title">
        <Field label="标题">
          <input
            data-focus
            required
            maxLength={200}
            placeholder="例如 数据库实验验收"
            value={form.title}
            onChange={prop('title')}
          />
        </Field>
        {!exists && !o.card && (
          <button
            className="link term-switch"
            type="button"
            aria-pressed={byWeek}
            onClick={() => setByWeek(!byWeek)}
          >
            <CalendarDays size={16} /> {byWeek ? '改用具体日期' : '按教学周排课'}
          </button>
        )}
      </div>
      {byWeek ? (
        <TermFields value={term} change={setTerm} />
      ) : (
        <div className="split">
          <Field label="日期">
            <input type="date" required value={form.date} onChange={prop('date')} />
          </Field>
          <Field label="结束日期">
            <input type="date" min={form.date} value={form.endDate || form.date} onChange={prop('endDate')} />
          </Field>
          <Field label="开始">
            <input type="time" required value={form.time} onChange={prop('time')} />
          </Field>
          <Field label={form.kind === '作业' ? '截止时间' : '结束'}>
            <input type="time" required value={form.end} onChange={prop('end')} />
          </Field>
        </div>
      )}
      {conflict && (
        <Callout tone="peach" icon={Clock}>
          与「{conflict.title}」时间重叠，你仍可以保存。
        </Callout>
      )}
      <Field label="关联课堂">
        <select
          value={form.lesson || ''}
          onChange={(e) => {
            const l = w.lessons.find((x) => x.id === e.target.value);
            set({
              ...form,
              lesson: l?.id,
              course: l?.course || '',
              page: undefined,
              card: undefined,
              title: form.title || l?.title || '',
            });
          }}
        >
          <option value="">不关联课堂</option>
          {w.lessons.map((l) => (
            <option value={l.id} key={l.id}>
              {titleOf(l)}
            </option>
          ))}
        </select>
      </Field>
      <div className={exists || byWeek ? '' : 'split'}>
        <Field label="地点">
          <input
            value={form.location}
            onChange={prop('location')}
            placeholder="教室或会议号"
            maxLength={180}
          />
        </Field>
        {!exists && !byWeek && (
          <Field label="重复">
            <select value={repeat} onChange={(e) => setRepeat(+e.currentTarget.value)}>
              {[1, 2, 4, 6, 8, 12, 14, 16, 18, 20].map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? '不重复' : '每周，连续 ' + n + ' 周'}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      {!form.lesson && (
        <Field label="课程名称">
          <input
            value={form.course}
            onChange={prop('course')}
            maxLength={160}
            placeholder="选填，也可在上方关联已有课堂"
          />
        </Field>
      )}
      <Field label="备注">
        <textarea
          placeholder="要做的准备、实验步骤…"
          rows={2}
          maxLength={18000}
          value={form.detail}
          onChange={prop('detail')}
        />
      </Field>
    </Form>
  );
}
export function eventInfo(id: string) {
  sheet('日程详情', <EventDetail id={id} />, 'm');
}
function EventDetail({ id }: { id: string }) {
  const w = useData(),
    e = w.events.find((x) => x.id === id);
  if (!e) return <Empty title="日程已移除" />;
  const l = w.lessons.find((x) => x.id === e.lesson);
  const c = l?.cards.find((c) => c.id === e.card);
  function remove() {
    if (!e) return;
    const more = e.series ? w.events.filter((x) => x.series === e.series && x.date >= e.date) : [e];
    const run = (group: boolean) => {
      update((s) => {
        s.events = s.events.filter(
          (x) => x.id !== id && (!group || x.series !== e.series || x.date < e.date),
        );
      });
      dismiss();
      toast('已从学习日程移除。', 'info');
    };
    if (more.length > 1)
      sheet(
        '移除重复日程',
        <div className="stack">
          <p>{e.title}</p>
          <Btn onClick={() => run(false)}>仅移除这一次</Btn>
          <Btn tone="warning" onClick={() => run(true)}>
            移除这次和以后的 {more.length} 次
          </Btn>
        </div>,
        's',
      );
    else
      confirmAction(
        '移除日程？',
        '只从知隙中移除「' + e.title + '」，不影响课件和笔记。',
        () => run(false),
        '移除',
      );
  }
  return (
    <div className="stack">
      <div className="row">
        <Badge tone={typeTone[e.kind]} icon={eventIcons[e.kind]}>
          {e.kind}
        </Badge>
        {e.sample && <Badge tone="gray">示例</Badge>}
      </div>
      <h2>{e.title}</h2>
      <div className="row sub">
        <Clock size={17} />
        {dateLabel(e.date, true)}　{e.time} – {e.endDate ? dateLabel(e.endDate) + ' ' : ''}
        {e.end}
      </div>
      {e.location && (
        <div className="row sub">
          <MapPin size={17} />
          {e.location}
        </div>
      )}
      {e.detail && <p className="pre">{e.detail}</p>}
      {l ? (
        <Row
          icon={BookOpen}
          title={l.title}
          sub={l.course + (e.page != null ? ' · 回到 P' + (e.page + 1) + ' 原页' : '')}
          onClick={() =>
            openLesson(l, {
              page: e.page,
              time: c?.time,
              study: e.kind === '复习' && (!e.externalId?.startsWith('prep:') || !!c),
            })
          }
        />
      ) : (
        <Row icon={BookOpen} title="关联一节课堂" sub="从日程直达课件和笔记" onClick={() => editEvent(e)} />
      )}
      {canPrepare(e) && (
        <Btn tone="soft" icon={CalendarDays} onClick={() => prepareExam(e, eventInfo)}>
          {e.kind === '考试' ? '安排考前复习' : '安排实验前复习'}
        </Btn>
      )}
      {c && l && (
        <Btn tone="soft" icon={Repeat2} onClick={() => practice(l, c)}>
          {c.sample ? '开始示例卡复测' : '开始独立复测'}
        </Btn>
      )}
      <div className="between wrap">
        <div className="row">
          <IconBtn icon={Trash2} label="移除日程" onClick={remove} className="warn" />
          <Btn tone="quiet" icon={Edit3} onClick={() => editEvent(e)}>
            编辑
          </Btn>
        </div>
        <Btn
          tone={e.completed ? 'outline' : 'accent'}
          icon={CheckCircle}
          onClick={() => {
            update((s) => {
              s.events.find((x) => x.id === id)!.completed = !e.completed;
            });
            close();
            toast(e.completed ? '已移回待办' : '已完成这项日程');
          }}
        >
          {e.completed ? '撤销完成' : '标为完成'}
        </Btn>
      </div>
    </div>
  );
}
export async function readSchedule(file: File) {
  if (file.size > 32 * 1024 * 1024) throw Error('日程文件过大，请分组导出。');
  const w = data();
  const text = await file.text();
  const ics =
    /\.ics$/i.test(file.name) || text.trimStart().startsWith('BEGIN:VCALENDAR') ? readIcs(text) : undefined;
  const raw = ics ? ics.events : schedule.parse(text);
  const events = newActivities(raw, w.events, w.lessons);
  if (!events.length && ics?.warnings.length) {
    sheet('未发现可导入的新日程', <Callout tone="peach">{ics.warnings.join('；')}</Callout>);
    return;
  }
  if (!events.length) {
    toast('没有新日程，同一来源的记录不会重复导入。', 'info');
    return;
  }
  sheet('选择要导入的日程', <Choices items={events} incoming warnings={ics?.warnings} />);
}
function Choices({
  items,
  incoming = false,
  warnings = [],
}: {
  items: Activity[];
  incoming?: boolean;
  warnings?: string[];
}) {
  const existing = useData().events;
  const [count, limit] = useState(65);
  const collisions = useMemo(() => {
    const set = new Set<string>();
    if (!incoming) return set;
    const all = sortEvents([...items, ...existing].filter((e) => !e.completed));
    let far: Activity | undefined;
    for (const e of all) {
      if (far && overlaps(e, far)) {
        set.add(e.id);
        set.add(far.id);
      }
      if (!far || eventEnd(e) > eventEnd(far)) far = e;
    }
    return set;
  }, [existing, items, incoming]);
  const [selected, set] = useState(
    () => new Set(items.filter((x) => incoming || !x.sample).map((x) => x.id)),
  );
  return (
    <Form
      label={(incoming ? '导入' : '导出') + ' ' + selected.size + ' 项'}
      disabled={!selected.size}
      onSubmit={async () => {
        const records = items.filter((e) => selected.has(e.id));
        if (incoming) {
          const current = data();
          const fresh = newActivities(records, current.events, current.lessons);
          if (!fresh.length) throw Error('选中的日程已经导入。');
          update((w) => {
            w.events.push(...fresh);
          });
          dismiss();
          go({ screen: 'schedule', day: fresh[0].date });
          toast('已导入 ' + fresh.length + ' 项日程');
        } else
          await exportText(
            '知隙学习日程.events',
            schedule.exportEvents(toTimeScheduler(records)),
            'application/json',
          );
      }}
    >
      <div className="between">
        <span className="sub small-text">
          {incoming ? '同名课程会关联到唯一匹配的课次。' : '在 TimeScheduler 中选择「导入事件组」。'}
        </span>
        <button
          type="button"
          className="link"
          onClick={() => set(selected.size === items.length ? new Set() : new Set(items.map((x) => x.id)))}
        >
          {selected.size === items.length ? '清空' : '全选'}
        </button>
      </div>
      {warnings.length > 0 && <Callout tone="peach">{warnings.join('；')}</Callout>}
      {incoming && items.some((e) => collisions.has(e.id)) && (
        <Callout tone="peach">部分日程与已安排或待导入项目重叠，请核对后选择。</Callout>
      )}
      <div className="choices-scroll">
        {items.slice(0, count).map((e) => (
          <label key={e.id} className="choice-row">
            <input
              type="checkbox"
              checked={selected.has(e.id)}
              onChange={() => {
                const next = new Set(selected);
                if (!next.delete(e.id)) next.add(e.id);
                set(next);
              }}
            />
            <span>
              {e.title}
              <small>
                {e.date} · {e.time} – {e.endDate ? e.endDate + ' ' : ''}
                {e.end} · {e.kind}
                {e.sample ? ' · 示例' : ''}
                {collisions.has(e.id) && <b className="bad"> · 重叠</b>}
              </small>
            </span>
          </label>
        ))}
        {count < items.length && <Btn onClick={() => limit(count + 100)}>显示更多</Btn>}
      </div>
    </Form>
  );
}
export function openScheduleTransfer() {
  sheet(
    '日程互通',
    <div className="stack">
      <p className="sub">
        与 TimeScheduler 交换事件组和备份。由你选择要导入或导出的日程，原日历不会自动改动。
      </p>
      <Row
        icon={ScanLine}
        title="识别日程通知"
        sub="从老师的通知、截图或照片提取日程"
        onClick={() => noticeEditor()}
      />
      <Row
        icon={Calendar}
        title="导入 iCalendar"
        sub=".ics 课程表、单次与重复事件"
        onClick={() => pick('.ics,text/calendar', readSchedule)}
      />
      <Row
        icon={Upload}
        title="从 TimeScheduler 导入"
        sub="支持 .events 事件组和 .json 备份"
        onClick={() => pick('.events,.json', readSchedule)}
      />
      <Row
        icon={Download}
        title="导出事件组"
        sub="选择要带走的课堂、考试或复习计划"
        onClick={() =>
          data().events.length
            ? sheet('导出日程', <Choices items={sortEvents(data().events)} />)
            : toast('还没有日程。', 'info')
        }
      />
    </div>,
  );
}
export function WeekStrip({
  day,
  select,
  events,
}: {
  day: string;
  select: (d: string) => void;
  events: Activity[];
}) {
  return (
    <div className="week-strip">
      {week(day).map((d, i) => (
        <button
          type="button"
          key={d}
          aria-label={dateLabel(d, true)}
          aria-current={d === today() ? 'date' : undefined}
          className={d === today() ? 'now' : ''}
          aria-pressed={d === day}
          onClick={() => select(d)}
        >
          <span>{weekdays[i]}</span>
          <b>{asDate(d).getDate()}</b>
          <i className={onDay(events, d).some((e) => !e.completed) ? 'visible' : ''} />
        </button>
      ))}
    </div>
  );
}
function DayClock({ event, day }: { event: Activity; day: string }) {
  const [start, end] = dayTimes(event, day);
  return (
    <span className="agenda-time">
      {start}
      {end && <small>{end}</small>}
    </span>
  );
}
function agendaStatus(e: Activity, first: boolean, now: number) {
  if (e.completed)
    return (
      <span className="good agenda-done">
        <CheckCircle size={16} /> 已完成
      </span>
    );
  if (eventEnd(e) <= now) return <small className="agenda-next">时段已过</small>;
  if (eventStart(e) <= now) return <small className="agenda-next">进行中</small>;
  if (first) return <small className="agenda-next">下一项</small>;
  return <ChevronRight size={16} className="dim" />;
}
export function EventList({
  day,
  limit,
  upcoming = false,
}: {
  day: string;
  limit?: number;
  upcoming?: boolean;
}) {
  const w = useData(),
    events = onDay(w.events, day);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!upcoming || !events.length) return;
    const refresh = () => setNow(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [upcoming, events.length]);
  if (!events.length)
    return (
      <Empty title="这天还没有安排" icon={CalendarDays}>
        <Btn tone="soft" small icon={Plus} onClick={() => editEvent({ date: day })}>
          添加日程
        </Btn>
      </Empty>
    );
  const pending = (e: Activity) => !e.completed && eventEnd(e) > now;
  // onDay returns a fresh chronological list. Keep that order within both groups.
  if (upcoming) events.sort((a, b) => +pending(b) - +pending(a));
  return (
    <div className={'agenda ' + (limit ? 'compact' : '')}>
      {events.slice(0, limit).map((e, i) => (
        <button
          className={
            'agenda-item tone-' +
            typeTone[e.kind] +
            (e.completed ? ' finished' : upcoming && !pending(e) ? ' past' : '')
          }
          key={e.id}
          onClick={() => eventInfo(e.id)}
        >
          <DayClock event={e} day={day} />
          <i />
          <span className="item-text">
            <b className="cut">{e.title}</b>
            <small className="cut">
              {e.location && <MapPin size={13} />}
              {!limit && e.location && <span className="phone-only">{e.kind} · </span>}
              {e.location || e.kind}
              {e.sample ? ' · 示例' : ''}
            </small>
          </span>
          {!limit && <Badge tone={typeTone[e.kind]}>{e.kind}</Badge>}
          {upcoming ? (
            agendaStatus(e, i === 0, now)
          ) : e.completed ? (
            <CheckCircle className="good" size={17} />
          ) : (
            <ChevronRight size={16} className="dim" />
          )}
        </button>
      ))}
    </div>
  );
}
export function notificationSettings() {
  const prefs = data().prefs;
  sheet(
    '提醒设置',
    <Form
      label="保存"
      onSubmit={async (fd) => {
        const alert = fd.has('alerts'),
          lead = +String(fd.get('lead'));
        if (isAndroid) {
          const reply = await setAlarms(alert ? data().events : [], lead, alert);
          if (alert && !reply.enabled) throw Error('通知没有开启。请在系统设置中允许知隙发送通知。');
        }
        update((w) => {
          w.prefs.alert = alert;
          w.prefs.lead = lead;
        });
        toast('已保存提醒设置');
      }}
    >
      <label className="choice-row">
        <input type="checkbox" name="alerts" defaultChecked={prefs.alert} />
        <span>
          学习日程提醒
          <small>
            {isAndroid
              ? '使用系统通知，系统节电策略可能导致提醒延迟。重启后打开一次知隙即可恢复。'
              : '知隙打开时，在应用内提醒。'}
            示例日程不会通知。
          </small>
        </span>
      </label>
      <Field label="提前多久">
        <select name="lead" defaultValue={prefs.lead}>
          {[0, 5, 10, 15, 30, 60].map((n) => (
            <option key={n} value={n}>
              {n ? n + ' 分钟' : '开始时'}
            </option>
          ))}
        </select>
      </Field>
    </Form>,
    's',
  );
}
function scheduleTools() {
  const tools = [
    {
      icon: ScanLine,
      title: '识别日程通知',
      sub: '从通知文字、截图或照片中提取安排',
      open: () => noticeEditor(),
    },
    { icon: Bell, title: '提醒设置', sub: '选择是否提醒以及提前多久', open: notificationSettings },
    {
      icon: ArrowLeftRight,
      title: '日程互通',
      sub: '导入日历，与 TimeScheduler 交换日程',
      open: openScheduleTransfer,
    },
  ];
  sheet(
    '日程工具',
    <div>
      {tools.map(({ open, ...item }) => (
        <Row
          key={item.title}
          {...item}
          onClick={() => {
            close();
            open();
          }}
        />
      ))}
    </div>,
    's',
  );
}
export default function Planner() {
  const phone = usePhoneLayout();
  const w = useData(),
    ref = useUI((s) => s.route.day);
  const upcoming = sortEvents(w.events).filter((e) => !e.completed && eventEnd(e) > Date.now());
  const exams = upcoming.filter((e) => e.kind === '考试' && canPrepare(e));
  const nextExam = exams.find((e) => !e.sample) ?? exams[0];
  const [day, setDay] = useState(ref || today());
  const [mode, setMode] = useState<'周' | '月' | '课表'>('周');
  const [jump, setJump] = useState(0);
  const table = mode === '课表',
    step = mode === '月' ? '月' : '周';
  const d = asDate(day);
  const first = dayOf(new Date(d.getFullYear(), d.getMonth(), 1));
  const begin = week(first)[0];
  const advance = (n: number) => {
    setJump(0);
    setDay(mode !== '月' ? shift(day, n * 7) : dayOf(new Date(d.getFullYear(), d.getMonth() + n, 1)));
  };
  const locate = () => {
    setDay(today());
    if (table) setJump((v) => v + 1);
  };
  const controls = (
    <div className="row wrap calendar-controls">
      <h2>
        <span>{d.getFullYear()} 年 </span>
        {d.getMonth() + 1} 月
      </h2>
      <div className="grow" />
      <Btn tone="quiet" small onClick={locate}>
        今天
      </Btn>
      <IconBtn icon={ChevronLeft} label={'上一' + step} onClick={() => advance(-1)} />
      <IconBtn icon={ChevronRight} label={'下一' + step} onClick={() => advance(1)} />
      <Segments<'周' | '月' | '课表'>
        className="list-tabs"
        label="日期视图"
        value={mode}
        options={['周', '月', '课表']}
        onChange={(v) => {
          setJump(0);
          setMode(v);
        }}
      />
    </div>
  );
  const dayInfo = (date: string) => sheet(dateLabel(date, true), <EventList day={date} />);
  return (
    <div className={'page list-page planner' + (table ? ' tt-mode' : '')}>
      <PageHeader
        title="学习日程"
        sub={table ? '点日期看全天，点空档添加日程' : '课程、考试、实验和独立复测'}
      >
        {phone ? (
          <Btn tone="quiet" aria-label="日程工具" aria-haspopup="dialog" onClick={scheduleTools}>
            工具 <ChevronDown size={16} />
          </Btn>
        ) : (
          <>
            <IconBtn icon={ScanLine} label="识别日程通知" className="square" onClick={() => noticeEditor()} />
            <IconBtn icon={Bell} label="提醒设置" className="square" onClick={notificationSettings} />
            <Btn icon={ArrowLeftRight} title="日程互通" aria-label="日程互通" onClick={openScheduleTransfer}>
              日程互通
            </Btn>
          </>
        )}
        <Btn aria-label="添加日程" icon={Plus} tone="accent" onClick={() => editEvent({ date: day })}>
          {phone ? '添加' : '添加日程'}
        </Btn>
      </PageHeader>
      {table ? (
        <section className="surface tt-frame">
          {controls}
          <small className="phone-only sub tt-hint">左右滑动看整周，点空档添加日程</small>
          <TimetableView
            day={day}
            jump={jump}
            events={w.events}
            icons={eventIcons}
            onOpen={eventInfo}
            onDay={dayInfo}
            onAdd={editEvent}
            onLocate={locate}
          />
        </section>
      ) : (
        <div className="planner-grid">
          <section className="surface pad">
            {controls}
            {mode === '周' ? (
              <WeekStrip day={day} select={setDay} events={w.events} />
            ) : (
              <div className="month">
                {weekdays.map((x) => (
                  <small key={x}>{x}</small>
                ))}
                {Array.from({ length: 42 }, (_, i) => {
                  const v = shift(begin, i),
                    events = onDay(w.events, v);
                  return (
                    <button
                      key={v}
                      aria-label={dateLabel(v, true)}
                      aria-current={v === today() ? 'date' : undefined}
                      aria-pressed={day === v}
                      className={
                        (v === today() ? 'now ' : '') + (v.slice(0, 7) !== day.slice(0, 7) ? 'outside' : '')
                      }
                      onClick={() => setDay(v)}
                    >
                      <span>{asDate(v).getDate()}</span>
                      <div>
                        {events.slice(0, 4).map((e) => (
                          <i key={e.id} className={'tone-' + typeTone[e.kind]} />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="section-break" />
            <Section title={relativeDay(day) + '的安排'} count={onDay(w.events, day).length}>
              <More onClick={() => editEvent({ date: day })}>添加</More>
            </Section>
            <EventList day={day} />
          </section>
          <section className={'surface pad' + (upcoming.length ? '' : ' no-upcoming')}>
            <Section title="接下来" icon={Calendar}>
              {nextExam && (
                <Btn
                  tone="soft"
                  small
                  title={nextExam.title}
                  onClick={() => prepareExam(nextExam, eventInfo)}
                >
                  考前复习
                </Btn>
              )}
            </Section>
            {upcoming.slice(0, 10).map((e) => (
              <Row
                key={e.id}
                title={e.title}
                sub={relativeDay(e.date) + ' ' + e.time + (e.sample ? ' · 示例' : '')}
                lead={<Badge tone={typeTone[e.kind]}>{e.kind}</Badge>}
                onClick={() => eventInfo(e.id)}
              />
            ))}
            {!upcoming.length && <Empty title="近期没有待办" icon={Calendar} />}
          </section>
        </div>
      )}
    </div>
  );
}
