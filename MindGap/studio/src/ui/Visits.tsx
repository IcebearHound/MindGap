import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Clock3, Headphones, List, Plus, Route, Trash2 } from 'lucide-react';
import { type Lesson, type Visit, checkVisits } from '../core/model.ts';
import { change, getLesson } from '../core/vault.ts';
import { chronology, intervalFor, pageAt, segmentAt, segmentsOf } from '../core/timeline.ts';
import { currentPlace, pause, seek, persistPlayhead, isBusy, player } from '../core/media.ts';
import { clock, parseTime, excerpt, precise } from '../core/time.ts';
import { sheet, dismiss, toast } from '../core/navigation.ts';
import { Badge, Btn, Callout, Field, Form, IconBtn, Row, Section, confirmAction } from './common.tsx';
import { jumpTime } from './Notes.tsx';

export function visitEditor(l: Lesson, page: number) {
  if (isBusy() || !l.audio) return;
  pause();
  sheet('翻页轨迹', <Visits l={getLesson(l.id)} page={page} />, 'l');
}
// Edits are staged in the dialog. Only the explicit save replaces the
// projection, and the last version stays reachable via Undo.
function Visits({ l, page }: { l: Lesson; page: number }) {
  const now = currentPlace(l).time;
  const active = intervalFor(l, page, now);
  const track = chronology(l);
  const [index, setIndex] = useState(active?.index ?? -1);
  const [time, stamp] = useState(precise(active?.start ?? now));
  const [choice, select] = useState(page);
  const [all, show] = useState(true);
  const [offset, from] = useState(Math.floor((active?.index ?? segmentAt(l, now).index) / 20) * 20);
  const rows = all ? track : segmentsOf(l, page);
  const entry = track[index];
  const last = entry && index === 0;
  const occurrences = useMemo(() => new Set(track.map((x) => x.page)).size, [track]);
  function choose(k: number) {
    setIndex(k);
    select(track[k]?.page ?? page);
    stamp(precise(track[k]?.start ?? now));
  }
  function apply(next: Visit[] | undefined, start: number) {
    if (isBusy() || getLesson(l.id).audio !== l.audio || getLesson(l.id).projection !== l.projection)
      throw Error('录音或翻页轨迹已变化，请重新打开。');
    if (next) checkVisits(next, l.slides.length, l.duration);
    const write = (projection: Visit[] | undefined, anchors: Lesson['anchors'], t: number) => {
      const test = { ...l, projection, anchors };
      const target = pageAt(test, t);
      change(l.id, (x) => {
        if (projection) x.projection = projection;
        else delete x.projection;
        x.anchors = anchors;
        x.pos = t;
        x.page = target;
      });
      if (player().id === l.id) {
        pause();
        seek(t, target);
        persistPlayhead();
      }
    };
    write(next, {}, start);
    dismiss();
    const after = getLesson(l.id);
    toast(next ? '翻页轨迹已保存。时间点与固定页笔记均保留。' : '已按课件顺序重新对齐。', 'ok', {
      label: '撤销',
      fn: () => {
        const current = getLesson(l.id);
        if (
          current.audio !== after.audio ||
          current.projection !== after.projection ||
          current.anchors !== after.anchors ||
          isBusy()
        ) {
          toast('轨迹已发生变化，不能直接撤销。', 'info');
          return;
        }
        write(l.projection, l.anchors, now);
      },
    });
  }
  function snapshot() {
    return track.map((r, i) => ({ page: r.page, start: i === 0 ? 0 : r.start }));
  }
  function save() {
    const next = snapshot();
    const start = last ? 0 : entry && time === precise(entry.start) ? entry.start : parseTime(time);
    const update = { page: choice, start };
    if (index < 0) {
      if (next.some((x) => Math.abs(x.start - start) < 0.0005))
        throw Error('这个时刻已有翻页记录，可在下方选择并修改。');
      next.push(update);
      next.sort((a, b) => a.start - b.start);
    } else next[index] = update;
    apply(next, start);
  }
  return (
    <Form
      protect
      label={index < 0 ? '加入翻页' : '保存轨迹'}
      onSubmit={save}
      extra={
        index > 0 ? (
          <Btn
            small
            tone="quiet"
            icon={Trash2}
            onClick={() =>
              confirmAction(
                '移除这次翻页？',
                '这段录音会归入上一段，原有笔记与照片仍然保留。',
                () => {
                  apply(
                    snapshot().filter((_, k) => k !== index),
                    entry.start,
                  );
                },
                '移除翻页',
              )
            }
          >
            移除此段
          </Btn>
        ) : null
      }
    >
      <Callout icon={Route}>
        <b>
          {track.length} 段 · 讲到 {occurrences} / {l.slides.length} 页
        </b>
        <p>
          {l.projection
            ? '按翻页先后回听。同一页可有多段录音，未翻到的页不占用时长。'
            : '保存后以这里的时间为准，现有自动匹配也会固定。遇到老师跳页、回讲时，可按实际顺序插入。'}
        </p>
      </Callout>
      <div className="between wrap">
        <h3>{entry ? '第 ' + (index + 1) + ' 段' : '新翻页'}</h3>
        {entry && (
          <Btn small icon={Plus} onClick={() => choose(-1)}>
            插入翻页
          </Btn>
        )}
      </div>
      <div className="split">
        <Field label="显示课件">
          <select aria-label="轨迹页码" value={choice} onChange={(e) => select(Number(e.target.value))}>
            {l.slides.map((s, k) => (
              <option key={k} value={k}>
                P{k + 1} · {excerpt(s.title, 23)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="起点" hint={last ? '第一段始于录音开头' : entry ? '须在相邻两段之间' : '分:秒 或秒数'}>
          <input
            aria-label="翻页起点"
            required
            value={last ? '00:00' : time}
            disabled={!!last}
            onChange={(e) => stamp(e.target.value)}
          />
        </Field>
      </div>
      <div className="actions">
        {entry && (
          <Btn small tone="soft" icon={Headphones} onClick={() => jumpTime(l, entry.start, entry.page)}>
            回听此段 · {clock(entry.start)}
          </Btn>
        )}
        {!last && (
          <Btn small icon={Clock3} onClick={() => stamp(precise(now))}>
            用当前时刻 · {clock(now)}
          </Btn>
        )}
      </div>
      <Section title={all ? '按时间查看' : 'P' + (page + 1) + ' 的录音'} count={rows.length}>
        <Btn
          icon={List}
          small
          tone="quiet"
          onClick={() => {
            from(0);
            show(!all);
          }}
        >
          {all ? '只看 P' + (page + 1) : '全部翻页'}
        </Btn>
      </Section>
      <div className="choices-scroll visit-rows">
        {rows.slice(offset, offset + 20).map((r) => (
          <Row
            key={r.index}
            active={r.index === index}
            lead={<Badge tone={r.index === index ? l.tone : 'gray'}>P{r.page + 1}</Badge>}
            title={excerpt(l.slides[r.page].title, 38)}
            sub={precise(r.start) + ' – ' + precise(r.end)}
            onClick={() => choose(r.index)}
          />
        ))}
        {!rows.length && <small className="sub">还没翻到这页，可在上方补充时刻。</small>}
      </div>
      {rows.length > 20 && (
        <div className="between">
          <IconBtn icon={ArrowLeft} label="前 20 段" disabled={!offset} onClick={() => from(offset - 20)} />
          <small>
            {offset + 1} – {Math.min(rows.length, offset + 20)} / {rows.length}
          </small>
          <IconBtn
            icon={ArrowRight}
            label="后 20 段"
            disabled={offset + 20 >= rows.length}
            onClick={() => from(offset + 20)}
          />
        </div>
      )}
      {l.projection && (
        <button
          className="link"
          type="button"
          onClick={() =>
            confirmAction(
              '重新自动对齐？',
              '将移除本次翻页轨迹，按课件页序、转写和录音长度重新分段。照片和笔记的时刻不变。',
              () => apply(undefined, now),
              '按页序重新对齐',
            )
          }
        >
          改用自动对齐
        </button>
      )}
    </Form>
  );
}
