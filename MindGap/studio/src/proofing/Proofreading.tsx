import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Pause,
  PencilLine,
  Play,
  RotateCcw,
  Search,
  SkipForward,
  X,
} from 'lucide-react';
import type { Cue, Lesson } from '../core/model.ts';
import { close } from '../core/navigation.ts';
import { clock } from '../core/time.ts';
import { pageAt, timeline } from '../core/timeline.ts';
import { Btn, Empty, ErrorLine, Field, IconBtn, Segments, useLayer } from '../ui/common.tsx';
import { useClip } from './audio.ts';
import { useLessonAudio } from '../pwa/status.ts';
import { prepare, type Report } from './matcher.ts';
import { keyOf, mergeProofs, overlaps, search, usable, type Change } from './patches.ts';
import './proofing.css';

type Props = { lesson: Lesson; onSave: (cues: Cue[]) => void | Promise<void> };
type Mode = '建议听校' | '手动查词';
function vocabulary(lesson: Lesson, stamp?: number) {
  const words = new Set<string>();
  const add = (s: string) => {
    if (s && s.length <= 24 && words.size < 6) words.add(s);
  };
  if (stamp !== undefined) {
    const page = lesson.slides[pageAt(lesson, stamp)];
    const local = page.title + '\n' + page.text.slice(0, 3000);
    for (const match of local.matchAll(/\b[A-Za-z][\w]{1,23}\b/g)) add(match[0]);
    for (const t of lesson.terms.slice(0, 240)) if (local.includes(t.term)) add(t.term);
  }
  for (const t of lesson.terms.slice(0, 24)) add(t.term);
  return [...words];
}
function useAdvice(lesson: Lesson) {
  const [report, setReport] = useState<(Report & { error?: boolean }) | null>(null);
  useEffect(() => {
    if (!lesson.cues.some((c) => c.origin === 'asr')) {
      setReport({ rows: [], limited: false });
      return;
    }
    let worker: Worker | undefined;
    const failed = () => {
      setReport({ rows: [], limited: false, error: true });
      worker?.terminate();
    };
    try {
      worker = new Worker(new URL('./proof.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => {
        if (e.data.error) failed();
        else {
          setReport(e.data);
          worker?.terminate();
        }
      };
      worker.onerror = failed;
      worker.postMessage({
        material: prepare(lesson, timeline(lesson)),
        base: new URL('./', document.baseURI).href,
      });
    } catch {
      failed();
    }
    return () => worker?.terminate();
  }, [lesson]);
  return report;
}

function Comparison({ text, edits }: { text: string; edits: Change[] }) {
  return (
    <div className="pr-comparison">
      {[false, true].map((after) => (
        <div key={String(after)} className={after ? 'pr-new' : 'pr-old'}>
          <span>{after ? '改后' : '原句'}</span>
          <p>
            {edits.map((m, i) => {
              const prev = i ? edits[i - 1].offset + edits[i - 1].from.length : 0;
              const lead = text.slice(prev, m.offset);
              const rest = i === edits.length - 1 ? text.slice(m.offset + m.from.length) : '';
              return (
                <Fragment key={keyOf(m)}>
                  {lead.length > 72 ? (i ? lead.slice(0, 28) : '') + '…' + lead.slice(-34) : lead}
                  <mark>{after ? m.to || '待填写' : m.from}</mark>
                  {rest.length > 72 ? rest.slice(0, 34) + '…' : rest}
                </Fragment>
              );
            })}
          </p>
        </div>
      ))}
    </div>
  );
}

function grouped(selected: Change[]) {
  const groups = new Map<number, Change[]>();
  for (const row of selected) {
    if (!groups.has(row.cue)) groups.set(row.cue, []);
    groups.get(row.cue)!.push(row);
  }
  return [...groups];
}

export function Proofreading({ lesson, onSave }: Props) {
  // The sheet holds a snapshot. Never carry selections across two snapshots.
  return <ProofSheet key={lesson.id} lesson={lesson} onSave={onSave} />;
}

function ProofSheet({ lesson, onSave }: Props) {
  const audio = useLessonAudio(lesson);
  const id = useLayer(),
    clip = useClip(lesson),
    advice = useAdvice(lesson);
  const [mode, setMode] = useState<Mode>(),
    [review, setReview] = useState(false);
  const [find, setFind] = useState(''),
    [replacement, setReplacement] = useState('');
  const [limit, setLimit] = useState(8);
  const [editing, setEditing] = useState('');
  const [custom, setCustom] = useState<Record<string, { value: string; base: string }>>({});
  const [picked, setPicked] = useState<Change[]>([]),
    [ignored, setIgnored] = useState<string[]>([]);
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  const top = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLInputElement>(null);
  const eligible = useMemo(
    () => lesson.cues.flatMap((c, i) => (c.origin === 'manual' || !c.text.trim() ? [] : [i])),
    [lesson],
  );
  const selected = useMemo(() => new Map(picked.map((m) => [keyOf(m), m])), [picked]);
  const matches = useMemo(
    () => search(lesson.cues, find, replacement, Math.max(100, limit)),
    [lesson, find, replacement, limit],
  );
  const sorted = useMemo(() => [...picked].sort((a, b) => a.cue - b.cue || a.offset - b.offset), [picked]);
  const isAuto = (mode ?? (!advice || advice.rows.length ? '建议听校' : '手动查词')) === '建议听校';
  const proposals = isAuto ? (advice?.rows ?? []) : matches.rows;
  const active = proposals.filter((m) => !ignored.includes(keyOf(m)));
  // ASR frequently starts a little before the manually marked page turn.
  const first = lesson.cues[matches.rows[0]?.cue];
  const stamp = first ? (first.start + first.end) / 2 : undefined;
  const hints = useMemo(() => vocabulary(lesson, stamp), [lesson, stamp]);
  function reset() {
    clip.stop();
    setError('');
    setEditing('');
    setLimit(8);
    top.current?.scrollIntoView({ block: 'start' });
  }
  function changeQuery(value: string) {
    setFind(value);
    setEditing('');
    setLimit(8);
    clip.stop();
  }
  function toggle(m: Change) {
    const key = keyOf(m);
    if (selected.has(key)) setPicked(picked.filter((row) => keyOf(row) !== key));
    else if (usable(m)) setPicked([...picked, m]);
  }
  function playback(i: number) {
    const cue = lesson.cues[i],
      playing = i === clip.playing;
    const stamp = clock(cue.start);
    if (!audio) return <span className="pr-stamp">{stamp}</span>;
    return (
      <button
        type="button"
        className="pr-play"
        aria-pressed={playing}
        aria-label={(playing ? '停止回听 ' : '回听 ') + stamp}
        onClick={() => void clip.play(i)}
      >
        {playing ? <Pause size={14} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
        {playing ? '停止' : stamp}
        {!playing && cue.end - cue.start > 15 && <small>前 15 秒</small>}
      </button>
    );
  }
  function candidate(row: Change) {
    const key = keyOf(row),
      ready = selected.get(key),
      open = editing === key;
    const m = { ...row, to: ready?.to ?? (custom[key]?.base === row.to ? custom[key].value : row.to) };
    const blocked = !ready && picked.some((entry) => overlaps(entry, m));
    const edit = (value: string) => {
      if (ready) toggle(m);
      setCustom({ ...custom, [key]: { value, base: row.to } });
    };
    const stamp = clock(m.stamp);
    return (
      <article className={'pr-row' + (ready ? ' chosen' : '')} key={key}>
        <div className="pr-head">
          <label className="pr-pick">
            <input
              type="checkbox"
              checked={!!ready}
              aria-label={'选用 ' + stamp + ' ' + m.from + ' 改为 ' + m.to}
              disabled={blocked || !usable(m)}
              onChange={() => toggle(m)}
            />
            {ready ? '已选' : '选用'}
          </label>
          {playback(m.cue)}
          <span className="grow" />
          <button
            type="button"
            className="pr-tool"
            aria-label={open ? '收起编辑' : '编辑替换词'}
            aria-expanded={open}
            onClick={() => setEditing(open ? '' : key)}
          >
            <PencilLine size={16} />
            <span>{open ? '收起' : '编辑'}</span>
          </button>
          <button
            type="button"
            className="pr-tool"
            aria-label="略过这处"
            onClick={() => {
              if (ready) toggle(m);
              if (clip.playing === m.cue) clip.stop();
              setIgnored([...ignored, key]);
              setEditing('');
            }}
          >
            <SkipForward size={16} />
            <span>略过</span>
          </button>
        </div>
        <Comparison text={lesson.cues[m.cue].text} edits={[m]} />
        {open && (
          <div className="pr-editor">
            <input
              autoFocus
              maxLength={96}
              aria-label="单独修改替换词"
              placeholder="正确写法"
              value={m.to}
              onChange={(e) => edit(e.target.value)}
            />
            {m.to !== row.to && row.to && (
              <IconBtn label="恢复初始建议" icon={RotateCcw} onClick={() => edit(row.to)} />
            )}
            <Btn small tone="soft" onClick={() => setEditing('')}>
              完成
            </Btn>
          </div>
        )}
        {blocked && <small className="sub">和已选内容重叠，请先取消另一处。</small>}
        {ready && !isAuto && m.to !== row.to && (
          <small className="sub">已选项保留原预览，点编辑可单独更改。</small>
        )}
        {m.evidence && (
          <div className="pr-source">
            <div>
              <b>{m.evidence.label}</b>
              {m.evidence.quote}
            </div>
            <small>
              {m.to === row.to ? m.evidence.reason : '原建议为「' + row.to + '」，当前预览使用你填写的词。'}
            </small>
          </div>
        )}
      </article>
    );
  }
  async function save() {
    if (!picked.length || saving) return;
    clip.stop();
    setError('');
    setSaving(true);
    try {
      await onSave(mergeProofs(lesson.cues, sorted));
      if (id) close(id);
      else {
        setReview(false);
        setPicked([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '暂未保存，请重试。');
    } finally {
      setSaving(false);
    }
  }

  if (!eligible.length)
    return (
      <Empty
        icon={Check}
        title={lesson.cues.length ? '这些转写已经过人工校订' : '还没有课堂转写'}
        detail={lesson.cues.length ? '如要修改，请在转写列表中单独编辑。' : '先在本机转写录音或导入字幕。'}
      />
    );

  return (
    <div className="pr-sheet" ref={top}>
      {review ? (
        <div>
          <div className="pr-summary">
            <h3>确认这 {picked.length} 处修改</h3>
            <p className="sub">保留原声位置和最初转写，不把整句标为已校订。</p>
          </div>
          {grouped(sorted).map(([cue, edits]) => (
            <article className="pr-row" key={cue}>
              <div className="pr-head">
                {playback(cue)}
                <small className="sub">第 {cue + 1} 句</small>
              </div>
              <Comparison text={lesson.cues[cue].text} edits={edits} />
              <div className="actions">
                {edits.map((m) => (
                  <button
                    type="button"
                    className="pr-omit"
                    disabled={saving}
                    aria-label={'移除 ' + m.from + ' 改为 ' + m.to}
                    key={keyOf(m)}
                    onClick={() => {
                      toggle(m);
                      if (picked.length === 1) {
                        reset();
                        setReview(false);
                      }
                    }}
                  >
                    {m.from} → {m.to}
                    <X size={14} />
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <>
          <div className="pr-switch">
            <Segments<Mode>
              label="听校方式"
              value={isAuto ? '建议听校' : '手动查词'}
              onChange={(v) => {
                reset();
                setMode(v);
              }}
              options={['建议听校', { id: '手动查词', label: '手动查词', icon: Search }]}
            />
            {ignored.length > 0 && (
              <button className="link" type="button" onClick={() => setIgnored([])}>
                恢复略过 ({ignored.length})
              </button>
            )}
          </div>
          {isAuto ? (
            <div className="pr-intro" role="status">
              {!advice
                ? '正在对照课件、词条和校订记录…'
                : advice.error
                  ? '暂时无法对照读音，请使用手动查词。'
                  : active.length
                    ? (audio ? '回听后勾选要修改的词。' : '对照原文，逐处勾选要修改的词。') +
                      '建议不会自动写入。'
                    : advice.rows.length
                      ? '建议已略过。可恢复查看，或手动查词。'
                      : lesson.cues.some((c) => c.origin === 'asr')
                        ? '没有足够依据提出改词建议。可手动查找需要校订的词。'
                        : '只有本机转写提供自动建议。这份字幕可以手动查词。'}
              {advice?.limited && <small>本课材料较多，仅列出部分建议。手动查词可检索所有未校订语句。</small>}
            </div>
          ) : (
            <>
              <div className="pr-search">
                <Field label="查找">
                  <input
                    type="search"
                    placeholder="听错的词"
                    maxLength={96}
                    value={find}
                    onChange={(e) => changeQuery(e.target.value)}
                  />
                </Field>
                <ArrowRight size={17} className="dim" />
                <Field label="改为">
                  <input
                    placeholder="正确写法"
                    ref={target}
                    maxLength={96}
                    value={replacement}
                    onChange={(e) => setReplacement(e.target.value)}
                  />
                </Field>
              </div>
              {find.trim() && hints.length > 0 && (
                <div className="pr-hints">
                  <small>填入课程用词</small>
                  {hints.map((t) => (
                    <button type="button" key={t} onClick={() => setReplacement(t)}>
                      {t}
                    </button>
                  ))}
                </div>
              )}
              {!find.trim() ? (
                <>
                  <div className="pr-intro">
                    {advice?.error
                      ? '暂时无法对照读音。'
                      : advice && !advice.rows.length && lesson.cues.some((c) => c.origin === 'asr')
                        ? '未找到证据充分的同音词。'
                        : ''}
                    输入原词逐处预览，或直接选一句来改。
                  </div>
                  <div>
                    {eligible.slice(0, limit).map((i) => (
                      <div key={i} className="pr-browse">
                        {playback(i)}
                        <p>{lesson.cues[i].text}</p>
                        <IconBtn
                          icon={PencilLine}
                          label={'修改第 ' + (i + 1) + ' 句'}
                          onClick={() => {
                            const s = lesson.cues[i].text.slice(0, 96);
                            changeQuery(s);
                            setReplacement(s);
                            reset();
                            target.current?.focus();
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="pr-intro" role="status">
                  {active.length
                    ? '找到 ' +
                      active.length +
                      (matches.more ? ' 处以上' : ' 处') +
                      '。' +
                      (!replacement.trim()
                        ? '请填写替换词。'
                        : find === replacement
                          ? '请修改为不同的文字。'
                          : '仅勾选的项目会写入。')
                    : proposals.length
                      ? '这些匹配已略过。'
                      : '没有找到匹配的未校订语句。请检查原词、字母大小写和空格。'}
                </div>
              )}
            </>
          )}
          {active.length > 0 && <div>{active.slice(0, limit).map(candidate)}</div>}
          {(active.length > limit ||
            (!isAuto && (!find.trim() ? eligible.length > limit : matches.more))) && (
            <Btn small tone="quiet" icon={ChevronDown} onClick={() => setLimit(limit + 12)}>
              查看更多
            </Btn>
          )}
        </>
      )}
      <div className="pr-foot">
        <ErrorLine message={error || clip.error} />
        <div className="between">
          {review ? (
            <>
              <Btn
                small
                tone="quiet"
                disabled={saving}
                icon={ArrowLeft}
                onClick={() => {
                  reset();
                  setReview(false);
                }}
              >
                继续听校
              </Btn>
              <Btn tone="accent" icon={Check} spin={saving} onClick={() => void save()}>
                确认保存 {picked.length} 处
              </Btn>
            </>
          ) : (
            <>
              <span className="pr-count" role="status">
                已选 <b>{picked.length}</b> 处
              </span>
              <Btn
                tone="accent"
                disabled={!picked.length}
                onClick={() => {
                  reset();
                  setReview(true);
                }}
              >
                核对所选 <ArrowRight size={16} />
              </Btn>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
