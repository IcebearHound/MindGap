import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Captions,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Pause,
  Play,
  Plus,
  X,
} from 'lucide-react';
import { lecture } from '../core/engines.ts';
import { inspectAudio, isBusy, pause, player } from '../core/media.ts';
import type { Deck, Slide } from '../core/model.ts';
import { pick, toast } from '../core/navigation.ts';
import { clock, excerpt, precise, sizeOf } from '../core/time.ts';
import { originLabel } from '../core/timeline.ts';
import { PageView } from '../reader/index.ts';
import { ErrorLine, IconBtn, task } from '../ui/common.tsx';
import { reviewImport, type Calibration, type Materials, type Review } from './plan.ts';
import { ClockEditor } from './ClockEditor.tsx';
import { useDraftAudio } from './listen.ts';
import './combined.css';

export const audioTypes = 'audio/*,.webm,.m4a,.aac,.ogg,.wav,.mp3,.flac';
export const cueTypes = '.srt,.vtt,.txt';
type FileKind = 'audio' | 'caption';

export function useMaterials(deck?: Deck) {
  const [draft, show] = useState<{ materials: Materials; plan?: Review; error?: string }>({ materials: {} });
  const [saving, setSaving] = useState(false);
  const [editing, edit] = useState<Calibration>();
  const [problem, report] = useState('');
  function change(points?: Calibration) {
    edit(points);
    report('');
  }
  // Realign only when a file changes or the learner requests a new preview.
  // A failed clock adjustment leaves the last confirmed preview untouched.
  function preview(materials: Materials) {
    try {
      const plan =
        deck && (materials.audio || materials.caption) ? reviewImport(deck.slides, materials) : undefined;
      show({ materials, plan });
    } catch (e) {
      const error = e instanceof Error ? e.message : '请检查录音与字幕的时间。';
      if (materials.calibration) return report(error);
      show({ materials, error });
    }
    change();
  }
  const set = (files: Pick<Materials, FileKind>) =>
    preview({ ...draft.materials, ...files, calibration: undefined });
  const apply = () => preview({ ...draft.materials, calibration: editing });
  return { ...draft, set, saving, setSaving, editing, change, problem, apply };
}

export function OptionalMaterials({
  deck,
  file,
  draft,
}: {
  deck: Deck;
  file: File;
  draft: ReturnType<typeof useMaterials>;
}) {
  const [open, toggle] = useState(false);
  const { materials, set, plan, error, saving, editing, change } = draft;
  const { audio, caption, calibration } = materials;
  const summary = [
    audio && clock(audio.wave.duration),
    caption && caption.cues.length + ' 段字幕',
    calibration && '已校正',
  ]
    .filter(Boolean)
    .join(' · ');
  const panel = useRef<HTMLDivElement>(null);
  const adjusted = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) (adjusted.current || panel.current)?.scrollIntoView({ block: 'start' });
  }, [open, materials, !!editing]);

  function choose(kind: FileKind) {
    if (isBusy()) return toast('请先结束当前录音。', 'info');
    // Each picker remains single-file for the native document providers.
    // Keep the previous selection until the replacement actually parses.
    if (kind === 'audio') {
      pick(audioTypes, (f) =>
        task(
          '正在读取录音',
          (progress, signal) => inspectAudio(f, progress, signal),
          (wave) => set({ audio: { file: f, wave } }),
        ),
      );
    } else {
      pick(cueTypes, (f) =>
        task(
          '读取课堂字幕',
          () => lecture.readTranscript(f),
          (cues) => set({ caption: { file: f, cues } }),
        ),
      );
    }
  }
  function slot(kind: FileKind, label: string, hint: string) {
    const selected = materials[kind]?.file;
    const Icon = kind === 'audio' ? AudioLines : Captions;
    const detail =
      kind === 'audio' && audio ? clock(audio.wave.duration) : (caption?.cues.length || 0) + ' 段';
    return (
      <div className="bundle-file">
        <button
          type="button"
          onClick={() => choose(kind)}
          aria-label={(selected ? '更换' : '添加') + label}
          aria-description={selected ? selected.name + ' · ' + detail : hint}
        >
          <Icon size={19} className="brand-ink" />
          <span className="item-text">
            <b className="cut" title={selected?.name}>
              {selected?.name || '添加' + label}
            </b>
            <small>{selected ? label + ' · ' + detail + ' · ' + sizeOf(selected.size) : hint}</small>
          </span>
          {selected ? <span className="link">更换</span> : <Plus className="brand-ink" size={18} />}
        </button>
        {selected && <IconBtn label={'移除' + label} icon={X} onClick={() => set({ [kind]: undefined })} />}
      </div>
    );
  }
  if (audio && caption && editing)
    return (
      <div ref={panel}>
        <ClockEditor
          audio={audio}
          cues={caption.cues}
          points={editing}
          change={change}
          problem={draft.problem}
        />
      </div>
    );
  const adjust = audio && caption && (
    <button
      type="button"
      className="link bundle-clock"
      onClick={() => change(calibration ?? [{ index: 0, time: '' }])}
    >
      <Clock3 size={16} />
      {calibration ? '修改校正' : '校正字幕时间'}
    </button>
  );
  return (
    <div className="bundle" ref={panel} inert={saving}>
      <button
        className="bundle-switch"
        type="button"
        aria-expanded={open}
        aria-label="带上录音和字幕"
        onClick={() => toggle(!open)}
      >
        <AudioLines size={19} />
        <span className="item-text">
          <b>带上录音和字幕</b>
          {!open && summary && <small>{summary}</small>}
        </span>
        {!summary && <small className="sub">可选</small>}
        <ChevronDown size={17} />
      </button>
      {open && (
        <>
          {slot('audio', '录音', 'M4A、WAV、MP3、WebM 等')}
          {slot('caption', '字幕', 'SRT、VTT 或带 [00:23] 的 TXT')}
          {calibration && caption && plan && (
            <div className="bundle-adjusted" ref={adjusted}>
              <div className="between">
                <b>{calibration.length === 1 ? '整体平移' : '两句校正'}</b>
                {adjust}
                <button type="button" className="link" onClick={() => set({})}>
                  恢复原时间
                </button>
              </div>
              {calibration.map(({ index }) => (
                <small key={index}>
                  第 {index + 1} 段　{precise(caption.cues[index].start)} →{' '}
                  {precise(plan.timing.cues[index].start)}
                </small>
              ))}
            </div>
          )}
          {plan ? (
            <Preview
              plan={plan}
              file={file}
              slides={deck.slides}
              saving={saving}
              adjust={!calibration && adjust}
            />
          ) : (
            adjust
          )}
        </>
      )}
      <ErrorLine message={error} />
    </div>
  );
}

