import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpenText,
  Captions,
  ChevronRight,
  Flag,
  GalleryVerticalEnd,
  Image as ImageIcon,
  NotebookPen,
  Presentation,
  RotateCcw,
} from 'lucide-react';
import { usePlayer } from '../core/media.ts';
import { noteLabels, type Lesson, type Note } from '../core/model.ts';
import { sheet, useUI } from '../core/navigation.ts';
import { openLesson } from '../core/open.ts';
import { clamp, clock, excerpt, precise } from '../core/time.ts';
import { pageAt, pageOf, segmentAt } from '../core/timeline.ts';
import { originalFile, useData } from '../core/vault.ts';
import { termAt } from '../grounding/definitions.ts';
import { PageView } from '../reader/index.ts';
import { Empty, IconBtn, useLayer } from '../ui/common.tsx';
import { Photo, showNote, showPhoto } from '../ui/Notes.tsx';
import { Excerpt, type ClipControl } from '../ui/OriginalAudio.tsx';
import { useLessonAudio } from '../pwa/status.ts';
import { explore, Rich } from '../ui/Rich.tsx';
import { displayText } from '../ui/slideText.ts';
import { around, frameAt, placement, type Scene, type SceneWindow } from './window.ts';
import { usePhoneLayout } from '../ui/viewport.ts';
import './moment.css';

export function MomentLink({ l, n, transcript }: { l: Lesson; n: Note; transcript?: boolean }) {
  const busy = usePlayer((p) => p.recording !== 'off');
  if (busy || (!l.audio && !l.cues.length)) return null;
  const open = () => sheet('回看这一刻', <Moment id={l.id} note={n.id} />, 'xl');
  // A photo may be pinned to a different slide. Nearby captions sometimes
  // describe the next problem. Quote only a line active at the saved instant.
  const cue = transcript && l.cues.find((c) => c.start <= n.time && n.time < c.end && c.text.trim());
  if (cue)
    return (
      <button type="button" className="moment-caption" onClick={open}>
        <small>
          {clock(n.time)} · {cue.origin === 'asr' ? '自动转写' : '课堂字幕'}
          <ArrowUpRight size={13} />
        </small>
        <span>{excerpt(cue.text, 90)}</span>
      </button>
    );
  return (
    <button className="moment-link" onClick={open}>
      <GalleryVerticalEnd size={18} />
      <b>回看这一刻</b>
      <time>{clock(n.time)}</time>
      <ChevronRight size={16} />
    </button>
  );
}

function Moment({ id, note }: { id: string; note: string }) {
  const l = useData().lessons.find((x) => x.id === id);
  const n = l?.notes.find((x) => x.id === note);
  const layer = useLayer();
  const active = useUI((u) => u.layers.at(-1)?.id === layer);
  const busy = usePlayer((p) => p.recording !== 'off');
  if (!l || !n || (!l.audio && !l.cues.length)) return <Empty title="这段课堂记录已移除" />;
  if (busy) return <Empty title="保存录音后再回看" />;
  return <Replay key={[l.audio, n.time, l.duration].join(':')} l={l} n={n} active={active} />;
}

