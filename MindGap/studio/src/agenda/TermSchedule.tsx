import { useState } from 'react';
import { ArrowRight, ChevronLeft, Clock, MapPin } from 'lucide-react';
import { schedule } from '../core/engines.ts';
import type { Activity } from '../core/model.ts';
import { close, go, sheet, toast } from '../core/navigation.ts';
import { asDate, dateLabel, weekdays } from '../core/time.ts';
import { data, update } from '../core/vault.ts';
import { Btn, Field, Form, Segments } from '../ui/common.tsx';
import { confirmedTerm, cycles, termPreview, type Term } from './term.ts';
import { toTimeScheduler } from './transfer.ts';
import './term.css';

export function TermFields({ value, change }: { value: Term; change: (value: Term) => void }) {
  const { monday, weekday, first, last, cycle, time, end } = value;
  const wrongDay = monday && asDate(monday).getDay() !== 1;
  return (
    <div className="term-fields">
      <div className="term-anchor">
        <Field label="第 1 周的周一">
          <input
            type="date"
            required
            value={monday}
            onChange={(e) => change({ ...value, monday: e.target.value })}
          />
        </Field>
        <Field label="上课日">
          <select
            required
            value={weekday || ''}
            onChange={(e) => change({ ...value, weekday: +e.target.value })}
          >
            <option value="">请选择</option>
            {weekdays.map((d, i) => (
              <option key={d} value={i + 1}>
                周{d}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {wrongDay && (
        <small className="bad" role="alert">
          这天不是周一，请对照校历重新选择。
        </small>
      )}
      <div className="split">
        <Field label="起始周">
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={52}
            placeholder="例如 2"
            required
            value={first || ''}
            onChange={(e) => change({ ...value, first: +e.target.value })}
          />
        </Field>
        <Field label="结束周">
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={52}
            placeholder="例如 16"
            required
            value={last || ''}
            onChange={(e) => change({ ...value, last: +e.target.value })}
          />
        </Field>
      </div>
      <Segments
        label="上课周次"
        options={cycles}
        value={cycle}
        onChange={(cycle) => change({ ...value, cycle })}
      />
      <div className="split">
        <Field label="上课时间">
          <input
            type="time"
            required
            value={time}
            onChange={(e) => change({ ...value, time: e.target.value })}
          />
        </Field>
        <Field label="下课时间">
          <input
            type="time"
            required
            value={end}
            onChange={(e) => change({ ...value, end: e.target.value })}
          />
        </Field>
      </div>
    </div>
  );
}

export function reviewTerm(term: Term, item: Activity, choices: Map<string, boolean>) {
  const rows = termPreview(term, item, data().events);
  sheet('核对上课日期', <TermReview term={term} item={item} rows={rows} choices={choices} />);
}

function TermReview({
  term,
  item,
  rows,
  choices,
}: {
  term: Term;
  item: Activity;
  rows: ReturnType<typeof termPreview>;
  choices: Map<string, boolean>;
}) {
  const available = rows.filter((r) => !r.reason).map((r) => r.date);
  // Reopening the same schedule should not quietly fill a skipped holiday.
  const partial = rows.some((r) => r.reason === '已安排');
  const [selected, setSelected] = useState(
    () => new Set(available.filter((d) => choices.get(d) ?? !partial)),
  );
  function select(next: Set<string>) {
    // Keep decisions by calendar date when going back to correct the room or time.
    for (const date of available) choices.set(date, next.has(date));
    setSelected(next);
  }
  const chosen = available.filter((d) => selected.has(d));
  const skipped = rows.length - chosen.length;
  function save() {
    const batch = confirmedTerm(term, item, chosen, data());
    schedule.exportEvents(toTimeScheduler(batch));
    update((w) => {
      w.events.push(...batch);
    });
    go({ screen: 'schedule', day: batch[0].date });
    toast('已添加 ' + batch.length + ' 次日程 · ' + item.title);
  }
  return (
    <Form
      className="term-review"
      label={'添加 ' + chosen.length + ' 次日程'}
      disabled={!chosen.length}
      onSubmit={save}
      extra={
        <Btn icon={ChevronLeft} tone="quiet" onClick={() => close()}>
          返回调整
        </Btn>
      }
    >
      <div className="term-subject">
        <h3>{item.title}</h3>
        <div className="row wrap sub">
          <span>
            <Clock size={15} /> 周{weekdays[term.weekday - 1]} · {term.time}–{term.end}
          </span>
          {item.location && (
            <span>
              <MapPin size={15} /> {item.location}
            </span>
          )}
        </div>
      </div>
      <div className="term-range" aria-live="polite">
        <span>
          首次<b>{chosen[0] || '—'}</b>
        </span>
        <ArrowRight size={18} />
        <span>
          末次<b>{chosen.at(-1) || '—'}</b>
        </span>
        <span>
          已选<b>{chosen.length} 次</b>
        </span>
      </div>
      <div>
        <div className="between term-action">
          <small className="sub">
            {!available.length
              ? '没有可添加的日期，请返回调整。'
              : partial
                ? '部分日期已安排，请勾选要补排的周次。'
                : '放假周可取消勾选' + (skipped ? ' · 已跳过 ' + skipped + ' 次' : '')}
          </small>
          {!!available.length && (
            <button
              type="button"
              className="link"
              onClick={() => select(new Set(chosen.length ? [] : available))}
            >
              {chosen.length ? '全不选' : '全选'}
            </button>
          )}
        </div>
        <div className="choices-scroll term-list" role="group" aria-label="上课日期">
          {rows.map(({ week, date, reason }) => (
            <label key={date}>
              <input
                type="checkbox"
                disabled={!!reason}
                checked={selected.has(date)}
                onChange={() => {
                  const next = new Set(selected);
                  if (!next.delete(date)) next.add(date);
                  select(next);
                }}
              />
              <span>第 {week} 周</span>
              <time dateTime={date}>{dateLabel(date)}</time>
              {reason ? (
                <small className="bad">{reason}</small>
              ) : (
                !selected.has(date) && <small>已跳过</small>
              )}
            </label>
          ))}
        </div>
      </div>
    </Form>
  );
}
