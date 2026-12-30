import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  AudioLines,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  Headphones,
  MessageCircle,
  Play,
  QrCode,
  SkipForward,
  SlidersHorizontal,
  Square,
  SquareStack,
  StepForward,
} from 'lucide-react';
import { type Lesson } from '../core/model.ts';
import { close, toast, work } from '../core/navigation.ts';
import { player, isBusy, seek, persistPlayhead } from '../core/media.ts';
import { getLesson } from '../core/vault.ts';
import { segmentAt } from '../core/timeline.ts';
import { clock } from '../core/time.ts';
import { clipTime } from '../core/voice.ts';
import { Btn } from '../ui/common.tsx';
import { fromPassage } from '../voice/Create.tsx';
import { Trim } from './Trim.tsx';
import { Trace } from './Trace.tsx';
import { shareBookmark } from './Bookmarks.tsx';
import { Find } from './Find.tsx';
import { useSound } from './useSound.ts';
import { clipFile, tick } from './clip.ts';
import { near, type SelectionWindow } from './lessonAudio.ts';
import type { Passage } from './segments.ts';
import './listen.css';

type Focus = { point: number; exact?: Passage; direction?: -1 | 1 };
type Slice = SelectionWindow & {
  chosen: Passage;
  matched: boolean;
  origin?: { chosen: Passage; matched: boolean };
};
type Props = { lesson: Lesson; start: number; find: boolean };

