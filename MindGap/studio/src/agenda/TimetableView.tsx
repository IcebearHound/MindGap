import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { Check, LocateFixed, MapPin, Plus, TriangleAlert } from 'lucide-react';
import { type Activity, typeTone } from '../core/model.ts';
import { asDate, dateLabel, dayOf, hour, weekdays } from '../core/time.ts';
import type { IconType } from '../ui/common.tsx';
import {
  dayLength,
  minuteLabel,
  nearestOpening,
  openingDraft,
  timetable,
  type ClassBlock,
  type TableDay,
} from './timetable.ts';
import './timetable.css';

type Props = {
  events: Activity[];
  icons: Record<Activity['kind'], IconType>;
  day: string;
  jump: number;
  onLocate: () => void;
  onDay: (date: string) => void;
  onAdd: (draft: Partial<Activity>) => void;
  onOpen: (id: string) => void;
};
const at = (minutes: number) => (100 * minutes) / dayLength + '%';
const hours = Array.from({ length: 24 }, (_, h) => h * 60);

function describe(item: ClassBlock, date: string) {
  const { event: e, start, end } = item;
  return [
    dateLabel(date, true),
    e.kind,
    e.title,
    e.location,
    start === 0 && end === dayLength ? '全天' : minuteLabel(start) + '–' + minuteLabel(end),
    e.date < date ? '接前日' : '',
    (e.endDate || e.date) > date ? '跨日' : '',
    item.conflict ? '与其他日程重叠' : '',
    e.completed ? '已完成' : '',
    e.sample ? '示例' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function Block({
  item,
  date,
  icons,
  onOpen,
}: Pick<Props, 'icons' | 'onOpen'> & { item: ClassBlock; date: string }) {
  const { event, start, end, top, bottom, lane, lanes, conflict } = item;
  const Icon = event.completed ? Check : icons[event.kind];
  const title = describe(item, date);
  const style: CSSProperties = {
    top: at(top),
    height: at(bottom - top),
    left: (100 * lane) / lanes + '%',
    width: 100 / lanes + '%',
  };
  return (
    <button
      type="button"
      style={style}
      title={title}
      aria-label={title}
      className={'tt-event tone-' + typeTone[event.kind] + (event.completed ? ' tt-done' : '')}
      onClick={() => onOpen(event.id)}
    >
      <span className="tt-copy">
        <span className="tt-meta">
          <Icon size={13} />
          <span className="tt-kind">{event.kind}</span>
          <span>
            {minuteLabel(start)}
            <span className="tt-end">–{minuteLabel(end)}</span>
          </span>
        </span>
        <b>
          <Icon size={13} />
          <span className="cut">{event.title}</span>
        </b>
        {event.location && (
          <span className="tt-room">
            <MapPin size={12} />
            <span className="cut">{event.location}</span>
          </span>
        )}
        {event.date < date && <span className="tt-cont">接前日</span>}
        {end === dayLength && event.end !== '00:00' && <span className="tt-cont">至次日</span>}
      </span>
      {conflict && (
        <span className="tt-warning">
          <TriangleAlert size={12} />
        </span>
      )}
    </button>
  );
}

function AddSlots({ days, index, onAdd }: Pick<Props, 'onAdd'> & { days: TableDay[]; index: number }) {
  const { free, date } = days[index];
  const [minute, focus] = useState(8 * 60);
  const cursor = nearestOpening(free, minute);
  function move(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    let target = index;
    let slot;
    switch (e.key) {
      case 'Home':
        slot = free[0];
        break;
      case 'End':
        slot = free.at(-1);
        break;
      case 'ArrowUp':
        slot = free[i - 1];
        break;
      case 'ArrowDown':
        slot = free[i + 1];
        break;
      case 'ArrowLeft':
      case 'ArrowRight': {
        const direction = e.key === 'ArrowLeft' ? -1 : 1;
        do {
          target += direction;
        } while (days[target] && !days[target].free.length);
        if (days[target]) slot = nearestOpening(days[target].free, free[i].start);
        break;
      }
      default:
        return;
    }
    e.preventDefault();
    if (slot) {
      const selector = '[data-tt-slot="' + target + ':' + slot.start + '"]';
      e.currentTarget.closest('.tt-grid')?.querySelector<HTMLButtonElement>(selector)?.focus();
    }
  }
  const label = dateLabel(date, true);
  return (
    <>
      {free.map((s, i) => {
        const time = minuteLabel(s.start);
        return (
          <button
            type="button"
            className="tt-slot"
            key={s.start}
            data-tt-slot={index + ':' + s.start}
            tabIndex={s === cursor ? 0 : -1}
            aria-label={label + ' ' + time + ' 添加日程'}
            style={{ top: at(s.start), height: at(s.end - s.start) }}
            onKeyDown={(e) => move(e, i)}
            onFocus={() => focus(s.start)}
            onClick={() => onAdd(openingDraft(date, s))}
          >
            <Plus size={14} />
            {time}
          </button>
        );
      })}
    </>
  );
}

export function TimetableView({ day, events, onDay, icons, onOpen, onAdd, onLocate, jump }: Props) {
  const days = useMemo(() => timetable(day, events), [day, events]);
  const full = Math.min(2, Math.max(...days.map((d) => d.allDay.length)));
  const area = useRef<HTMLDivElement>(null);
  const axis = useRef<HTMLDivElement>(null);
  const [now, tick] = useState(() => new Date());
  const today = dayOf(now);
  const current = now.getHours() * 60 + now.getMinutes();
  const thisWeek = days.some((d) => d.date === today);
  useEffect(() => {
    function refresh() {
      tick(new Date());
    }
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  // Reset only for a deliberate navigation. Adding a class, closing details
  // and the clock's minute tick must not move someone else's scroll position.
  useLayoutEffect(() => {
    const scroller = area.current!,
      scale = axis.current!;
    const target = scroller.querySelector<HTMLButtonElement>('[data-tt-day="' + day + '"]');
    const clock = new Date();
    const locate = jump > 0 && day === dayOf(clock);
    const minute = locate ? clock.getHours() * 60 + clock.getMinutes() : 7 * 60 + 40;
    const position = (scale.clientHeight * minute) / dayLength;
    const offset = locate ? (scroller.clientHeight - scale.offsetTop) * 0.34 : 0;
    scroller.scrollTop = Math.max(0, position - offset);
    function align() {
      if (target) scroller.scrollLeft = target.offsetLeft - scale.clientWidth;
    }
    align();
    const resize = new ResizeObserver(align);
    resize.observe(scroller);
    return () => resize.disconnect();
  }, [day, jump]);
  const widths = days.map((d) =>
    d.lanes > 1 ? 'max(var(--tt-min), var(--tt-lane) * ' + d.lanes + ')' : 'var(--tt-min)',
  );
  // Sticky headers and the time rail need a containing block as wide as
  // *all* seven columns, even when the phone only shows two at a time.
  const style: CSSProperties = {
    minWidth: 'calc(var(--tt-axis) + ' + widths.join(' + ') + ')',
    gridTemplateColumns: 'var(--tt-axis) ' + widths.map((width) => 'minmax(' + width + ', 1fr)').join(' '),
  };
  const acrossMonths = days[0].date.slice(0, 7) !== days[6].date.slice(0, 7);
  return (
    <div className="tt-scroll" data-all-rows={full} ref={area} role="region" aria-label="每周课表">
      <div className={'tt-grid' + (full ? ' tt-has-all' : '')} style={style}>
        <button
          type="button"
          className="tt-locate"
          title="定位当前时间"
          aria-label="定位当前时间"
          onClick={onLocate}
        >
          <LocateFixed size={16} />
          现在
        </button>
        {days.map(({ date, conflicts, allDay }, index) => {
          const label =
            dateLabel(date, true) +
            (allDay.length ? '，全天 ' + allDay.length + ' 项' : '') +
            (conflicts ? '，' + conflicts + ' 项日程重叠' : '') +
            '，查看当日安排';
          const active = date === today;
          return (
            <button
              type="button"
              key={date}
              className="tt-header"
              aria-label={label}
              data-tt-day={date}
              aria-current={active ? 'date' : undefined}
              onClick={() => onDay(date)}
              title={label}
            >
              <span>{active ? '今天' : '周' + weekdays[index]}</span>
              <b>
                {acrossMonths ? asDate(date).getMonth() + 1 + '/' : ''}
                {asDate(date).getDate()}
              </b>
              {conflicts > 0 && <TriangleAlert size={14} className="bad" />}
            </button>
          );
        })}
        {full > 0 && (
          <>
            <span className="tt-all-label">全天</span>
            {days.map(({ allDay, date }) => (
              <div key={date} className="tt-all">
                {allDay.map((b) => (
                  <button
                    type="button"
                    key={b.event.id}
                    className={'tone-' + typeTone[b.event.kind] + (b.event.completed ? ' tt-done' : '')}
                    title={describe(b, date)}
                    aria-label={describe(b, date)}
                    onClick={() => onOpen(b.event.id)}
                  >
                    <span className="cut">
                      {b.event.kind} · {b.event.title}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </>
        )}
        <div ref={axis} className="tt-axis">
          {hours.map((m) => (
            <span key={m} style={{ top: at(m) }} hidden={thisWeek && Math.abs(m - current) < 18}>
              {minuteLabel(m)}
            </span>
          ))}
          {thisWeek && (
            <b className="tt-clock" style={{ top: 'clamp(11px, ' + at(current) + ', 100% - 11px)' }}>
              {hour(now)}
            </b>
          )}
        </div>
        {days.map(({ date, blocks }, index) => (
          <div
            key={date}
            className={'tt-day' + (date === today ? ' tt-today' : '')}
            role="group"
            aria-label={dateLabel(date, true)}
          >
            <AddSlots days={days} index={index} onAdd={onAdd} />
            {blocks.map((item) => (
              <Block key={item.event.id} item={item} date={date} icons={icons} onOpen={onOpen} />
            ))}
            {date === today && <span className="tt-line" aria-hidden="true" style={{ top: at(current) }} />}
          </div>
        ))}
      </div>
    </div>
  );
}
