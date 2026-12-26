import { useDeferredValue, useEffect, useRef, useMemo, useState } from 'react';
import { BookOpen, ChevronRight, Focus, Headphones, MessageCircle, Minus, Plus } from 'lucide-react';
import { type Card, type Lesson, isDemoAudio } from '../core/model.ts';
import { change, getLesson, originalFile, readFile } from '../core/vault.ts';
import { clock, excerpt } from '../core/time.ts';
import { timeline, originLabel, cuesAt, segmentAt } from '../core/timeline.ts';
import { pause, isBusy } from '../core/media.ts';
import { sampleAudio } from '../core/engines.ts';
import { sheet, work, toast, ui } from '../core/navigation.ts';
import { compareRecall, type RecallItem } from '../recall/index.ts';
import { Occlusion } from '../occlusion/index.ts';
import { Paper, type PaperControls } from '../occlusion/Paper.tsx';
import { makeCard } from '../screens/Practice.tsx';
import { Badge, Btn, IconBtn, ErrorLine, Section } from './common.tsx';
import { Rich } from './Rich.tsx';
import { ask } from './Chat.tsx';
import '../styles/memory.css';

export function hasOriginal(l: Lesson) {
  return !!l.deck && l.files.some((f) => f.id === l.deck && /\.(pdf|pptx|lens)$/i.test(f.name));
}

export function openMasks(l: Lesson, page: number) {
  if (isBusy()) return toast('录音保留中，保存后再挖空复习。', 'info');
  if (!hasOriginal(l)) return toast('请导入带有固定原页的课件。', 'info');
  pause();
  const route = ui().route.key,
    active = ui().layers.at(-1)?.id;
  work(async () => {
    const file = await originalFile(l, l.deck!);
    if (route !== ui().route.key || active !== ui().layers.at(-1)?.id) return;
    const initial = getLesson(l.id).masks?.[page] ?? [];
    sheet(
      '原页挖空 · P' + (page + 1),
      <Occlusion
        file={file}
        page={page}
        initial={initial}
        start={initial.length ? 'review' : 'edit'}
        onSave={(items) =>
          change(l.id, (x) => {
            if (x.deck !== l.deck) throw Error('原件已变化，请重新打开这页。');
            if (items.length) (x.masks ??= {})[page] = items;
            else if (x.masks) delete x.masks[page];
          })
        }
        onRecall={(prompt, { x, y, w, h, prompt: custom }) => {
          const question = custom.trim()
            ? prompt
            : '请补全「' + excerpt(l.slides[page].title, 65) + '」图中遮住的内容。';
          makeCard(getLesson(l.id), page, {
            question,
            figure: { x, y, w, h },
            answer: '请对照图上绿框标出的原文。',
          });
        }}
      />,
      'xl',
    );
  });
}

