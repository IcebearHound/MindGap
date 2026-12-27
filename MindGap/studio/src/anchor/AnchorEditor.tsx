import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronUp, Clock3, History, Target, Unlink } from 'lucide-react';
import { currentPlace, persistPlayhead, player, seek } from '../core/media.ts';
import { type Lesson, noteLabels } from '../core/model.ts';
import { close, toast, work } from '../core/navigation.ts';
import { clamp, clock, excerpt, parseTime, precise } from '../core/time.ts';
import { originLabel, pageAt, timeline } from '../core/timeline.ts';
import { change, getLesson } from '../core/vault.ts';
import { Badge, Btn, ErrorLine, Field, Form, IconBtn } from '../ui/common.tsx';
import { OriginalAudio } from '../ui/OriginalAudio.tsx';
import { visitEditor } from '../ui/Visits.tsx';
import {
  checkSource,
  cueWindow,
  type Draft,
  needsCheck,
  nextCheck,
  type Preview,
  previewAnchor,
} from './plan.ts';
import './editor.css';

type Props = { l: Lesson; page: number; reopen: (l: Lesson, page: number) => void };

export function AnchorEditor({ l, page, reopen }: Props) {
  const [selected, select] = useState(page);
  const rows = timeline(l);
  const next = nextCheck(rows, selected);
  const row = rows[selected];
  return (
    <div className="anchor-editor">
      <div className="anchor-target">
        <select aria-label="选择课件页" value={selected} onChange={(e) => select(+e.target.value)}>
          {l.slides.map((s, i) => (
            <option value={i} key={i}>
              P{i + 1}　{excerpt(s.title, 34)}
              {needsCheck(rows[i]) ? ' · 待核对' : ''}
            </option>
          ))}
        </select>
        {next != null && (
          <button type="button" className="link" onClick={() => select(next)}>
            下一处待核对 · P{next + 1} <ArrowRight size={15} />
          </button>
        )}
      </div>
      <div className="anchor-origin">
        <Badge tone={needsCheck(row) ? 'peach' : 'iris'}>{originLabel(row)}</Badge>
        <b>
          {precise(row.start)} – {precise(row.end)}
        </b>
        {row.method !== 'manual' && <span>{row.reason}</span>}
      </div>
      <EditStart key={selected} l={l} page={selected} reopen={reopen} />
    </div>
  );
}

function usePreview(l: Lesson, page: number, draft: Draft) {
  // Don't re-align a long lecture or reload its audio on each keystroke.
  const [typed, settle] = useState<string>();
  const typing = typeof draft === 'string' && draft !== typed;
  useEffect(() => {
    if (!typing) return;
    const id = window.setTimeout(() => settle(draft), 220);
    return () => window.clearTimeout(id);
  }, [draft, typing]);
  return useMemo(() => {
    if (typing) return {};
    try {
      return { plan: previewAnchor(l, page, draft) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : '无法预览这次校正。' };
    }
  }, [l, page, draft, typing]);
}