function Read({
  lesson,
  s,
  update,
  focus,
}: {
  lesson: Lesson;
  s: Slice;
  update: (next: Slice) => void;
  focus: (point: Focus) => void;
}) {
  const { chosen, at, list, matched } = s;
  const { from, to } = chosen;
  const duration = (to - from) / 10;
  const sound = useSound();
  const [opened, expand] = useState(false);
  const [editing, adjust] = useState(false);
  const { pcm, bars } = useMemo(() => {
    const pcm = s.pcm.subarray((from - s.start) * tick, (to - s.start) * tick);
    const bars = Array.from({ length: 88 }, (_, i) => {
      let power = 0;
      const begin = Math.floor((i * pcm.length) / 88),
        end = Math.floor(((i + 1) * pcm.length) / 88);
      for (let k = begin; k < end; k++) power += pcm[k] * pcm[k];
      return Math.sqrt(power / Math.max(1, end - begin));
    });
    return { pcm, bars };
  }, [s.pcm, s.start, from, to]);
  const practice = sound.kind === 'recite';
  const step = practice ? Math.min(2, Math.floor(sound.elapsed / duration)) : 0;
  const playing = sound.kind === 'line';
  const edge = sound.kind === 'head' || sound.kind === 'tail' ? sound.kind : undefined;
  const offset =
    step === 1 ? 0 : sound.elapsed - step * duration + (edge === 'tail' ? Math.max(0, duration - 1.2) : 0);
  const page = segmentAt(lesson, from / 10).page;
  const cues = useMemo(
    () => lesson.cues.filter((c) => c.end > from / 10 + 0.05 && c.start < to / 10 - 0.05).slice(0, 6),
    [lesson.cues, from, to],
  );
  const wide = Math.floor(lesson.duration * 10);
  const change = (p: Passage, n = at, manual = false) => {
    sound.stop();
    expand(false);
    const origin = manual ? (s.origin ?? { chosen: s.chosen, matched: s.matched }) : undefined;
    if (origin && origin.chosen.from === p.from && origin.chosen.to === p.to)
      update({ ...s, ...origin, origin: undefined });
    else update({ ...s, at: n, chosen: p, matched: false, origin });
  };
  const between = (d: -1 | 1) => {
    const next = list[at + d];
    sound.stop();
    adjust(false);
    if (next) change(next, at + d);
    else focus({ point: d > 0 ? s.end : s.start, direction: d });
  };
  const left = at > 0 ? '上一句' : '更早的片段';
  const right = at < list.length - 1 ? '下一句' : '更晚的片段';
  const turn = (repeat: boolean) => {
    if (repeat) {
      expand(false);
      adjust(false);
    }
    const kind = repeat ? 'recite' : 'line';
    if (kind === sound.kind) return sound.stop();
    work(() => sound.play(clipFile(pcm, repeat), kind));
  };
  function apply(save: boolean) {
    sound.stop();
    const l = getLesson(lesson.id);
    if (
      isBusy() ||
      l.audio !== lesson.audio ||
      !l.audio ||
      l.duration !== lesson.duration ||
      l.files !== lesson.files ||
      l.slides !== lesson.slides
    )
      return toast('课堂已变化，请重新打开精听。', 'info');
    if (save) return fromPassage(l, { audio: l.audio, duration: l.duration, from, to });
    if (player().id !== l.id) return toast('请先回到这节课。', 'info');
    seek(from / 10);
    persistPlayhead();
    close();
  }
  const status = ['听原句', '轮到你说', '重听核对'][step];
  return (
    <>
      <section className={'ls-player' + (step === 1 ? ' ls-space' : '')} aria-label="当前选段">
        <div className="ls-line">
          <span className="ls-meta">
            <AudioLines size={17} />
            {s.origin ? '手动选段' : matched ? '定位选段' : chosen.approximate ? '按时间选段' : '按停顿分句'}
          </span>
          <span>
            P{page + 1} · {duration.toFixed(1)} 秒
          </span>
        </div>
        <div className="ls-console">
          <button
            type="button"
            className="ls-move"
            title={left}
            aria-label={left}
            disabled={!at && s.start === 0}
            onClick={() => between(-1)}
          >
            <ChevronLeft size={21} />
          </button>
          <div>
            <strong>
              {step === 1
                ? '还剩 ' + Math.max(1, Math.ceil(2 * duration - sound.elapsed)) + ' 秒'
                : clipTime(from) + ' – ' + clipTime(to)}
            </strong>
            {step === 1 ? (
              <div className="ls-breathe">
                <MessageCircle size={24} />
                试着用自己的话讲一遍
              </div>
            ) : (
              <Trace bars={bars} position={offset / duration} />
            )}
          </div>
          <button
            type="button"
            className="ls-move"
            title={right}
            aria-label={right}
            disabled={at === list.length - 1 && s.end === wide}
            onClick={() => between(1)}
          >
            <ChevronRight size={21} />
          </button>
        </div>
        <div className="ls-steps" aria-hidden="true">
          {['听原句', '留白复述', '重听核对'].map((v, i) => (
            <span key={i} className={(practice && step === i) || (playing && i === 0) ? 'on' : ''}>
              {i + 1} {v}
            </span>
          ))}
        </div>
        <div className="ls-controls">
          <Btn tone="accent" icon={playing ? Square : Play} onClick={() => turn(false)}>
            {playing ? '停止播放' : '播放这句'}
          </Btn>
          <Btn tone="outline" icon={practice ? Square : Headphones} onClick={() => turn(true)}>
            {practice ? '结束复述' : '留白复述'}
          </Btn>
        </div>
      </section>
      <div className="ls-feedback">
        <p role="status">
          {practice
            ? status +
              ' · ' +
              (step === 1
                ? '不录音，说完可以直接核对。'
                : step === 0
                  ? '听完会留出 ' + duration.toFixed(1) + ' 秒。'
                  : '比较一下，刚才少说了什么？')
            : sound.finished
              ? '一轮结束。听漏了哪个条件？可以再试一次。'
              : chosen.approximate && !s.origin
                ? '这段没有清楚的停顿边界，可以调整起止。'
                : '听完留出同样长的时间，再放一次原句。全程不用麦克风。'}
        </p>
        {step === 1 && (
          <Btn icon={SkipForward} small tone="soft" onClick={() => sound.check(duration)}>
            跳到核对
          </Btn>
        )}
        {sound.error && <p role="alert">{sound.error}</p>}
      </div>
      <div className="ls-tools">
        <button
          type="button"
          className="link"
          aria-expanded={editing}
          onClick={() => {
            sound.stop();
            expand(false);
            adjust(!editing);
          }}
        >
          <SlidersHorizontal size={16} />
          调整起止
        </button>
        {cues.length > 0 && (
          <button
            type="button"
            className="link"
            aria-expanded={opened}
            onClick={() => {
              if (practice || edge) sound.stop();
              adjust(false);
              expand(!opened);
            }}
          >
            <StepForward size={16} />
            {opened ? '收起转写' : '附近转写'}
          </button>
        )}
        <button
          type="button"
          className="link"
          onClick={() => {
            sound.stop();
            if (duration < 3) return toast('声音书签至少需要 3 秒。可以调整起止。', 'info');
            shareBookmark(pcm);
          }}
        >
          <QrCode size={16} />
          声音书签
        </button>
      </div>
      {editing && (
        <Trim
          value={chosen}
          start={s.start}
          end={s.end}
          changed={!!s.origin}
          playing={edge}
          change={(p) => change(p, at, true)}
          reset={() => {
            sound.stop();
            if (s.origin) update({ ...s, ...s.origin, origin: undefined });
          }}
          play={(side) =>
            work(() =>
              sound.play(
                clipFile(side === 'head' ? pcm.subarray(0, 12 * tick) : pcm.subarray(-12 * tick)),
                side,
              ),
            )
          }
        />
      )}
      {opened && cues.length > 0 && (
        <div className="ls-quotes">
          {cues.map((c, i) => (
            <p key={i}>
              <time>{clock(c.start)}</time>
              {c.text}
            </p>
          ))}
        </div>
      )}
      <div className="ls-bottom">
        <Btn icon={ArrowUpRight} onClick={() => work(() => apply(false))}>
          回到这句
        </Btn>
        <Btn icon={SquareStack} tone="soft" onClick={() => work(() => apply(true))}>
          存原声卡
        </Btn>
      </div>
    </>
  );
}