const batch = 5;
function Preview({
  plan,
  file,
  slides,
  saving,
  adjust,
}: {
  plan: Review;
  file: File;
  slides: Slide[];
  saving: boolean;
  adjust: React.ReactNode;
}) {
  const { pages, audio, caption, review, timing } = plan;
  const [offset, move] = useState(0);
  const [look, expand] = useState<number>();
  const [playing, listen] = useState<number>();
  const sound = useDraftAudio(saving ? undefined : audio);
  const paper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (look != null) paper.current?.scrollIntoView({ block: 'start' });
  }, [look]);
  async function audition(page: number) {
    const el = sound.current!;
    if (!el.paused && playing === page) return el.pause();
    if (isBusy()) return toast('请先结束当前录音。', 'info');
    if (player().playing) pause();
    try {
      el.currentTime = pages[page].row.start;
      listen(page);
      await el.play();
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      listen(undefined);
      toast('无法试听，请检查音频格式或更换录音。', 'error');
    }
  }
  const last = Math.min(offset + batch, pages.length);
  function turn(by: number) {
    sound.current?.pause();
    expand(undefined);
    move(offset + by);
  }
  return (
    <section className="bundle-review" aria-label="对齐预览">
      <div className="between wrap" aria-live="polite">
        <b>对齐预览 · {pages.length} 页</b>
        <small>
          {audio ? '录音' : '字幕时间轴'} {clock(timing.duration)}
          {caption && ' · ' + timing.cues.length + ' 段字幕'}
        </small>
      </div>
      <div className="bundle-info between wrap">
        <small>
          {!caption
            ? '暂无字幕，按录音时长均分。建课后可在本机转写。'
            : review
              ? review + ' 页需核对。'
              : '每页都有文字匹配，建课后仍可校正起点。'}
          {plan.openEnd &&
            (audio
              ? '末段未标结束，延续到录音末尾。'
              : '末段未标结束，暂到 ' + precise(timing.duration) + '。')}
          {plan.overlap && '部分字幕时间重叠，已保留原时间。'}
        </small>
        {adjust}
      </div>
      {audio && (
        <audio
          hidden
          preload="metadata"
          ref={sound}
          onEmptied={() => listen(undefined)}
          onPause={(e) => {
            if (e.currentTarget.paused) listen(undefined);
          }}
          onTimeUpdate={(e) => {
            if (playing != null && e.currentTarget.currentTime >= pages[playing].row.end)
              e.currentTarget.pause();
          }}
        />
      )}
      {pages.slice(offset, last).map(({ row, page, matched, first }) => {
        const visible = look === page;
        const heard = playing === page;
        return (
          <div className="bundle-entry" key={page} ref={visible ? paper : null}>
            <div className="row">
              <button
                type="button"
                className="bundle-page"
                aria-expanded={visible}
                aria-label={(visible ? '收起' : '查看') + '第 ' + (page + 1) + ' 页原稿'}
                aria-description={slides[page].title + ' · ' + originLabel(row) + ' · ' + precise(row.start)}
                onClick={() => expand(visible ? undefined : page)}
              >
                <span className="item-text">
                  <b className="cut">
                    P{page + 1} {slides[page].title}
                  </b>
                  <small className="cut">
                    <span className={'tone-peach ' + (matched ? 'good' : 'bundle-check')}>
                      {originLabel(row)}
                    </span>
                    {caption && ' · ' + (first ? excerpt(first, 75) : '本页没有新语句')}
                  </small>
                </span>
                <ChevronRight className="dim" size={15} />
              </button>
              {audio ? (
                <button
                  type="button"
                  className="bundle-play"
                  aria-pressed={heard}
                  aria-label={(heard ? '暂停' : '试听') + '第 ' + (page + 1) + ' 页'}
                  onClick={() => audition(page)}
                >
                  {heard ? <Pause size={14} /> : <Play size={14} />}
                  {clock(row.start)}
                </button>
              ) : (
                <b className="bundle-start">{clock(row.start)}</b>
              )}
            </div>
            {visible && (
              <div className="bundle-paper">
                <PageView file={file} page={page} onText={() => {}} />
                <small>
                  {precise(row.start)}–{precise(row.end)} · {row.reason}
                </small>
                {first && <p>{excerpt(first, 350)}</p>}
              </div>
            )}
          </div>
        );
      })}
      {pages.length > batch && (
        <div className="between">
          <IconBtn icon={ChevronLeft} label="上一组" disabled={!offset} onClick={() => turn(-batch)} />
          <small>
            {offset + 1 === last ? last : offset + 1 + '–' + last} / {pages.length} 页
          </small>
          <IconBtn
            icon={ChevronRight}
            label="下一组"
            disabled={last === pages.length}
            onClick={() => turn(batch)}
          />
        </div>
      )}
    </section>
  );
}
