import { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CalendarPlus,
  Check,
  ChevronDown,
  Clock3,
  Edit3,
  FileQuestion,
  Layers3,
} from 'lucide-react';
import type { Activity, Lesson } from '../core/model.ts';
import { dateLabel, dayOf, relativeDay, today } from '../core/time.ts';
import { close, dismiss, go, sheet, toast } from '../core/navigation.ts';
import { data, update, useData } from '../core/vault.ts';
import { openLesson } from '../core/open.ts';
import { Badge, Btn, Empty, ErrorLine, Field, Form, Row, Segments } from '../ui/common.tsx';
import { proposals } from '../screens/Practice.tsx';
import { canPrepare, reviewCourses, reviewPlan, confirmedReviews, type Session } from './review.ts';
import { slotEnd, validateTime, type Slot } from './slots.ts';
import './prep.css';

type OpenEvent = (id: string) => void;

export function prepareExam(target: Activity, onOpen: OpenEvent) {
  sheet(
    target.kind === '实验' ? '实验前复习安排' : '考前复习安排',
    <ExamReview target={target} onOpen={onOpen} />,
    'l',
  );
}

function ExamReview({ target, onOpen }: { target: Activity; onOpen: OpenEvent }) {
  const w = useData();
  const scope = useMemo(() => reviewCourses(target, w.lessons), [target, w.lessons]);
  const [course, choose] = useState(scope.course);
  const [ids, select] = useState(scope.selected);
  const group = scope.groups.get(course) ?? [];
  const chosen = group.filter((l) => ids.includes(l.id));
  const exam = w.events.find((e) => e.id === target.id);
  if (!exam || !canPrepare(exam))
    return (
      <Empty
        icon={CalendarClock}
        title="这项日程已结束或有变动"
        detail="请重新选择一场即将开始的考试或实验。"
      />
    );
  return (
    <div className="prep">
      <div className="prep-target">
        <span className="prep-icon">
          <CalendarClock size={21} />
        </span>
        <div>
          <b>{exam.title}</b>
          <small>
            {dateLabel(exam.date, true)} · {exam.time} 开始{exam.sample ? ' · 示例，不发送提醒' : ''}
          </small>
        </div>
      </div>
      {w.lessons.length === 0 ? (
        <Empty title="先添加相关课堂" detail="有复习卡或疑问后，就能按本次考试的范围来安排。">
          <Btn onClick={() => go('library')}>打开课程资料</Btn>
        </Empty>
      ) : (
        <>
          <div className="prep-scope">
            <label>
              <b>复习范围</b>
              <select
                aria-label="复习课程"
                value={course}
                onChange={(e) => {
                  const name = e.target.value;
                  choose(name);
                  const lessons = scope.groups.get(name) ?? [];
                  const real = lessons.filter((l) => !l.sample);
                  select((real.length && !exam.sample ? real : lessons).map((l) => l.id));
                }}
              >
                <option value="">选择相关课程</option>
                {[...scope.groups].map(([name, list]) => (
                  <option value={name} key={name}>
                    {name}
                    {list.every((l) => l.sample) ? '（示例）' : ''}
                  </option>
                ))}
              </select>
            </label>
            {group.length > 1 && (
              <details className="prep-chapters" key={course}>
                <summary>
                  <Layers3 size={16} />
                  已选 {chosen.length}/{group.length} 讲<ChevronDown size={15} />
                </summary>
                <div>
                  {group.map((l) => (
                    <label key={l.id}>
                      <input
                        type="checkbox"
                        checked={ids.includes(l.id)}
                        onChange={(e) =>
                          select(e.currentTarget.checked ? [...ids, l.id] : ids.filter((id) => id !== l.id))
                        }
                      />
                      <span>
                        {l.title}
                        {l.sample ? ' · 示例' : ''}
                      </span>
                    </label>
                  ))}
                </div>
              </details>
            )}
          </div>
          {chosen.length ? (
            <ReviewDrafts key={ids.join(':')} target={exam} ids={ids} first={chosen[0]} onOpen={onOpen} />
          ) : (
            <Empty
              icon={BookOpen}
              title={course ? '请至少勾选一讲' : '选择这次要复习的课'}
              detail="只使用所选课堂中的练习记录和未解疑问。"
            />
          )}
        </>
      )}
    </div>
  );
}