function EditStart({ l, page, reopen }: Props) {
  const row = timeline(l)[page];
  const [draft, set] = useState<Draft>(row.start);
  const [offset, shift] = useState<number>();
  const [match, listenMatch] = useState(false);
  const { plan, error } = usePreview(l, page, draft);
  const time = plan?.start ?? (typeof draft === 'number' ? draft : row.start);
  const value = typeof draft === 'string' ? draft : precise(time);
  const current = currentPlace(l).time;
  const before = Object.entries(l.anchors)
    .filter(([n]) => +n < page)
    .at(-1);
  const later = Object.entries(l.anchors).find(([n]) => +n > page);
  const range = cueWindow(l.cues, time, offset);
  function choose(t: Draft, first?: number) {
    set(t);
    shift(first);
    listenMatch(false);
  }
  function nudge(delta: number) {
    const t = typeof draft === 'string' ? parseTime(draft) : time;
    choose(clamp(t + delta, 0, l.duration));
  }
  function apply() {
    if (!plan) return false;
    checkSource(l, getLesson(l.id));
    change(l.id, (x) => {
      x.anchors = plan.proposed.anchors;
    });
    if (player().id === l.id) {
      seek(plan.start, page);
      persistPlayhead();
    }
    const next = plan.next;
    toast(
      'P' + (page + 1) + (draft == null ? ' 已恢复自动对齐。' : ' 起点已固定。'),
      'ok',
      next == null ? undefined : { label: '核对 P' + (next + 1), fn: () => reopen(getLesson(l.id), next) },
    );
  }
  return (
    <div className={l.cues.length ? 'anchor-columns' : ''}>
      {l.cues.length > 0 && (
        <div>
          <div className="between wrap">
            <b>点选本页第一句</b>
            <div className="anchor-nav">
              <IconBtn
                label="更早的字幕"
                icon={ChevronUp}
                disabled={!range.first}
                onClick={() => shift(range.previous)}
              />
              <span aria-live="polite">
                {range.first + 1}–{range.end} / {l.cues.length}
              </span>
              <IconBtn
                label="更晚的字幕"
                icon={ChevronDown}
                disabled={range.end === l.cues.length}
                onClick={() => shift(range.next)}
              />
            </div>
          </div>
          <div className="anchor-cues">
            {l.cues.slice(range.first, range.end).map((c, i) => (
              <button
                type="button"
                key={range.first + i}
                aria-pressed={!!plan && c.start === time}
                onClick={() => choose(c.start, range.first)}
              >
                <span>
                  <time>{precise(c.start)}</time>
                  <small>{c.start === row.start ? '原起点' : '原 P' + (pageAt(l, c.start) + 1)}</small>
                </span>
                <span>{excerpt(c.text, 180)}</span>
                {plan && c.start === time && <Check size={17} />}
              </button>
            ))}
          </div>
          {range.away && (
            <button type="button" className="link" onClick={() => shift(undefined)}>
              回到 {precise(time)} 附近
            </button>
          )}
        </div>
      )}
      <div className="anchor-choices">
        {l.audio && !error && (
          <div className="anchor-listen">
            {plan && <OriginalAudio l={match ? l : plan.proposed} time={match ? row.evidenceAt! : time} />}
            {plan && row.evidenceAt != null && row.evidenceAt !== time && (
              <button type="button" className="link" onClick={() => listenMatch(!match)}>
                {match ? '切回所选起点 · ' + precise(time) : '回听匹配位置 · ' + precise(row.evidenceAt)}
              </button>
            )}
          </div>
        )}
        <Form
          label={draft == null ? '恢复自动对齐' : '固定本页起点'}
          icon={draft == null ? Unlink : Target}
          disabled={!plan}
          onSubmit={apply}
          extra={
            l.anchors[page] != null && (
              <Btn small tone="quiet" onClick={() => choose(draft == null ? row.start : undefined)}>
                {draft == null ? '返回调整' : '取消固定'}
              </Btn>
            )
          }
        >
          {draft != null && (
            <>
              <Field
                label="本页从何时开始"
                hint={
                  (before ? '晚于 P' + (+before[0] + 1) + ' 的 ' + precise(before[1]) + '，' : '') +
                  (later
                    ? '早于 P' + (+later[0] + 1) + ' 的 ' + precise(later[1])
                    : '早于录音末尾 ' + precise(l.duration))
                }
              >
                <input
                  required
                  value={value}
                  placeholder="分:秒或秒数"
                  onChange={(e) => choose(e.target.value)}
                />
              </Field>
              <div className="actions">
                <Btn small icon={Clock3} onClick={() => choose(current)}>
                  使用当前时刻 · {clock(current)}
                </Btn>
                {[-1, 1].map((delta) => (
                  <Btn small key={delta} onClick={() => work(() => nudge(delta))}>
                    {delta > 0 ? '+1 秒' : '−1 秒'}
                  </Btn>
                ))}
              </div>
            </>
          )}
          <div aria-live="polite">
            {plan ? (
              <Impact plan={plan} page={page} original={row.start} />
            ) : error ? (
              <ErrorLine message={error} />
            ) : (
              <small className="sub">正在核对变动…</small>
            )}
          </div>
        </Form>
      </div>
      {l.audio && l.slides.length > 1 && (
        <button
          type="button"
          className="link anchor-track"
          onClick={() => {
            close();
            visitEditor(l, page);
          }}
        >
          <History size={16} /> 老师跳页或回讲？编辑翻页轨迹
        </button>
      )}
    </div>
  );
}

function Impact({ plan, page, original }: { plan: Preview; page: number; original: number }) {
  const [limit, show] = useState(2);
  const { moves, locked, others, start } = plan;
  return (
    <div className="anchor-impact">
      <b>
        P{page + 1} 起点　{original !== start && precise(original) + ' → '}
        {precise(start)}
      </b>
      {others > 0 && <span>另有 {others} 页的起点会调整。</span>}
      <span>{moves.length ? moves.length + ' 条记录将换页' : '没有记录会换页'}</span>
      {moves.slice(0, limit).map(({ note, from, to }) => {
        const label = noteLabels[note.type];
        const text = note.text && note.text !== label ? note.text : note.ocr;
        return (
          <div key={note.id}>
            <b>
              {precise(note.time)}　P{from + 1} → P{to + 1}
            </b>
            <div>
              {label}
              {text && '　' + excerpt(text, 36)}
            </div>
          </div>
        );
      })}
      {moves.length > limit && (
        <button type="button" className="link" onClick={() => show(limit + 10)}>
          查看更多（还剩 {moves.length - limit} 条）
        </button>
      )}
      <small>记录时间不变。{locked ? locked + ' 条锁页记录留在原页。' : '锁定的页码不变。'}</small>
    </div>
  );
}
