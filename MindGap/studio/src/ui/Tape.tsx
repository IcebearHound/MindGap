import { memo, useMemo, useState, type CSSProperties } from 'react';
import {
  AudioLines,
  AudioWaveform,
  Camera,
  Check,
  ChevronRight,
  Clock3,
  FileAudio,
  FileText,
  Flag,
  Headphones,
  History,
  Link2,
  LoaderCircle,
  Mic,
  NotebookPen,
  Paperclip,
  Pause,
  PenLine,
  PencilLine,
  Play,
  Plus,
  Repeat1,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Square,
  Target,
  Unlink,
} from 'lucide-react';
import { type Lesson, type Cue, type Note, noteLabels } from '../core/model.ts';
import { change, getLesson } from '../core/vault.ts';
import { clock, parseTime, clamp, excerpt, precise } from '../core/time.ts';
import {
  anchorAt,
  timeline,
  originLabel,
  pageOf,
  chronology,
  intervalFor,
  segmentsOf,
  cuesAt,
  normalizeCues,
} from '../core/timeline.ts';
import { work, toast, sheet, close, pick } from '../core/navigation.ts';
import { isAndroid, platform } from '../core/native.ts';
import { windowsPhoto } from './Camera.tsx';
import {
  seek,
  playPause,
  loopPage,
  pause,
  player,
  persistPlayhead,
  usePlayer,
  setSpeed,
  loadTrack,
  playbackRates,
  toggleRecording,
  finishTake,
  isBusy,
  recover,
} from '../core/media.ts';
import { Btn, IconBtn, Row, Field, Form, Empty, Callout, ErrorLine, explain } from './common.tsx';
import {
  attach,
  confirmRecord,
  importCues,
  cueTypes,
  startASR,
  importAudio,
  audioTypes,
} from './Resources.tsx';
import { OriginalAudio } from './Memory.tsx';
import { Proofreading } from '../proofing/index.ts';
import { Rich } from './Rich.tsx';
import { noteEditor, jumpTime, stampDoubt, photoNote, drawNote, showNote } from './Notes.tsx';
import '../styles/tape.css';
import { visitEditor } from './Visits.tsx';
export function setAnchor(l: Lesson, i: number) {
  if (isBusy()) return toast('请在录音结束后校正页码。', 'info');
  if (l.projection) return visitEditor(l, i);
  pause();
  sheet('校正课件与录音', <AnchorEditor id={l.id} page={i} />);
}
function AnchorEditor({ id, page }: { id: string; page: number }) {
  const l = getLesson(id),
    [selected, select] = useState(page);
  const row = timeline(l)[selected];
  const [value, set] = useState(precise(timeline(l)[page].start));
  const fixed = l.anchors[selected] != null;
  const p = player();
  const current = p.id === id ? p.time : l.pos;
  const before = Object.entries(l.anchors)
    .filter(([n]) => +n < selected)
    .at(-1);
  const later = Object.entries(l.anchors).find(([n]) => +n > selected);
  function apply(t?: number) {
    const anchors = anchorAt(l, selected, t);
    change(id, (x) => {
      x.anchors = anchors;
    });
    const result = getLesson(id);
    if (p.id === id) {
      seek(timeline(result)[selected].start, selected);
      persistPlayhead();
    }
    toast('P' + (selected + 1) + (t == null ? ' 已恢复自动对齐。' : ' 起点已固定。'));
  }
  return (
    <Form
      label="固定本页起点"
      icon={Target}
      onSubmit={() => apply(parseTime(value))}
      extra={
        fixed ? (
          <Btn
            tone="quiet"
            icon={Unlink}
            small
            onClick={() =>
              work(() => {
                apply();
                close();
              })
            }
          >
            取消固定
          </Btn>
        ) : null
      }
    >
      <Field label="选择课件页">
        <select
          value={selected}
          onChange={(e) => {
            const n = +e.target.value;
            select(n);
            set(precise(timeline(l)[n].start));
          }}
        >
          {l.slides.map((s, index) => (
            <option value={index} key={index}>
              P{index + 1}　{excerpt(s.title, 34)}
            </option>
          ))}
        </select>
      </Field>
      <Callout tone={row.method === 'estimate' || row.confidence < 0.55 ? 'peach' : 'iris'} icon={AudioLines}>
        <b>
          {originLabel(row)} · {clock(row.start)} – {clock(row.end)}
        </b>
        <p>{row.reason}</p>
        {row.evidenceAt != null && l.audio && (
          <button className="link" type="button" onClick={() => jumpTime(l, row.evidenceAt!)}>
            回听匹配位置 · {clock(row.evidenceAt)} <Play size={13} />
          </button>
        )}
      </Callout>
      <Field
        label="本页从何时开始"
        hint={
          (before ? '晚于 P' + (+before[0] + 1) + ' 的 ' + precise(before[1]) + '，' : '') +
          (later
            ? '早于 P' + (+later[0] + 1) + ' 的 ' + precise(later[1])
            : '早于录音末尾 ' + precise(l.duration))
        }
      >
        <input required value={value} placeholder="分:秒或秒数" onChange={(e) => set(e.target.value)} />
      </Field>
      <div className="actions">
        <Btn small icon={Clock3} onClick={() => set(precise(current))}>
          使用当前时刻 · {clock(current)}
        </Btn>
        {[-1, 1].map((delta) => (
          <Btn
            small
            key={delta}
            onClick={() => work(() => set(precise(clamp(parseTime(value) + delta, 0, l.duration))))}
          >
            {delta > 0 ? '+1 秒' : '−1 秒'}
          </Btn>
        ))}
      </div>
      <small className="sub">
        未固定的页面会重新匹配。保留每条记录的原始时间，只有未锁定页码的记录随对齐结果换页。
      </small>
      {l.audio && l.slides.length > 1 && (
        <Btn
          icon={History}
          tone="soft"
          onClick={() => {
            close();
            visitEditor(l, selected);
          }}
        >
          老师跳页或回讲？编辑翻页轨迹
        </Btn>
      )}
    </Form>
  );
}
export function editCue(l: Lesson, index?: number) {
  if (isBusy()) return toast('请先保存录音。', 'info');
  pause();
  const c = index != null ? l.cues[index] : undefined;
  const from = c?.start ?? Math.min(l.duration - 0.1, player().id === l.id ? player().time : l.pos);
  const end = c?.end ?? Math.min(l.duration, from + 4);
  sheet(
    c ? '校对转写' : '补一段转写',
    <Form
      protect
      label={c ? '保存校对' : '加入转写'}
      onSubmit={(fd) => {
        const start = parseTime(String(fd.get('start'))),
          end = parseTime(String(fd.get('end'))),
          text = String(fd.get('text')).trim();
        if (!text) throw Error('请填入这一句的内容。');
        if (end <= start || end > l.duration + 0.004)
          throw Error('请检查起止时间，结束时间须晚于起点且不超过本节时长。');
        const next: Cue = { start, end, text, origin: 'manual', original: c?.original ?? c?.text };
        const copy = l.cues.slice();
        if (index == null) copy.push(next);
        else copy[index] = next;
        const fresh = normalizeCues(copy, l.duration);
        change(l.id, (x) => {
          x.cues = fresh;
        });
        if (player().id === l.id) {
          seek(start);
          persistPlayhead();
        }
        toast('校订已保存，未固定页已重新匹配。');
      }}
    >
      <div className="split">
        <Field label="开始">
          <input name="start" defaultValue={precise(from)} required />
        </Field>
        <Field label="结束">
          <input name="end" defaultValue={precise(end)} required />
        </Field>
      </div>
      <Field label="转写文字">
        <textarea data-focus required maxLength={12000} rows={4} name="text" defaultValue={c?.text} />
      </Field>
      {c?.original && (
        <Callout icon={History} tone="gray">
          最初转写：{c.original}
        </Callout>
      )}
      {l.audio && <OriginalAudio l={l} time={from} />}
    </Form>,
  );
}
export function proofread(l: Lesson) {
  if (isBusy()) return toast('请先保存录音。', 'info');
  pause();
  const entry = getLesson(l.id);
  sheet(
    '对照课件听校',
    <Proofreading
      lesson={entry}
      onSave={(cues) => {
        const latest = getLesson(l.id);
        if (latest.cues !== entry.cues || latest.audio !== entry.audio)
          throw Error('转写已变化，请关闭后重新校对。');
        const count = cues.reduce((n, c, i) => n + Number(entry.cues[i]?.text !== c.text), 0);
        change(l.id, (x) => {
          x.cues = cues;
        });
        if (player().id === l.id) {
          seek(player().time);
          persistPlayhead();
        }
        toast('已更新 ' + count + ' 段转写，原句保留在逐句校对中。');
      }}
    />,
    'l',
  );
}
export function Transcript({ l, page: i }: { l: Lesson; page: number }) {
  const time = usePlayer((p) => p.time),
    row = timeline(l)[i];
  const visits = segmentsOf(l, i),
    active = intervalFor(l, i, time);
  const list = useMemo(() => cuesAt(l, i), [l, i]);
  const [limit, more] = useState(120);
  const pos = list.findIndex((c) => c.start <= time && time < c.end);
  const from = pos < limit ? 0 : Math.max(0, pos - 6);
  return (
    <div className="stack captions">
      <div className="between wrap">
        <button className="link" onClick={() => setAnchor(l, i)}>
          <Link2 size={16} /> {originLabel(row)}
          {active ? ' · ' + clock(active.start) : ' · 补翻页'}
          <ChevronRight size={14} />
        </button>
        <Btn small tone="quiet" icon={Plus} onClick={() => editCue(l)}>
          补转写
        </Btn>
      </div>
      {visits.length > 1 && (
        <div className="actions">
          {visits.slice(0, 8).map((r, k) => (
            <Btn
              key={r.index}
              small
              icon={Play}
              tone={active === r ? 'soft' : 'quiet'}
              onClick={() => jumpTime(l, r.start, i)}
            >
              第 {k + 1} 次 · {clock(r.start)}
            </Btn>
          ))}
          {visits.length > 8 && (
            <Btn small onClick={() => setAnchor(l, i)}>
              全部 {visits.length} 段
            </Btn>
          )}
        </div>
      )}
      {l.cues.length > 0 && (
        <Btn icon={Headphones} small tone="soft" onClick={() => proofread(l)}>
          对照课件听校
        </Btn>
      )}
      {!list.length && (
        <Empty
          icon={AudioWaveform}
          title={l.cues.length ? '这页还没有对应语句' : '还没有课堂转写'}
          detail={
            l.audio
              ? '可在设备上识别普通话，或导入带时间的字幕。'
              : '关联音频或导入字幕，翻页时可查看对应的讲解。'
          }
        >
          {l.audio ? (
            <Btn tone="accent" icon={AudioLines} onClick={() => startASR(l)}>
              本机转写
            </Btn>
          ) : (
            <Btn tone="soft" icon={Paperclip} onClick={() => attach(l)}>
              关联资料
            </Btn>
          )}
        </Empty>
      )}
      {list.length > 0 && (
        <div className="cue-list">
          {list.slice(from, from + limit).map((c, j) => {
            const active = c.start <= time && time < c.end;
            return (
              <div className={'cue' + (active ? ' speaking' : '')} key={from + j}>
                <div className="row">
                  <button className="stamp" onClick={() => jumpTime(l, c.start, i)}>
                    {l.audio && <Play size={12} fill="currentColor" />}
                    {clock(c.start)}
                  </button>
                  <small className="dim">
                    {c.origin === 'asr'
                      ? '语音识别'
                      : c.origin === 'import'
                        ? '字幕'
                        : c.origin === 'manual'
                          ? '已校对'
                          : '示例'}
                  </small>
                  <span className="grow" />
                  <IconBtn
                    label="摘录这一句"
                    icon={NotebookPen}
                    size={16}
                    onClick={() =>
                      noteEditor(l, { text: c.text, type: 'quote', place: { page: i, time: c.start } })
                    }
                  />
                  <IconBtn
                    label="校对这句转写"
                    icon={PencilLine}
                    size={16}
                    onClick={() => editCue(l, l.cues.indexOf(c))}
                  />
                </div>
                <Rich text={c.text} lesson={l} page={i} />
              </div>
            );
          })}
          {list.length > limit && <Btn onClick={() => more(limit + 120)}>查看更多</Btn>}
        </div>
      )}
      <div className="actions">
        {l.audio && list.length > 0 && (
          <Btn small icon={AudioLines} onClick={() => startASR(l)}>
            重新转写
          </Btn>
        )}
        <Btn small icon={FileText} onClick={() => pick(cueTypes, (f) => importCues(l.id, f))}>
          导入字幕
        </Btn>
        <Btn small icon={Target} onClick={() => setAnchor(l, i)}>
          校正起点
        </Btn>
      </div>
    </div>
  );
}
const waveform = (values: number[], bins = 174) => {
  if (!values.length) return '';
  const peak = Math.max(1, ...values);
  const bars = Array.from({ length: bins }, (_, i) => {
    const start = Math.floor((i * values.length) / bins),
      end = Math.ceil(((i + 1) * values.length) / bins);
    const amp = 1 + Math.pow(Math.max(...values.slice(start, end)) / peak, 0.69) * 14.5;
    return 'M' + (2 + i * 4) + ' ' + (16 - amp).toFixed(2) + 'v' + (amp * 2).toFixed(2);
  });
  return bars.join('');
};
const Wave = memo(function Wave({ l }: { l: Lesson }) {
  const d = useMemo(() => waveform(l.peaks), [l.peaks]);
  return d ? (
    <svg
      className="wave-drawing"
      viewBox="0 0 696 32"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      <path d={d} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  ) : (
    <span className="continuous-line" />
  );
});
function Bar({ l }: { l: Lesson }) {
  const t = usePlayer((p) => p.time);
  const markers = useMemo(() => {
    const sorted = l.notes.slice().sort((a, b) => a.time - b.time);
    const groups: Note[][] = [];
    for (const note of sorted) {
      const group = groups.at(-1);
      if (group && (note.time - group[0].time) / l.duration < 0.035) group.push(note);
      else groups.push([note]);
    }
    return groups;
  }, [l.notes, l.duration]);
  const pct = clamp((t / l.duration) * 100, 0, 100) + '%';
  const rows = chronology(l);
  return (
    <div className="audio-bar" style={{ '--pos': pct } as CSSProperties}>
      <div className="track-drawing">
        <Wave l={l} />
        <div className="elapsed">
          <Wave l={l} />
        </div>
        {rows.length < 60 &&
          rows
            .slice(1)
            .map((r, i) => (
              <span className="page-line" key={i} style={{ left: (r.start / l.duration) * 100 + '%' }} />
            ))}
        <i className="playhead" />
      </div>
      <input
        type="range"
        aria-label="录音进度"
        aria-valuetext={clock(t)}
        value={clamp(t, 0, l.duration)}
        min="0"
        max={l.duration}
        step=".01"
        onChange={(e) => seek(+e.target.value)}
        onPointerUp={persistPlayhead}
        onKeyUp={persistPlayhead}
      />
      {markers.map((group) => {
        const n = group[0],
          question = group.some((x) => x.type === 'question' && !x.solved),
          photo = group.some((x) => x.file || x.type === 'ink');
        return (
          <button
            className={'tape-mark ' + (question ? 'question' : photo ? 'image' : '')}
            key={n.id}
            style={{ left: clamp((n.time / l.duration) * 100, 0.95, 99.05) + '%' }}
            aria-label={'标记 ' + clock(n.time) + ' · ' + noteLabels[n.type]}
            title={
              clock(n.time) +
              ' · ' +
              excerpt(n.text, 42) +
              (group.length > 1 ? ' 等 ' + group.length + ' 条' : '')
            }
            onClick={() => {
              pause();
              seek(n.time, pageOf(l, n));
              persistPlayhead();
              if (group.length === 1) showNote(l, n.id);
              else
                sheet(
                  '附近的记录',
                  <>
                    {group.map((x) => (
                      <Row
                        key={x.id}
                        title={x.text}
                        sub={noteLabels[x.type] + ' · ' + clock(x.time)}
                        onClick={() => showNote(l, x.id)}
                      />
                    ))}
                  </>,
                );
            }}
          >
            <i />
          </button>
        );
      })}
    </div>
  );
}
function speedMenu(rate: number) {
  sheet(
    '播放速度',
    <div>
      {playbackRates.map((x) => (
        <Row
          key={x}
          title={x + '×' + (x === 1 ? '　正常' : '')}
          active={rate === x}
          side={rate === x ? <Check size={17} /> : undefined}
          onClick={() => {
            setSpeed(x);
            close();
          }}
        />
      ))}
    </div>,
    's',
  );
}
export function Playback({ l, page }: { l: Lesson; page: number }) {
  const { recording, level, time, rate, playing, ready, failure, loop } = usePlayer();
  const on = recording !== 'off';
  const live = recording === 'live',
    paused = recording === 'paused';
  if (on)
    return (
      <div className="on-air">
        <div className="record-panel">
          <div className="record-clock">
            <i className={paused ? 'paused' : ''} />
            <b>{clock(time)}</b>
            <span>
              {live
                ? '录音中'
                : paused
                  ? '已暂停'
                  : recording === 'starting'
                    ? '准备中'
                    : recording === 'saving'
                      ? '保存中'
                      : '待恢复'}
            </span>
          </div>
          <div className="vu" aria-label="麦克风电平">
            {Array.from({ length: 18 }, (_, i) => (
              <i key={i} style={{ opacity: live && level * 55 > i ? 1 : 0.19 }} />
            ))}
          </div>
          <div className="grow" />
          {live || paused ? (
            <>
              <IconBtn
                label={live ? '暂停录音' : '继续录音'}
                icon={live ? Pause : Play}
                onClick={() => work(toggleRecording)}
              />
              <Btn tone="warning" small icon={Square} onClick={() => work(() => finishTake())}>
                结束录音
              </Btn>
            </>
          ) : recording === 'recover' ? (
            <Btn tone="soft" onClick={() => work(recover)}>
              恢复录音
            </Btn>
          ) : (
            <LoaderCircle className="spin" />
          )}
        </div>
        <ErrorLine message={failure} />
      </div>
    );
  if (!l.audio)
    return (
      <div className="empty-tape">
        <Btn icon={Mic} tone="soft" small onClick={() => confirmRecord(l)}>
          课堂录音
        </Btn>
        <Btn
          small
          tone="quiet"
          icon={FileAudio}
          onClick={() => pick(audioTypes, (f) => importAudio(l.id, f))}
        >
          关联录音
        </Btn>
        <span className="grow" />
        <Btn small tone="quiet" icon={Paperclip} onClick={() => attach(l)}>
          资料
        </Btn>
      </div>
    );
  const retry = !!failure && !ready;
  const action = retry ? '重新载入录音' : playing ? '暂停' : '播放';
  return (
    <div className="playback">
      <Bar l={l} />
      <div className="transport">
        <button
          type="button"
          className="play-primary"
          disabled={!ready && !retry}
          onClick={() => work(retry ? () => loadTrack(l, page, time) : playPause)}
          title={action}
          aria-label={action}
        >
          {retry ? (
            <RotateCw size={18} />
          ) : playing ? (
            <Pause size={19} fill="currentColor" />
          ) : (
            <Play size={17} fill="currentColor" />
          )}
        </button>
        <div className="skip-kit">
          {[-5, 5].map((d) => (
            <button
              key={d}
              onClick={() => {
                seek(time + d);
                persistPlayhead();
              }}
              aria-label={d < 0 ? '后退 5 秒' : '前进 5 秒'}
              title={d < 0 ? '后退 5 秒' : '前进 5 秒'}
            >
              {d < 0 ? <RotateCcw size={22} /> : <RotateCw size={22} />}
              <b>5</b>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="play-clock"
          onClick={() =>
            sheet(
              '跳到指定时刻',
              <Form
                label="定位"
                onSubmit={(fd) => {
                  const t = parseTime(String(fd.get('to')));
                  if (t > l.duration) throw Error('时间超出录音长度。');
                  seek(t);
                  persistPlayhead();
                }}
              >
                <Field label="分:秒或秒数">
                  <input data-focus name="to" defaultValue={precise(time)} />
                </Field>
              </Form>,
              's',
            )
          }
        >
          <b>{clock(time)}</b>
          <span> / {clock(l.duration)}</span>
        </button>
        <span className="grow" />
        {l.sample === 'sql' && l.audio === 'demo' && (
          <button
            className="record-info"
            onClick={() =>
              explain(
                '合成课堂录音',
                '这段 75 秒的讲解为合成示例，配有人工校订的字幕和页码。你也可以导入自己的课件和录音，在本机转写和对齐。',
              )
            }
          >
            合成示例
          </button>
        )}
        <button className="rate" onClick={() => speedMenu(rate)} title="播放速度">
          {rate}×
        </button>
        <IconBtn
          label={loop ? '取消本页循环' : '循环本页'}
          disabled={!!timeline(l)[page].unseen}
          className={loop ? 'active' : ''}
          icon={Repeat1}
          size={19}
          onClick={loopPage}
        />
        <IconBtn label="校正课件与录音" icon={SlidersHorizontal} onClick={() => setAnchor(l, page)} />
      </div>
      <ErrorLine message={failure} />
    </div>
  );
}
export function CaptureBar({ l }: { l: Lesson }) {
  const camera = isAndroid;
  return (
    <div className="capture-bar">
      <button type="button" className="add-doubt" onClick={() => stampDoubt(l)}>
        <Flag size={17} />
        没跟上
      </button>
      <button type="button" onClick={() => noteEditor(l)}>
        <NotebookPen size={17} />
        记一笔
      </button>
      <button
        type="button"
        onClick={() => (platform === 'windows' ? windowsPhoto(l) : photoNote(l, undefined, camera))}
      >
        <Camera size={18} />
        {camera ? '拍照' : '照片'}
      </button>
      <button type="button" onClick={() => drawNote(l)}>
        <PenLine size={17} />
        手写
      </button>
    </div>
  );
}
