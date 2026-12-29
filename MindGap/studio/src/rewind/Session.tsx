import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  Flag,
  List,
  NotebookPen,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import type { Note } from '../core/model.ts';
import { usePlayer } from '../core/media.ts';
import { close, sheet, toast, useUI, work } from '../core/navigation.ts';
import { openLesson } from '../core/open.ts';
import { pageOf } from '../core/timeline.ts';
import { clock, excerpt } from '../core/time.ts';
import { change, getLesson, useData } from '../core/vault.ts';
import { Btn, Empty, useDismissGuard, useLayer } from '../ui/common.tsx';
import { keyOf, promptFor, saveReflection, sessionViews, type Stop, type StopView } from './session.ts';
import { ReviewStop } from './ReviewStop.tsx';
import './rewind.css';

const idOf = ({ l, n }: StopView) => keyOf({ lesson: l.id, note: n.id });
type Draft = { text: string; saved?: Note };
const empty: Draft = { text: '' };

function Queue({
  rows,
  selected,
  pick,
  done,
}: {
  rows: StopView[];
  selected: string;
  pick: (row: StopView) => void;
  done: Set<string>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const current = rows.findIndex((row) => idOf(row) === selected);
  const [limit, more] = useState(40);
  const shown = Math.max(current + 1, limit);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector('button[aria-current=true]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return (
    <div className="rw-queue" ref={ref}>
      {rows.slice(0, shown).map((row, i) => {
        const { l, n } = row;
        const here = idOf(row) === selected;
        return (
          <button type="button" key={idOf(row)} aria-current={here} onClick={() => pick(row)}>
            <span className={'rw-number' + (n.solved ? ' solved' : '')}>
              {n.solved ? (
                <Check size={16} aria-label="已解决" />
              ) : done.has(idOf(row)) ? (
                <CircleDashed size={16} aria-label="稍后再看" />
              ) : (
                String(i + 1).padStart(2, '0')
              )}
            </span>
            <span>
              <b className="clamp">{excerpt(promptFor(l, n), 100)}</b>
              <small className="cut">
                {l.title} · P{pageOf(l, n) + 1}
                {(l.audio || l.cues.length > 0) && ' · ' + clock(n.time)}
              </small>
            </span>
          </button>
        );
      })}
      {shown < rows.length && (
        <Btn tone="quiet" onClick={() => more(shown + 40)}>
          再显示 40 条
        </Btn>
      )}
    </div>
  );
}

export default function Session({ order, sample }: { order: Stop[]; sample: boolean }) {
  const layer = useLayer();
  const active = useUI((s) => s.layers.at(-1)?.id === layer);
  const busy = usePlayer((p) => p.recording !== 'off');
  const w = useData();
  const rows = useMemo(() => sessionViews(w.lessons, order, sample), [w.lessons, order, sample]);
  const [key, focus] = useState(keyOf(order[0]));
  const [done, setDone] = useState(new Set<string>());
  const [finished, finish] = useState(false);
  const [drafts, update] = useState(new Map<string, Draft>());
  const current = rows.find((r) => idOf(r) === key);
  const draft = drafts.get(key) ?? empty;
  const dirty = !!draft.text.trim() && draft.text.trim() !== draft.saved?.text;
  const solved = rows.filter((r) => r.n.solved);
  const remaining = rows.filter((r) => !r.n.solved);
  const seen = rows.filter((r) => done.has(idOf(r)) || r.n.solved).length;
  const select = (r: StopView) => {
    focus(idOf(r));
    finish(false);
  };
  function write(value: Draft) {
    update((prev) => new Map(prev).set(key, value));
  }
  function save(resolve?: boolean) {
    if (!current || busy) throw Error('这处疑问暂时无法保存。');
    const { l, n } = current;
    let result: string | undefined;
    const live = getLesson(l.id);
    if (live.notes.find((x) => x.id === n.id) !== n) throw Error('疑问已更改，请先核对。');
    change(l.id, (x) => {
      const entry = x.notes.find((x) => x.id === n.id)!;
      if (dirty && resolve !== false) result = saveReflection(x, n, draft.text, draft.saved);
      if (resolve !== undefined) {
        entry.solved = resolve;
        entry.updated = Date.now();
      }
    });
    if (result) {
      const saved = getLesson(l.id).notes.find((r) => r.id === result)!;
      write({ text: saved.text, saved });
    }
  }
  function leave(next: () => void) {
    if (!dirty) return next();
    const confirm = sheet(
      '保留这次理解？',
      <div className="stack">
        <p>保存后，可以在当时那一页的笔记里找到自己的解释。关闭此提示可继续写。</p>
        <div className="between wrap">
          <Btn
            tone="quiet"
            onClick={() => {
              write(draft.saved ? { saved: draft.saved, text: draft.saved.text } : empty);
              close(confirm);
              next();
            }}
          >
            放弃更改
          </Btn>
          <Btn
            tone="accent"
            icon={NotebookPen}
            disabled={!current || busy}
            onClick={() =>
              work(() => {
                save();
                close(confirm);
                next();
              })
            }
          >
            保存并继续
          </Btn>
        </div>
      </div>,
      's',
    );
  }
  useDismissGuard(
    () => {
      if (!dirty) return true;
      leave(() => close(layer));
      return false;
    },
    () => dirty,
  );
  function advance(resolve: boolean) {
    if (!current) return;
    work(() => {
      if (dirty || resolve) save(resolve ? true : undefined);
      const checked = new Set(done).add(key);
      setDone(checked);
      const pending = (r: StopView) => !checked.has(idOf(r)) && !r.n.solved;
      const next = rows.slice(rows.indexOf(current) + 1).find(pending) ?? rows.find(pending);
      if (next) select(next);
      else finish(true);
    });
  }
  function choose(row: StopView) {
    if (!finished && key === idOf(row)) return;
    leave(() => select(row));
  }
  function menu() {
    const id = sheet(
      '本轮疑问',
      <Queue
        rows={rows}
        selected={finished ? '' : key}
        pick={(r) => {
          close(id);
          choose(r);
        }}
        done={done}
      />,
      's',
    );
  }
  const progress = (
    <>
      <span>{sample ? '示例疑问' : '本轮疑问'}</span>
      <b>
        已回顾 {seen} / {rows.length}
      </b>
    </>
  );
  if (!rows.length || busy) return <Empty title={busy ? '保存录音后再复盘' : '复盘的疑问已移除'} />;
  return (
    <div className="rewind">
      <aside className="rw-rail">
        <div className="rw-progress">
          <div>{progress}</div>
          <progress aria-label="已回顾的疑问" max={rows.length} value={seen} />
        </div>
        <Queue rows={rows} selected={finished ? '' : key} pick={choose} done={done} />
        <div className="rw-key">
          <span>
            <CheckCircle2 size={14} />
            已解决 {solved.length}
          </span>
          <span>
            <CircleDashed size={14} />
            稍后再看 {seen - solved.length}
          </span>
        </div>
      </aside>
      <div className="rw-main">
        <button type="button" className="rw-menu" aria-haspopup="dialog" onClick={menu}>
          <List size={18} />
          {progress}
          <ChevronRight size={15} />
        </button>
        {finished ? (
          <div className="rw-summary">
            <div className="rw-result">
              <CheckCircle2 size={40} />
            </div>
            <h2>{remaining.length ? '这一轮先到这里' : '本轮疑问已解决'}</h2>
            <p>
              手动解决 {solved.length} 处
              {remaining.length ? '，另有 ' + remaining.length + ' 处保留在待解决列表。' : '。'}
              {sample ? '示例练习不计入个人成绩。' : '只有实际作答才会计入练习记录。'}
            </p>
            <div className="rw-resume">
              {rows.slice(0, 40).map((r) => (
                <div key={idOf(r)}>
                  <button type="button" onClick={() => select(r)}>
                    {r.n.solved ? <CheckCircle2 size={17} /> : <Flag size={17} />}
                    <span className="cut">{promptFor(r.l, r.n)}</span>
                    <ChevronRight size={16} />
                  </button>
                  {r.n.solved && (
                    <Btn
                      small
                      tone="quiet"
                      icon={Undo2}
                      onClick={() =>
                        work(() => {
                          change(r.l.id, (x) => {
                            const n = x.notes.find((n) => n.id === r.n.id)!;
                            n.solved = false;
                            n.updated = Date.now();
                          });
                          toast('已恢复为待解决疑问。');
                        })
                      }
                    >
                      撤销解决
                    </Btn>
                  )}
                </div>
              ))}
              {rows.length > 40 && (
                <Btn tone="quiet" onClick={menu}>
                  查看全部 {rows.length} 处
                </Btn>
              )}
            </div>
            <div className="actions">
              {remaining.length > 0 && (
                <Btn
                  icon={RotateCcw}
                  onClick={() => {
                    setDone(new Set());
                    select(remaining[0]);
                  }}
                >
                  再看未解决的
                </Btn>
              )}
              <Btn tone="accent" icon={Check} onClick={() => close(layer)}>
                完成复盘
              </Btn>
            </div>
          </div>
        ) : current ? (
          <ReviewStop
            key={key}
            {...current}
            active={active}
            draft={draft.text}
            saved={draft.saved}
            dirty={dirty}
            write={(text) => write({ ...draft, text })}
            leave={leave}
            save={() =>
              work(() => {
                save();
                toast('已保存到这条疑问所在页的笔记。');
              })
            }
            undo={() => work(() => save(false))}
            advance={advance}
            jump={() =>
              leave(() =>
                openLesson(current.l, {
                  page: pageOf(current.l, current.n),
                  time: current.n.time,
                  tab: 'notes',
                  node: current.n.id,
                }),
              )
            }
          />
        ) : (
          <Empty title="这处疑问已移除">
            <Btn icon={ArrowRight} onClick={() => leave(() => select(rows[0]))}>
              继续复盘
            </Btn>
          </Empty>
        )}
      </div>
    </div>
  );
}