function Replay({ l, n, active }: { l: Lesson; n: Note; active: boolean }) {
  const audio = useLessonAudio(l);
  const clip = useMemo(() => around(l, n), [l, n]);
  const [at, set] = useState(n.time);
  const speaker = useRef<ClipControl>(null);
  const seek = useCallback((t: number) => {
    if (speaker.current) speaker.current.seek(t);
    else set(t);
  }, []);
  const frame = frameAt(clip, at);
  const photos = useMemo(() => {
    const pictures = clip.events.flatMap((e) => (e.kind === 'note' && e.note.file ? [e.note] : []));
    if (n.file) pictures.unshift(n);
    return pictures;
  }, [clip, n]);
  const closest = photos.reduce<Note | undefined>(
    (best, p) => (!best || Math.abs(p.time - frame) < Math.abs(best.time - frame) ? p : best),
    undefined,
  );
  const row = segmentAt(l, frame);
  const page = pageOf(l, n);
  const mapped = pageAt(l, n.time);
  return (
    <div className="moment">
      <div className="moment-mark">
        {n.file ? (
          <button
            className="moment-thumb"
            aria-label={n.board ? '查看这条记录的板面' : '查看这条记录的原图'}
            onClick={() => showPhoto(n.file!, n.text, n.board)}
          >
            <Photo id={n.file} alt={n.text} board={n.board} />
          </button>
        ) : (
          <Flag size={18} />
        )}
        <div>
          <small>
            {noteLabels[n.type]} · P{page + 1}
            {mapped !== page && '（固定） · 时间轴 P' + (mapped + 1)}
          </small>
          <strong>{excerpt(n.text, 132)}</strong>
        </div>
        <button
          className="moment-return"
          onClick={() => seek(n.time)}
          aria-label={'回到标记 ' + precise(n.time)}
        >
          <RotateCcw size={14} />
          {clock(n.time)}
        </button>
      </div>
      {audio ? (
        <Excerpt
          ref={speaker}
          lesson={l}
          start={clip.start}
          end={clip.end}
          initial={n.time}
          active={active}
          onPosition={set}
        />
      ) : (
        <div className="moment-scrub">
          <span>
            <Captions size={17} />
            仅转写
          </span>
          <input
            type="range"
            value={at}
            min={clip.start}
            max={clip.end}
            step="any"
            aria-label="转写片段进度"
            aria-valuetext={precise(at)}
            onChange={(e) => seek(e.currentTarget.valueAsNumber)}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
              e.preventDefault();
              seek(clamp(at + (['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 1), clip.start, clip.end));
            }}
          />
          <time>{clock(at)}</time>
        </div>
      )}
      <div className="moment-body">
        <div className="moment-left">
          <div className="moment-deck">
            <button className="moment-open" onClick={() => openLesson(l, { time: at, page: row.page })}>
              <div>
                <small>
                  P{row.page + 1} · {placement(l, row)}
                </small>
                <b>{excerpt(l.slides[row.page].title, 90)}</b>
              </div>
              <span>
                打开课堂
                <ArrowUpRight size={15} />
              </span>
            </button>
            <Snapshot l={l} page={row.page} />
          </div>
          {closest?.file && (
            <button
              className="moment-still"
              aria-label={(closest.board ? '查看板面 · ' : '查看原图 · ') + precise(closest.time)}
              onClick={() => showPhoto(closest.file!, closest.text, closest.board)}
            >
              <Photo key={closest.file} id={closest.file} alt={closest.text} board={closest.board} />
              <span>
                <ImageIcon size={14} /> {clock(closest.time)} · P{pageOf(l, closest) + 1}
              </span>
            </button>
          )}
        </div>
        <Sequence l={l} clip={clip} at={frame} seek={seek} />
      </div>
    </div>
  );
}

// Keep a single reader across visits; rendering a new page cancels any
// pending render. Text notes still work when the original isn't on disk.
const Snapshot = memo(function Snapshot({ l, page }: { l: Lesson; page: number }) {
  const phone = usePhoneLayout();
  const id = l.deck;
  const visual = id && l.files.some((f) => f.id === id && /\.(pptx|pdf|lens)$/i.test(f.name));
  const [file, load] = useState<{ id: string; raw?: File }>();
  const [failed, fail] = useState<number>();
  useEffect(() => {
    if (!id || !visual) return;
    let live = true;
    originalFile(l, id).then(
      (raw) => {
        if (live) load({ id, raw });
      },
      () => {
        if (live) load({ id });
      },
    );
    return () => {
      live = false;
    };
  }, [l.id, id, visual]);
  const show = id && visual && file?.id === id;
  const raw = show && file.raw;
  const text = displayText(l.slides[page]).body.trim();
  return (
    <div key={page} className="moment-paper">
      {raw && failed !== page && (
        <PageView
          file={raw}
          page={page}
          lookupTerm={(text, offset) => termAt(l, text, offset)}
          onText={(text) => explore(l, page, text)}
          onError={() => fail(page)}
        />
      )}
      {visual && !show && <small className="sub">打开原页…</small>}
      {show && (!raw || failed === page) && <small className="sub">原页暂不可用</small>}
      {(!visual || (show && (!raw || failed === page))) &&
        text &&
        (phone ? (
          <button
            className="moment-glance"
            type="button"
            aria-label={'展开第 ' + (page + 1) + ' 页原文与释义'}
            onClick={() =>
              sheet('P' + (page + 1) + ' · 课件原文', <Rich text={text} lesson={l} page={page} />)
            }
          >
            <Rich text={excerpt(text, 140)} lesson={l} page={page} as="span" clickable={false} />
            <BookOpenText size={17} />
          </button>
        ) : (
          <Rich text={text.length > 720 ? excerpt(text, 720) : text} lesson={l} page={page} />
        ))}
    </div>
  );
});

type SequenceProps = { l: Lesson; clip: SceneWindow; at: number; seek: (t: number) => void };
const batch = 32;
function Sequence({ l, clip, at, seek }: SequenceProps) {
  const { events } = clip;
  const scroll = useRef<HTMLDivElement>(null);
  const [chunk, setChunk] = useState<number>();
  const current = events.findLastIndex((e) => e.at <= at);
  const from =
    Math.min(
      chunk ?? Math.max(0, Math.floor(current / batch)),
      Math.max(0, Math.ceil(events.length / batch) - 1),
    ) * batch;
  const visible = useMemo(() => events.slice(from, from + batch), [events, from]);
  useLayoutEffect(() => {
    const box = scroll.current;
    const next = box?.querySelector<HTMLElement>('[data-follow]');
    if (!box || !next || chunk != null) return;
    // The first render lives in a closed dialog until its owner calls
    // showModal(). Follow inside this column, never scroll the whole sheet.
    const reveal = () => {
      const y = next.offsetTop;
      const space = Math.max(0, box.clientHeight - next.offsetHeight);
      const edge = Math.min(24, space / 3);
      if (y < box.scrollTop + edge || y > box.scrollTop + space - edge)
        box.scrollTop = Math.max(0, y - space * 0.52);
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(box);
    return () => observer.disconnect();
  }, [current, chunk, visible]);
  const images = useMemo(
    () => visible.filter((e) => e.kind === 'note' && e.note.file).slice(0, 3),
    [visible],
  );
  if (!events.length)
    return (
      <div className="moment-empty">
        <Captions size={24} />
        <span>这段时间没有转写或其他记录。</span>
      </div>
    );
  return (
    <div className="moment-sequence" aria-label="片段中的课堂记录" role="region" ref={scroll}>
      {from > 0 && (
        <button
          className="link"
          onClick={() => {
            setChunk(from / batch - 1);
            scroll.current!.scrollTop = 0;
          }}
        >
          前面的记录
        </button>
      )}
      {visible.map((e, i) => (
        <MomentRow
          key={e.key}
          e={e}
          l={l}
          seek={seek}
          image={images.includes(e)}
          follow={from + i === current}
          on={e.kind === 'cue' ? e.cue.start <= at && at < e.cue.end : e.at === at && current === from + i}
        />
      ))}
      {from + batch < events.length && (
        <button
          className="link"
          onClick={() => {
            setChunk(from / batch + 1);
            scroll.current!.scrollTop = 0;
          }}
        >
          后面的记录
        </button>
      )}
      {chunk != null && (
        <button className="link" onClick={() => setChunk(undefined)}>
          跟随进度
        </button>
      )}
    </div>
  );
}

const MomentRow = memo(function MomentRow({
  l,
  e,
  seek,
  on,
  follow,
  image,
}: {
  l: Lesson;
  e: Scene;
  seek: (t: number) => void;
  on: boolean;
  follow: boolean;
  image: boolean;
}) {
  const n = e.kind === 'note' ? e.note : undefined;
  const c = e.kind === 'cue' ? e.cue : undefined;
  const text =
    e.kind === 'page'
      ? 'P' + (e.row.page + 1) + ' · ' + excerpt(l.slides[e.row.page].title, 42)
      : e.kind === 'note'
        ? e.note.text
        : e.cue.text;
  const Icon =
    e.kind === 'page' ? Presentation : e.kind === 'note' ? (e.note.file ? ImageIcon : NotebookPen) : Captions;
  const title =
    e.kind === 'page'
      ? placement(l, e.row)
      : n
        ? noteLabels[n.type] + ' · P' + (pageOf(l, n) + 1)
        : c?.origin === 'asr'
          ? '自动转写'
          : '转写';
  return (
    <div
      className={'moment-row is-' + e.kind}
      data-follow={follow || undefined}
      aria-current={on ? 'time' : undefined}
    >
      <button
        className="moment-time"
        onClick={() => seek(e.at)}
        aria-label={'定位到 ' + precise(e.at) + ' · ' + title}
        title={precise(e.at)}
      >
        {clock(e.at)}
      </button>
      <button className="moment-text" onClick={() => (n ? showNote(l, n.id) : seek(e.at))}>
        {image && n?.file && <Photo id={n.file} alt={n.text} board={n.board} />}
        {(!c || c.origin === 'asr' || c.start < e.at) && (
          <small>
            <Icon size={14} />
            {title}
            {c && c.start < e.at ? ' · 续上句' : ''}
          </small>
        )}
        <span>{excerpt(text, 320)}</span>
      </button>
      {c && c.text.trim() && (
        <IconBtn
          icon={BookOpenText}
          size={17}
          label={'查看释义与关联 · ' + precise(c.start)}
          onClick={() => explore(l, pageAt(l, e.at), c.text)}
        />
      )}
    </div>
  );
});