function ReviewDrafts({
  target,
  ids,
  first,
  onOpen,
}: {
  target: Activity;
  ids: string[];
  first: Lesson;
  onOpen: OpenEvent;
}) {
  const w = useData();
  const [now] = useState(() => new Date());
  const [changes, setChanges] = useState<Record<string, Slot>>({});
  const [skipped, setSkipped] = useState<string[]>([]);
  const { drafts, existing, candidates } = useMemo(
    () => reviewPlan(w, target, ids, now),
    [w, target, ids, now],
  );
  const rows = drafts.map((d) => ({ ...d, ...changes[d.key] }));
  const chosen = rows.filter((d) => !skipped.includes(d.key));
  const minutes = chosen.reduce((sum, d) => sum + d.minutes, 0);
  const exam = target.kind === '考试';
  const conflict = chosen.map((s, i) => validateTime(s, target, [], chosen.slice(0, i), now)).find(Boolean);
  function adjust(d: Session) {
    const other = chosen.filter((s) => s.key !== d.key);
    sheet(
      '调整复习时间',
      <SlotEditor
        target={target}
        other={other}
        initial={d}
        apply={(slot) => {
          setChanges((values) => ({ ...values, [d.key]: slot }));
          setSkipped((ids) => ids.filter((k) => k !== d.key));
        }}
      />,
      's',
    );
  }
  function commit() {
    const events = confirmedReviews(data(), target, ids, chosen);
    update((d) => {
      d.events.push(...events);
    });
    dismiss();
    go({ screen: 'schedule', day: events[0].date });
    toast('已加入 ' + events.length + ' 段复习，共 ' + minutes + ' 分钟', 'ok', {
      label: '第一段',
      fn: () => onOpen(events[0].id),
    });
  }
  const booked = existing.length > 0 && (
    <details className="prep-booked" open={!drafts.length}>
      <summary>
        <Check size={16} />
        已安排 {existing.length} 段，不重复添加
        <ChevronDown size={15} />
      </summary>
      {existing.map((e) => (
        <Row
          key={e.id}
          icon={CalendarClock}
          title={e.title}
          sub={relativeDay(e.date) + ' ' + e.time + '–' + e.end + (e.completed ? ' · 已完成' : '')}
          onClick={() => onOpen(e.id)}
        />
      ))}
    </details>
  );
  if (!drafts.length) {
    if (!candidates.length && booked) return booked;
    if (!candidates.length)
      return (
        <Empty
          icon={FileQuestion}
          title="这些讲次暂时没有待复习内容"
          detail="只安排考前到期的卡片、需要重试的练习和未解疑问。"
        >
          <Btn tone="soft" onClick={() => proposals(first)}>
            从课件出题
          </Btn>
        </Empty>
      );
    const next = candidates[0];
    return (
      <>
        {booked}
        <Empty
          icon={Clock3}
          title="找不到连续 10 分钟的空档"
          detail={
            '只检查临近' +
            target.kind +
            '的 14 天，避开夜间和已有日程，开始前留出 15 分钟。可以直接回看这一页。'
          }
        >
          <Btn tone="soft" icon={BookOpen} onClick={() => openLesson(next.lesson, { page: next.page })}>
            回到 P{next.page + 1} 原页
          </Btn>
        </Empty>
      </>
    );
  }
  return (
    <Form
      className="prep-drafts"
      icon={CalendarPlus}
      label={'加入 ' + chosen.length + ' 段复习'}
      disabled={!chosen.length || !!conflict}
      extra={
        <Btn tone="quiet" onClick={() => close()}>
          取消
        </Btn>
      }
      onSubmit={commit}
    >
      <div className="prep-summary">
        <b>建议安排</b>
        <span aria-live="polite">
          {chosen.length} 段 · 共 {minutes} 分钟
        </span>
      </div>
      <ol className="prep-list">
        {rows.map((s) => (
          <li key={s.key} className={skipped.includes(s.key) ? 'is-skipped' : ''}>
            <label>
              <input
                aria-label={'复习 ' + s.title}
                type="checkbox"
                checked={!skipped.includes(s.key)}
                onChange={(e) =>
                  setSkipped(
                    e.currentTarget.checked ? skipped.filter((k) => k !== s.key) : [...skipped, s.key],
                  )
                }
              />
              <span className="prep-item">
                <small>
                  <Badge tone={s.rank === 0 ? 'rose' : s.rank === 1 ? 'peach' : 'iris'}>P{s.page + 1}</Badge>
                  <span>{s.section}</span>
                </small>
                <b>{s.title}</b>
                <span className="prep-why">{s.reason}</span>
              </span>
            </label>
            <button
              className="prep-time"
              type="button"
              aria-label={'调整时间 · ' + s.title}
              onClick={() => adjust(s)}
            >
              <span>
                {relativeDay(s.date, dayOf(now))} · {s.minutes} 分钟
              </span>
              <b>
                {s.time}–{slotEnd(s)}
              </b>
              <Edit3 size={15} />
            </button>
          </li>
        ))}
      </ol>
      <ErrorLine message={conflict} />
      {booked}
      <small className="sub prep-rule">
        {drafts.length < Math.min(4, candidates.length)
          ? '空档不足，已优先安排最需要回看的内容。'
          : candidates.length > 4
            ? '先安排优先级最高的 4 页。'
            : ''}
        已避开现有日程，仅用 08:00–21:30 的空档，{exam ? '考前' : '实验前'}留出 15 分钟。
      </small>
    </Form>
  );
}

function SlotEditor({
  target,
  initial,
  other,
  apply,
}: {
  target: Activity;
  initial: Session;
  other: Slot[];
  apply: (s: Slot) => void;
}) {
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [minutes, duration] = useState(String(initial.minutes));
  const slot = { date, time, minutes: +minutes };
  const problem = validateTime(slot, target, data().events, other, new Date());
  return (
    <Form
      label="应用到预览"
      disabled={!!problem}
      extra={
        <Btn tone="quiet" onClick={() => close()}>
          取消
        </Btn>
      }
      onSubmit={() => {
        const error = validateTime(slot, target, data().events, other, new Date());
        if (error) throw Error(error);
        apply(slot);
      }}
    >
      <b>{initial.title}</b>
      <div className="split prep-fields">
        <Field label="复习日期">
          <input
            required
            type="date"
            min={today()}
            max={target.date}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field label="开始时间">
          <input required type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      <div className="prep-length">
        <b>时长（分钟）</b>
        <Segments label="复习时长" value={minutes} onChange={duration} options={['10', '15', '20', '25']} />
      </div>
      {problem ? (
        <ErrorLine message={problem} />
      ) : (
        <small className="sub">预计 {slotEnd(slot)} 结束，未与其他安排冲突。</small>
      )}
    </Form>
  );
}