export default function Listen({ lesson, start, find }: Props) {
  const [search, switchTo] = useState(find);
  const [request, focus] = useState<Focus>({ point: start });
  const [view, show] = useState<Slice>();
  const [error, fail] = useState('');
  const indexRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (search || view) return;
    const controller = new AbortController();
    const signal = controller.signal;
    fail('');
    near(lesson, request.point, signal, request.exact, request.direction)
      .then((w) => {
        if (!signal.aborted) show({ ...w, matched: !!request.exact, chosen: request.exact ?? w.list[w.at] });
      })
      .catch((e) => {
        if (!signal.aborted) fail(e instanceof Error ? e.message : '无法读取原声。');
      });
    return () => controller.abort();
  }, [lesson, request, search, view]);
  function reposition(value: Focus) {
    show(undefined);
    focus(value);
    switchTo(false);
    indexRef.current?.focus({ preventScroll: true });
  }
  return (
    <div className="ls" data-tool="listen">
      <div className="ls-tabs" role="group" aria-label="精听方式">
        <button ref={indexRef} type="button" aria-pressed={!search} onClick={() => switchTo(false)}>
          <AudioLines size={17} />
          分句精听
        </button>
        <button type="button" aria-pressed={search} onClick={() => switchTo(true)}>
          <FileSearch size={17} />
          以声定位
        </button>
      </div>
      <Find active={search} lesson={lesson} choose={(exact) => reposition({ exact, point: exact.from })} />
      {search ? null : view ? (
        <Read lesson={lesson} s={view} update={show} focus={reposition} />
      ) : error ? (
        <div className="ls-failure">
          <p role="alert">{error}</p>
          <Btn small onClick={() => focus({ ...request })}>
            重试
          </Btn>
        </div>
      ) : (
        <p role="status" className="ls-wait">
          正在查找附近的停顿…
        </p>
      )}
    </div>
  );
}
