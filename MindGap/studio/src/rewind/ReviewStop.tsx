import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  BookOpenCheck,
  Brain,
  Check,
  CheckCheck,
  CirclePlay,
  CornerUpRight,
  NotebookPen,
  PencilLine,
  Undo2,
} from 'lucide-react';
import { close, sheet } from '../core/navigation.ts';
import { compareRecall } from '../recall/index.ts';
import { Photo, showPhoto } from '../ui/Notes.tsx';
import { gapFor } from '../core/gaps.ts';
import { useLessonAudio } from '../pwa/status.ts';
import { titleOf, type Note } from '../core/model.ts';
import { pageOf, segmentAt, timeline } from '../core/timeline.ts';
import { clock, excerpt } from '../core/time.ts';
import { placement } from '../moment/window.ts';
import { practice, proposals } from '../screens/Practice.tsx';
import { Btn } from '../ui/common.tsx';
import { RecallCheck } from '../ui/Memory.tsx';
import { Rich } from '../ui/Rich.tsx';
import { displayText } from '../ui/slideText.ts';
import { Listen, Lines } from './Listen.tsx';
import { linkedRecall, passage, promptFor, type StopView } from './session.ts';

type Props = StopView & {
  active: boolean;
  draft: string;
  saved?: Note;
  dirty: boolean;
  write: (s: string) => void;
  save: () => void;
  undo: () => void;
  advance: (resolved: boolean) => void;
  leave: (go: () => void) => void;
  jump: () => void;
};

