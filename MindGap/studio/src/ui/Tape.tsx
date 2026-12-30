import { memo, useEffect, useId, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  AudioLines,
  AudioWaveform,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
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
  SquareStack,
  Target,
} from 'lucide-react';
import { type Lesson, type Cue, type Note, noteLabels, isDemoAudio } from '../core/model.ts';
import { canListen, useLessonAudio, useTextExample } from '../pwa/status.ts';
import { openOffline } from '../pwa/index.tsx';
import { change, getLesson } from '../core/vault.ts';
import { clock, parseTime, clamp, excerpt, precise } from '../core/time.ts';
import {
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
import { ignoreMinutes, peakMeter, quietSeconds } from '../core/micLevel.ts';
import { waveform } from './waveform.ts';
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
  cancelMicRequest,
  retryCapture,
  ignoreQuietMic,
  finishTake,
  isBusy,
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
import { takeRecovery } from './TakeRecovery.tsx';
import { OriginalAudio } from './Memory.tsx';
import { Proofreading } from '../proofing/index.ts';
import { forCue } from '../voice/cue.ts';
import { listen } from '../listen/index.tsx';
import { clipLength, clipTime } from '../core/voice.ts';
import { Rich } from './Rich.tsx';
import { noteEditor, jumpTime, stampDoubt, photoNote, drawNote, showNote } from './Notes.tsx';
import '../styles/tape.css';
import '../styles/micHint.css';
import { visitEditor } from './Visits.tsx';
import { AnchorEditor } from '../anchor/AnchorEditor.tsx';
export function setAnchor(l: Lesson, i: number) {
  if (isBusy()) return toast('请在录音结束后校正页码。', 'info');
  if (l.projection) return visitEditor(l, i);
  pause();
  sheet('校正课件与录音', <AnchorEditor l={getLesson(l.id)} page={i} reopen={setAnchor} />, 'l');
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
    canListen(l) ? '对照课件听校' : '对照课件校对',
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
  const [choosing, select] = useState(false);
  const audio = useLessonAudio(l);
  const selectVoice = audio && !!list.length && choosing;
  const saved = useMemo(() => {
    const clips = new Set<string>();
    if (selectVoice)
      for (const c of l.cards) {
        if (!c.archived && !c.note && c.voice && c.voice.audio === l.audio)
          clips.add(c.voice.from + '-' + c.voice.to);
      }
    return clips;
  }, [selectVoice, l.cards, l.audio]);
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
              icon={audio ? Play : FileText}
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
      {(audio || l.cues.length > 0) && (
        <div className="transcript-actions">
          {audio && !selectVoice && (
            <Btn icon={AudioWaveform} small tone="soft" onClick={() => listen(l)}>
              原声精听
            </Btn>
          )}
          {l.cues.length > 0 && (
            <Btn icon={audio ? Headphones : FileText} small tone="soft" onClick={() => proofread(l)}>
              {audio ? '对照课件听校' : '对照课件校对'}
            </Btn>
          )}
          {audio && list.length > 0 && (
            <Btn
              icon={SquareStack}
              small
              tone={selectVoice ? 'accent' : 'soft'}
              aria-pressed={selectVoice}
              onClick={() => {
                if (!selectVoice && isBusy()) return toast('请先结束录音，再从转写制卡。', 'info');
                if (!selectVoice) pause();
                select(!selectVoice);
              }}
            >
              {selectVoice ? '退出制卡' : '原声制卡'}
            </Btn>
          )}
        </div>
      )}
      {selectVoice && <p className="small-text sub">选一句录音做卡片，可以遮住关键词，也可以自己写题。</p>}
      {!list.length && (
        <Empty
          icon={AudioWaveform}
          title={l.cues.length ? '这页还没有对应语句' : '还没有课堂转写'}
          detail={
            audio
              ? '可在设备上识别普通话，或导入带时间的字幕。'
              : l.audio
                ? '示例录音未缓存，可先读课件，或翻到有字幕的页面。'
                : '关联音频或导入字幕，翻页时可查看对应的讲解。'
          }
        >
          {audio ? (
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
            if (selectVoice) {
              const { clip, reason } = forCue(l, c);
              const known = clip && saved.has(clip.from + '-' + clip.to);
              return (
                <button
                  type="button"
                  key={from + j}
                  disabled={!clip}
                  className={'cue cue-choose' + (active ? ' speaking' : '')}
                  aria-haspopup="dialog"
                  onClick={() => work(async () => (await import('../voice/Create.tsx')).fromCue(l, i, c))}
                >
                  <span className="between wrap">
                    <span className="row">
                      <AudioLines size={16} />
                      {clip ? clipTime(clip.from) : precise(c.start)}
                      {clip && ' · ' + clipLength(clip)}
                    </span>
                    {clip && (
                      <strong>
                        {known ? '查看原声卡' : '选这句'}
                        <ChevronRight size={16} />
                      </strong>
                    )}
                  </span>
                  <span>{c.text.length > 1800 ? excerpt(c.text, 140) : c.text}</span>
                  {reason && <small>{reason}</small>}
                </button>
              );
            }
            return (
              <div className={'cue' + (active ? ' speaking' : '')} key={from + j}>
                <div className="row">
                  <button className="stamp" onClick={() => jumpTime(l, c.start, i)}>
                    {audio && <Play size={12} fill="currentColor" />}
                    {clock(c.start)}
                  </button>
                  <small className="sub">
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
        {audio && list.length > 0 && (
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
function MicMeter({ level, paused }: { level?: number; paused: boolean }) {
  const peak = peakMeter(paused ? undefined : level);
  const state = paused ? '录音已暂停' : '暂未取得麦克风电平';
  return (
    <div
      className="vu"
      role={peak ? 'meter' : 'img'}
      aria-label={peak ? '麦克风电平' : state}
      aria-valuemin={peak && -60}
      aria-valuemax={peak && 0}
      aria-valuenow={peak?.db}
      aria-valuetext={peak?.text}
      title={peak ? '麦克风电平 · ' + peak.text : state}
    >
      {Array.from({ length: 18 }, (_, i) => (
        <i key={i} className={peak && i < peak.bars ? 'active' : undefined} />
      ))}
    </div>
  );
}

type MicGuide = [open: boolean, expand: (open: boolean) => void];
function MicCheck({ guide: [open, expand] }: { guide: MicGuide }) {
  const id = useId();
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => expand(!open)}>
        {open ? '收起' : '怎么检查'}
        <ChevronDown size={15} />
      </button>
      <button type="button" onClick={ignoreQuietMic}>
        忽略 {ignoreMinutes} 分钟
      </button>
      <p id={id} hidden={!open}>
        近 {quietSeconds} 秒几乎没检测到声音。教室里很安静？可以忽略，录音会继续。
        <br />
        若有人在讲课，先看麦克风是否被遮挡或静音，
        {isAndroid
          ? '再检查系统的麦克风开关。'
          : platform === 'windows'
            ? '再到系统声音设置里检查输入设备和音量。'
            : '再检查浏览器选用的麦克风和系统输入音量。'}
        声音是否清楚，请在保存后回听。
      </p>
    </>
  );
}
export function Playback({
  l,
  page,
  micGuide,
  children,
}: {
  l: Lesson;
  page: number;
  micGuide: MicGuide;
  children?: ReactNode;
}) {
  // The phone dock shares a row with page turning. Only expand the waveform
  // and precision controls on demand, leaving that row in its usual place.
  const compact = !!children;
  const [expanded, expand] = useState(false);
  const offline = useTextExample();
  const {
    recording,
    awaitingMic,
    level,
    quiet,
    writeIssue,
    time,
    rate,
    playing,
    ready,
    failure,
    loop,
    exampleOffline,
  } = usePlayer();
  const on = recording !== 'off';
  const live = recording === 'live',
    paused = recording === 'paused';
  const [guideOpen, setGuideOpen] = micGuide;
  useEffect(() => {
    if (guideOpen && !(live && quiet)) setGuideOpen(false);
  }, [guideOpen, live, quiet, setGuideOpen]);
  if (on)
    return (
      <div className="on-air">
        <div className={live && quiet ? 'mic-hint tone-peach' : undefined}>
          <span role="status">
            {live && quiet && (
              <>
                <AudioLines size={17} />
                麦克风输入很弱
              </>
            )}
          </span>
          {live && quiet && <MicCheck guide={micGuide} />}
        </div>
        <div className="record-panel">
          <div className="record-clock">
            <i className={!live ? 'paused' : ''} />
            <b>{clock(time)}</b>
            <span>
              {live
                ? '录音中'
                : paused
                  ? '已暂停'
                  : recording === 'starting'
                    ? awaitingMic
                      ? '等待授权'
                      : '准备中'
                    : recording === 'saving'
                      ? '保存中'
                      : '待恢复'}
            </span>
          </div>
          {(live || paused) && !writeIssue && <MicMeter level={level} paused={paused} />}
          <div className="grow" />
          {live || paused ? (
            <>
              {!writeIssue ? (
                <IconBtn
                  label={live ? '暂停录音' : '继续录音'}
                  icon={live ? Pause : Play}
                  onClick={() => work(toggleRecording)}
                />
              ) : (
                writeIssue !== 'lost' && (
                  <Btn tone="soft" small spin={writeIssue === 'retrying'} onClick={() => work(retryCapture)}>
                    重试暂存
                  </Btn>
                )
              )}
              <Btn
                tone="warning"
                small
                aria-label="结束录音"
                icon={writeIssue ? undefined : Square}
                disabled={writeIssue === 'retrying'}
                onClick={() =>
                  work(async () => {
                    try {
                      await finishTake();
                    } catch (err) {
                      // The recovery sheet already presents this exact failure.
                      if (player().recording !== 'recover') throw err;
                    }
                  })
                }
              >
                {compact ? '结束' : '结束录音'}
              </Btn>
            </>
          ) : awaitingMic ? (
            <Btn small onClick={cancelMicRequest}>
              取消等待
            </Btn>
          ) : recording === 'recover' ? (
            <Btn tone="soft" onClick={takeRecovery}>
              恢复录音
            </Btn>
          ) : (
            <LoaderCircle className="spin" />
          )}
          {children}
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
          aria-label="关联录音"
          onClick={() => pick(audioTypes, (f) => importAudio(l.id, f))}
        >
          <span>关联录音</span>
        </Btn>
        <span className="grow" />
        <Btn small tone="quiet" icon={Paperclip} aria-label="资料" onClick={() => attach(l)}>
          <span>资料</span>
        </Btn>
        {children}
      </div>
    );
  if (exampleOffline && isDemoAudio(l))
    return (
      <div className="empty-tape">
        <Btn
          icon={AudioLines}
          small
          tone="soft"
          onClick={offline ? openOffline : () => work(() => loadTrack(l, page, time))}
        >
          {offline ? '示例录音未缓存' : '载入示例录音'}
        </Btn>
        {!compact && <small className="sub">可继续读课件和转写。</small>}
        <span className="grow" />
        {children}
      </div>
    );
  const retry = !!failure && !ready;
  const action = retry ? '重新载入录音' : playing ? '暂停' : '播放';
  return (
    <div className={'playback' + (expanded ? ' expanded' : '')}>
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
          className={'play-clock' + (l.duration >= 3600 ? ' long' : '')}
          title="跳到指定时刻"
          aria-label={'跳到指定时刻 · ' + clock(time) + ' / ' + clock(l.duration)}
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
                {ready && (
                  <Btn
                    icon={AudioLines}
                    tone="soft"
                    onClick={() => {
                      close();
                      listen(l, true);
                    }}
                  >
                    以声定位
                  </Btn>
                )}
              </Form>,
              's',
            )
          }
        >
          <b>{clock(time)}</b>
          <span> / {clock(l.duration)}</span>
          {compact && (
            <i
              aria-hidden="true"
              style={{ '--pos': clamp(time / l.duration, 0, 1) * 100 + '%' } as CSSProperties}
            />
          )}
        </button>
        {compact && (
          <button
            className="expand-tape"
            aria-label={expanded ? '收起播放控制' : '展开播放控制'}
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            <AudioLines size={19} />
            <ChevronDown size={13} />
          </button>
        )}
        {children}
        <span className="grow" />
        {!compact && ready && (
          <button type="button" className="tape-listen" title="分句精听与以声定位" onClick={() => listen(l)}>
            <Headphones size={17} /> 精听
          </button>
        )}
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
        {!compact && (
          <IconBtn label="校正课件与录音" icon={SlidersHorizontal} onClick={() => setAnchor(l, page)} />
        )}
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