export function RecallFigure({
  lesson: l,
  card: c,
  reveal,
}: {
  lesson: Lesson;
  card: Card;
  reveal: boolean;
}) {
  const controls = useRef<PaperControls>(null);
  const [file, load] = useState<File>(),
    [error, setError] = useState(''),
    [scale, setScale] = useState(1);
  const items = useMemo(() => [{ ...c.figure!, id: c.id, prompt: c.question }], [c.figure, c.id, c.question]);
  const open = useMemo(() => new Set<string>(reveal ? [c.id] : []), [reveal, c.id]);
  useEffect(() => {
    let live = true;
    originalFile(l, l.deck!)
      .then((f) => {
        if (live) load(f);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [l.deck, l.id]);
  useEffect(() => {
    if (reveal) controls.current?.focus(c.id);
  }, [reveal, c.id]);
  if (error) return <ErrorLine message={error} />;
  if (!file) return <p className="sub">正在读取课件原页…</p>;
  return (
    <div className="oc-studio recall-figure">
      <Paper
        ref={controls}
        file={file}
        page={c.page}
        items={items}
        active={c.id}
        tool="review"
        open={open}
        onScale={setScale}
        onReady={() => controls.current?.focus(c.id)}
        onSelect={(_, hit) => {
          if (hit && !reveal) toast('先写下你的回忆，再点「对照原文」翻开。', 'info');
        }}
        onPut={() => {}}
        onRemove={() => {}}
        onNotice={setError}
      />
      <div className="between">
        <Btn small tone="quiet" icon={Focus} onClick={() => controls.current?.focus(c.id)}>
          定位区域
        </Btn>
        <div className="oc-zoom">
          <IconBtn
            label="缩小原图"
            icon={Minus}
            disabled={scale <= 1}
            onClick={() => controls.current?.zoom(scale - 0.5)}
          />
          <button type="button" onClick={() => controls.current?.zoom(1)} aria-label="恢复原图大小">
            {Math.round(scale * 100)}%
          </button>
          <IconBtn
            label="放大原图"
            icon={Plus}
            disabled={scale >= 5}
            onClick={() => controls.current?.zoom(scale + 0.5)}
          />
        </div>
      </div>
    </div>
  );
}

// A short player that never changes the lecture playhead or the student's draft.
export function OriginalAudio({ l, time }: { l: Lesson; time: number }) {
  const [src, setSrc] = useState(isDemoAudio(l) ? sampleAudio : ''),
    [error, warn] = useState('');
  const row = segmentAt(l, time);
  const end = Math.min(l.duration, time + 24, Math.max(time + 2, row?.end ?? l.duration));
  useEffect(() => {
    if (!l.audio || isDemoAudio(l)) return;
    let url = '',
      live = true;
    readFile(l.audio)
      .then((b) => {
        if (live) {
          url = URL.createObjectURL(b);
          setSrc(url);
        }
      })
      .catch((e) => {
        if (live) warn(e.message);
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [l.audio]);
  if (error) return <ErrorLine message={error} />;
  return (
    <div className="memory-audio">
      <span>
        <Headphones size={15} />
        原声 · {clock(time)} – {clock(end)}
      </span>
      {src && (
        <audio
          aria-label="回听课堂原声"
          controls
          preload="metadata"
          src={src}
          onLoadedMetadata={(e) => (e.currentTarget.currentTime = time)}
          onError={() => warn('原声无法播放，请检查课堂文件。')}
          onPlay={(e) => {
            const a = e.currentTarget;
            if (a.currentTime < time || a.currentTime >= end - 0.05) a.currentTime = time;
          }}
          onTimeUpdate={(e) => {
            const a = e.currentTarget;
            if (a.currentTime >= end && !a.paused) a.pause();
          }}
        />
      )}
    </div>
  );
}

function contrast(l: Lesson, i: number, item: RecallItem) {
  const { time, source, quote, student, title, detail } = item;
  pause();
  const row = timeline(l)[i];
  const audible = l.audio && !row.unseen;
  const heading =
    source +
    ' · P' +
    (i + 1) +
    (audible ? ' · ' + clock(time) + (source === '课件' ? ' 页首（' + originLabel(row) + '）' : '') : '');
  const ref =
    source === '课件' ? cuesAt(l, i).find((c) => c.start >= time && c.start < time + 24) : undefined;
  const question = student
    ? '依据这一页，核对这句话：' + student
    : '回忆「' + l.slides[i].title + '」的' + item.kind + '。';
  sheet(
    '对照课堂 · ' + item.kind,
    <div className="stack">
      <h3>{title}</h3>
      {student && (
        <div className="box">
          <small className="sub">我的回忆</small>
          <p>{student}</p>
        </div>
      )}
      <div className="memory-ref">
        <b>{heading}</b>
        <Rich lesson={l} page={i} text={quote} />
      </div>
      <p>{detail}</p>
      {ref && (
        <small className="sub">
          {ref.origin === 'asr' ? '自动转写，待核对' : '对应转写'} · {ref.text}
        </small>
      )}
      {audible && <OriginalAudio l={l} time={time} />}
      <div className="actions">
        <Btn icon={MessageCircle} onClick={() => ask(l, i, question, { material: quote, time })}>
          结合原文讲解
        </Btn>
        <Btn
          tone="accent"
          icon={Plus}
          onClick={() => makeCard(l, i, { question, answer: quote + '\n\n' + detail, time })}
        >
          做成复习卡
        </Btn>
      </div>
    </div>,
  );
}

export function RecallCheck({ l, i, text }: { l: Lesson; i: number; text: string }) {
  const phrase = useDeferredValue(text.trim());
  const result = useMemo(() => (phrase ? compareRecall(l, i, phrase, timeline(l)) : null), [l, i, phrase]);
  if (!result || !text.trim()) return null;
  const { items, covered, limited } = result;
  return (
    <div className="recall-contrast" aria-label="回忆对照" aria-busy={phrase !== text.trim()}>
      <Section title="值得核对" icon={BookOpen} count={items.length || undefined} />
      {items.map((x, j) => (
        <button key={j} className="recall-pair" onClick={() => contrast(l, i, x)}>
          <span>
            <Badge tone="peach">{x.kind}</Badge>
            <b>{x.title}</b>
            <ChevronRight size={16} />
          </span>
          {x.student && (
            <span>
              <small>我写的</small>
              <span className="clamp">{x.student}</span>
            </span>
          )}
          <span>
            <small>
              {x.source} P{i + 1}
            </small>
            <span className="clamp">{x.quote}</span>
          </span>
          <span className="memory-tip">{x.detail}</span>
        </button>
      ))}
      {!items.length && <p>暂未发现能直接对照的差异。试试用一个例子检验自己的理解。</p>}
      {covered.length > 0 && <p>提到了：{covered.join('、')}</p>}
      {limited && <p>{limited}</p>}
    </div>
  );
}