export function ReviewStop({
  l,
  n,
  active,
  draft,
  saved,
  dirty,
  write,
  save,
  undo,
  advance,
  leave,
  jump,
}: Props) {
  const [step, setStep] = useState(n.solved ? 2 : 0);
  const fieldId = useId();
  const body = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [clipped, setClipped] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const page = pageOf(l, n);
  const slide = l.slides[page];
  const clip = useMemo(() => passage(l, n), [l, n]);
  const prior = useMemo(() => linkedRecall(l, n), [l, n]);
  const gap = useMemo(() => gapFor(l, n), [l, n]);
  const question = promptFor(l, n);
  useLayoutEffect(() => {
    const el = heading.current;
    if (!el) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1 || question.length > 180);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [question]);
  const picture = useMemo(
    () =>
      l.notes
        .filter(
          (note) =>
            (note.type === 'photo' || note.type === 'ink') &&
            note.file &&
            pageOf(l, note) === page &&
            (!clip || (note.time >= clip.start && note.time < clip.end)),
        )
        .sort((a, b) => Math.abs(a.time - n.time) - Math.abs(b.time - n.time))[0],
    [l, n, page, clip],
  );
  const source = useMemo(() => displayText(slide).body.trim(), [slide]);
  const audio = useLessonAudio(l) && !!clip;
  const caption = !!clip?.lines.length;
  const phases = [
    { title: audio ? '听原声' : caption ? '看字幕' : '看课件', icon: audio ? CirclePlay : BookOpen },
    { title: '我来讲', icon: PencilLine },
    { title: '核对', icon: BookOpenCheck },
  ];
  useLayoutEffect(() => {
    body.current?.scrollTo({ top: 0 });
    body.current?.parentElement?.scrollTo({ top: 0 });
    if (step === 1 && matchMedia('(pointer: fine) and (min-width:741px)').matches)
      input.current?.focus({ preventScroll: true });
  }, [step]);
  const reading = (
    <div className="rw-source">
      <div>
        <BookOpen size={16} />
        课件原文 · P{page + 1}
      </div>
      {question !== slide.title && <b>{slide.title}</b>}
      {source ? (
        <>
          <Rich lesson={l} page={page} text={source.slice(0, 2400)} clickable={false} />
          {source.length > 2400 && (
            <button className="link" onClick={jump}>
              回课堂读完整一页
            </button>
          )}
        </>
      ) : (
        <p>本页没有可对照的文字。可回课堂查看原页、照片和笔记。</p>
      )}
    </div>
  );
  function confirmResolution() {
    if (n.solved) return advance(false);
    const items = draft.trim() && compareRecall(l, page, draft.trim(), timeline(l)).items;
    if (!items || !items.length) return advance(true);
    const id = sheet(
      '还有 ' + items.length + ' 处值得核对',
      <div className="stack">
        <p>{items[0].detail}</p>
        <div className="rw-source">
          <b>
            {items[0].source} · P{page + 1}
          </b>
          {items[0].quote}
        </div>
        <p className="sub">这是原句对照提示。你可以修改解释，或核对后手动解决。</p>
        <div className="between wrap">
          <Btn
            tone="quiet"
            onClick={() => {
              close(id);
              advance(true);
            }}
          >
            {dirty ? '仍然保存并解决' : '仍标为已解决'}
          </Btn>
          <Btn
            tone="accent"
            icon={PencilLine}
            onClick={() => {
              close(id);
              requestAnimationFrame(() => input.current?.focus());
            }}
          >
            再改一改
          </Btn>
        </div>
      </div>,
      's',
    );
  }
  const resolved = n.solved;
  return (
    <>
      <div className="rw-heading">
        <div>
          {n.sample && <small>示例</small>}
          <span className="cut">{titleOf(l)}</span>
          <strong>P{page + 1}</strong>
          {clip && <time>· {clock(n.time)}</time>}
          <button type="button" onClick={jump}>
            回课堂
            <CornerUpRight size={15} />
          </button>
        </div>
        <div className="rw-question">
          <h2 ref={heading} aria-live="polite" title={question}>
            {excerpt(question, 180)}
          </h2>
          {clipped && (
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label="查看完整疑问"
              onClick={() => sheet('完整疑问', <p className="rw-full">{question}</p>, 's')}
            >
              展开
            </button>
          )}
        </div>
      </div>
      <div className="rw-phases" role="group" aria-label="复盘步骤">
        {phases.map(({ title, icon: Icon }, i) => (
          <button type="button" key={i} aria-pressed={step === i} onClick={() => setStep(i)}>
            <Icon size={17} />
            {title}
          </button>
        ))}
      </div>
      <div className="rw-body" ref={body}>
        <div hidden={step !== 0}>
          {clip && (audio || caption) && (clip.page !== page || segmentAt(l, n.time).method !== 'manual') && (
            <p className="rw-timing">
              时间轴 P{clip.page + 1} · {placement(l, segmentAt(l, n.time))}
              {clip.page !== page && '。疑问固定在 P' + (page + 1) + '，请分开核对。'}
            </p>
          )}
          {clip && audio ? (
            <Listen
              key={[l.audio, clip.start, clip.end].join(':')}
              l={l}
              n={n}
              clip={clip}
              active={active && step === 0}
            />
          ) : caption && clip ? (
            <div className="rw-text-only">
              <div>课堂字幕 · {l.audio ? '示例录音未缓存' : '无录音'}</div>
              <Lines clip={clip} at={clip.mark} />
            </div>
          ) : (
            reading
          )}
          {picture?.file && (
            <button
              type="button"
              className="rw-picture"
              onClick={() => showPhoto(picture.file!, picture.text, picture.board)}
            >
              <Photo id={picture.file} alt="" board={picture.board} />
              <span>
                <b>
                  同页{picture.type === 'ink' ? '手写' : picture.board ? '板面' : '照片'}
                  {clip ? ' · ' + clock(picture.time) : ''}
                </b>
                <span className="clamp">{excerpt(picture.ocr || picture.text || '查看大图', 90)}</span>
              </span>
            </button>
          )}
          {(audio || caption) && (
            <details className="rw-page">
              <summary>对照 P{page + 1} 的课件原文</summary>
              {reading}
            </details>
          )}
        </div>
        {step !== 0 && (
          <div className="rw-thought">
            <label htmlFor={fieldId}>{step === 1 ? '试着用自己的话解释一下' : '我的理解'}</label>
            <textarea
              ref={input}
              id={fieldId}
              aria-label="我的理解"
              placeholder="关键条件是什么？换一个例子还能成立吗？"
              rows={step === 1 ? 5 : 2}
              maxLength={6000}
              value={draft}
              onChange={(e) => write(e.target.value)}
            />
            <div className="rw-save">
              <span>
                {saved && draft.trim() && !dirty ? (
                  <>
                    <CheckCheck size={15} />
                    已保存到 P{page + 1}
                  </>
                ) : (
                  draft.length + ' / 6000'
                )}
              </span>
              <Btn small icon={NotebookPen} tone="quiet" onClick={save} disabled={!dirty}>
                {saved ? '更新笔记' : '保存到笔记'}
              </Btn>
            </div>
            {prior && prior.id !== saved?.id && (
              <details className="rw-page">
                <summary>上次写的理解 · {prior.created}</summary>
                <p>{prior.text}</p>
              </details>
            )}
            {step === 1 && <p className="rw-hint">写不全也可以。下一步会对照当时的原文，你可以再补充。</p>}
            {step === 2 && (
              <>
                <RecallCheck l={l} i={page} text={draft} previewOnly={dirty} />
                {reading}
                <div className="rw-test">
                  <div>
                    <b>{gap.best ? '换道题，试试能否独立回答' : '想检验这条疑问？'}</b>
                    <span>{gap.best ? gap.status : '先挑选与疑问相关的题，再加入复习。'}</span>
                  </div>
                  <Btn
                    tone="soft"
                    icon={Brain}
                    onClick={() =>
                      leave(() => (gap.best ? practice(l, gap.best, true) : proposals(l, page, n)))
                    }
                  >
                    {gap.best ? (gap.best.sample ? '做示例题' : '做关联题') : '从本页出题'}
                  </Btn>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      <footer className="rw-actions">
        {resolved ? (
          <Btn tone="quiet" icon={Undo2} onClick={undo}>
            撤销解决
          </Btn>
        ) : (
          <Btn tone="quiet" onClick={() => advance(false)}>
            {dirty ? '保存并稍后看' : '稍后再看'}
          </Btn>
        )}
        {step < 2 ? (
          <Btn tone="accent" onClick={() => setStep(step + 1)}>
            {step === 0 ? '我来讲讲' : '对照原文'}
            <ArrowRight size={16} />
          </Btn>
        ) : (
          <Btn tone="accent" icon={resolved ? ArrowRight : Check} onClick={confirmResolution}>
            {resolved ? (dirty ? '保存并继续' : '继续复盘') : dirty ? '保存并解决' : '标为已解决'}
          </Btn>
        )}
      </footer>
    </>
  );
}
