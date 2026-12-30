import { useEffect, useId, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  AudioLines,
  ChevronDown,
  ChevronUp,
  Headphones,
  ScanSearch,
  CircleCheck,
  FileAudio,
  LoaderCircle,
  Play,
  ShieldCheck,
  Square,
  Upload,
} from 'lucide-react';
import { isDemoAudio, type Lesson } from '../core/model.ts';
import { recordingSource } from '../core/recordingSource.ts';
import { segmentAt } from '../core/timeline.ts';
import { clipTime } from '../core/voice.ts';
import { hz } from '../handout/pcm.ts';
import { Btn } from '../ui/common.tsx';
import { audioTypes } from '../combined/Materials.tsx';
import type { Passage } from './segments.ts';
import { Trace } from './Trace.tsx';
import { ImportBookmark } from './Bookmarks.tsx';
import { useSound } from './useSound.ts';
import { finder } from './locateClient.ts';
import { tape } from './lessonAudio.ts';
import { changedExample, testSignal, clipFile, pcmSamples, tick } from './clip.ts';
import { pair } from './pair.ts';
import { align } from './align.ts';
import { maxClipBytes, type Matches } from './query.ts';

type Example = 'noise' | 'change';
type SetOfMatches = Matches & { demo?: Example };

async function example(lesson: Lesson, mode: Example, signal: AbortSignal) {
  if (!isDemoAudio(lesson)) throw Error('请先选择片段。');
  if (mode === 'noise') return testSignal(await tape(lesson, 330, 394, signal));
  const samples = await tape(lesson, 330, 483, signal);
  return clipFile(changedExample(samples.subarray(0, 64 * tick), samples.subarray(15 * hz)));
}
function Results({
  lesson,
  result,
  choose,
  index,
  setIndex,
  clear,
  retry,
}: {
  lesson: Lesson;
  result: SetOfMatches;
  index: number;
  setIndex: (index: number) => void;
  choose: (p: Passage) => void;
  clear: () => void;
  retry: (example: Example) => void;
}) {
  const { snippet } = result;
  const isMark = !snippet;
  const sound = useSound();
  const selected = result.candidates[index];
  const [selection, pick] = useState<number | 'hint' | undefined>(
    result.demo === 'change' ? 'hint' : undefined,
  );
  const [narrow, zoom] = useState(false);
  const [version, preview] = useState<{ index: number; file: Blob; a?: Int16Array; b: Int16Array }>();
  const [error, fail] = useState('');
  const source = version?.index === index ? version.file : undefined;
  const maximum = Math.floor(lesson.duration * 10);
  const ticks = Math.min(maximum, Math.round(result.seconds * 10), 260);
  const from = selected ? Math.max(0, Math.min(maximum - ticks, Math.round(selected.start * 10))) : 0;
  const to = from + ticks;
  const page = segmentAt(lesson, from / 10).page;
  const offset = selected ? selected.start - from / 10 : 0;
  const fit = useMemo(() => {
    if (version?.a && version.index === index) return align(version.a, version.b, offset);
  }, [version, index, offset]);
  const hint = fit?.change?.part ?? selected?.review;
  const part = selection === 'hint' ? hint : selection;
  const change = fit?.change?.part === part ? fit?.change : undefined;
  const piece = useMemo(() => {
    if (part === undefined || !version?.a || version.index !== index || !selected) return;
    return pair(version.a, version.b, fit?.offset ?? offset, part, narrow ? change : undefined);
  }, [version, index, selected, offset, part, fit, narrow, change]);
  const hearing =
    sound.kind === 'pair' && piece
      ? sound.elapsed < piece.seconds
        ? 'A'
        : sound.elapsed >= piece.secondAt
          ? 'B'
          : 'rest'
      : undefined;
  function region(side: 'a' | 'b', length: number) {
    const r = piece?.[side];
    if (!r) return;
    const lead = Math.max(0, (side === 'a' ? -1 : 1) * (fit?.offset ?? 0));
    return {
      from: r.from / length,
      to: r.to / length,
      focus: change && { from: (lead + change.first / hz) / length, to: (lead + change.last / hz) / length },
    };
  }
  function progress(side: 'a' | 'b', length: number) {
    if (sound.kind === side) return sound.elapsed / length;
    if (!piece || hearing !== side.toUpperCase()) return 0;
    return (piece[side].from + sound.elapsed - (side === 'a' ? 0 : piece.secondAt)) / length;
  }
  const expanded = part !== undefined && !!piece;
  function selectPart(next?: number) {
    sound.stop();
    zoom(false);
    pick(next);
  }
  useEffect(() => {
    if (!selected) return;
    const job = new AbortController();
    fail('');
    Promise.all([tape(lesson, from, to, job.signal), snippet?.arrayBuffer()])
      .then(([pcm, sample]) => {
        if (!job.signal.aborted)
          preview({ index, file: clipFile(pcm), a: sample ? pcmSamples(sample) : undefined, b: pcm });
      })
      .catch((e) => {
        if (!job.signal.aborted) fail(e instanceof Error ? e.message : '无法播放课堂原声。');
      });
    return () => job.abort();
  }, [lesson, from, to, index, selected, snippet]);
  const mult = result.kind === 'multiple';
  const missing = result.kind === 'missing';
  const label = selected
    ? mult
      ? '有多处相似，请试听'
      : '找到一处相似声音'
    : missing
      ? '没有可靠的匹配'
      : '声音变化太少';
  return (
    <div className="ls-result">
      <div className="ls-result-title">
        <strong role="status">{label}</strong>
        <button className="link" type="button" onClick={clear}>
          {isMark ? '重新查找' : '重选片段'}
        </button>
      </div>
      {isMark && (
        <p className="ls-help">
          声音书签 · {result.seconds.toFixed(1)} 秒。
          {selected ? '请试听本机录音，核对老师说的内容。' : '书签不含原音。'}
        </p>
      )}
      {mult && (
        <div className="ls-choices" role="group" aria-label="候选位置">
          {result.candidates.map((c, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={index === i}
              onClick={() => {
                selectPart();
                setIndex(i);
              }}
            >
              {i + 1} · {clipTime(Math.round(c.start * 10))}
            </button>
          ))}
        </div>
      )}
      {selected ? (
        <p className="ls-where">
          P{page + 1} · {lesson.slides[page].title}{' '}
          <b>
            {clipTime(from)} – {clipTime(to)}
          </b>
        </p>
      ) : (
        <p className="ls-help">
          {missing
            ? isMark
              ? '请检查是否为同一来源的录音。重新录制、变速、剪接或噪声都可能影响定位。'
              : '请用本节课连续的原录音。剪接、变速、噪声或重新朗读都可能影响定位。'
            : '试试有人连续讲话的 5 到 12 秒。单音、静音或过短的有效声音难以区分。'}
        </p>
      )}
      <div className="ls-compare" data-audition={expanded}>
        {snippet && (
          <button
            type="button"
            className="ls-snippet"
            aria-label={sound.kind === 'a' ? '停止片段' : '试听片段'}
            onClick={() => sound.play(snippet, 'a')}
          >
            <div>
              <span>
                <b>A</b> {result.demo === 'change' ? '替换片段' : result.demo ? '加噪片段' : '所选片段'} ·{' '}
                {result.seconds.toFixed(1)} 秒
              </span>
              {sound.kind === 'a' ? <Square size={16} /> : <Play size={16} />}
            </div>
            <Trace
              bars={result.bars}
              position={progress('a', result.seconds)}
              region={region('a', result.seconds)}
            />
          </button>
        )}
        {selected && (
          <button
            type="button"
            className="ls-snippet ls-original"
            aria-label={sound.kind === 'b' ? '停止课堂原声' : '试听课堂原声'}
            disabled={!source}
            onClick={() => source && sound.play(source, 'b')}
          >
            <div>
              <span>
                {!isMark && <b>B</b>} {source ? '课堂原声' : error ? '暂时无法试听' : '正在提取原声…'}
              </span>
              {sound.kind === 'b' ? <Square size={16} /> : <Play size={16} />}
            </div>
            <Trace
              bars={selected.bars}
              position={progress('b', ticks / 10)}
              region={region('b', ticks / 10)}
            />
          </button>
        )}
      </div>
      {(error || sound.error) && (
        <p role="alert" className="ls-help">
          {error || sound.error}
        </p>
      )}
      {selected && (
        <>
          <div className="ls-compare-note">
            <p className="ls-help">
              {snippet && hint !== undefined ? (
                `第 ${hint + 1} 段差异较大。请对听，留意噪声影响。`
              ) : (
                <>
                  {selected.groups} / 5 段特征相似。
                  {snippet ? '请核对数字和条件。' : '相似读音可能对应不同的词。'}
                </>
              )}
              {mult && result.candidates.length >= 5 ? '仅显示前 5 处。' : ''}
            </p>
            {snippet && (
              <button
                type="button"
                className="ls-toggle-pair"
                disabled={!source}
                aria-expanded={expanded}
                onClick={() => selectPart(expanded ? undefined : (hint ?? 0))}
              >
                <Headphones size={16} />
                逐段对听{expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
            )}
          </div>
          {piece && part !== undefined && (
            <div className="ls-pair">
              <div role="group" aria-label="选择对听片段" className="ls-parts">
                {[0, 1, 2, 3, 4].map((k) => (
                  <button
                    type="button"
                    key={k}
                    aria-label={`对听第 ${k + 1} 段` + (k === hint ? '，差异较大' : '')}
                    aria-pressed={part === k}
                    onClick={() => selectPart(k)}
                  >
                    {k + 1}
                    {k === hint && <span className="ls-dot" aria-hidden="true" />}
                  </button>
                ))}
              </div>
              {change && (
                <div className="ls-focus">
                  <small>
                    变化处{' '}
                    {clipTime(from + Math.round(10 * (Math.max(0, fit?.offset ?? 0) + change.first / hz)))}
                  </small>
                  <button
                    type="button"
                    className="ls-toggle-pair"
                    aria-pressed={narrow}
                    onClick={() => {
                      sound.stop();
                      zoom(!narrow);
                    }}
                  >
                    {narrow ? <CircleCheck size={16} /> : <ScanSearch size={16} />}
                    只听变化附近
                  </button>
                </div>
              )}
              <div className="ls-pair-strip">
                <small aria-live="polite" aria-atomic="true">
                  {clipTime(from + Math.round(piece.b.from * 10))} –{' '}
                  {clipTime(from + Math.round(piece.b.to * 10))}
                </small>
                <Btn
                  tone="soft"
                  icon={hearing ? Square : Play}
                  onClick={() => sound.play(piece.clip, 'pair')}
                  aria-label={hearing ? '停止对听' : '先听 A，再听 B'}
                >
                  {hearing
                    ? hearing === 'rest'
                      ? '准备听 B'
                      : hearing === 'A'
                        ? '正在听 A'
                        : '正在听 B'
                    : '先听 A，再听 B'}
                </Btn>
              </div>
            </div>
          )}
          <Btn
            tone="accent"
            className="ls-full"
            icon={ArrowRight}
            onClick={() => choose({ from, to, approximate: false })}
          >
            精听这一处
          </Btn>
        </>
      )}
      {result.demo && (
        <div className="ls-example">
          <p className="ls-hint">
            {result.demo === 'change'
              ? 'A 换入了 0.26 秒其他讲解，原录音不变。'
              : 'A 已降音量并加噪。只用声音定位，不读字幕。'}
          </p>
          <button
            className="ls-toggle-pair"
            type="button"
            onClick={() => {
              sound.stop();
              retry(result.demo === 'noise' ? 'change' : 'noise');
            }}
          >
            {result.demo === 'change' ? '试试加噪声' : '换一小段'}
          </button>
        </div>
      )}
    </div>
  );
}

export function Find({
  lesson,
  choose,
  active,
}: {
  lesson: Lesson;
  choose: (p: Passage) => void;
  active: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [client] = useState(finder);
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState(-1);
  const [error, fail] = useState('');
  const [result, setResult] = useState<SetOfMatches>();
  const [warm, remember] = useState(false);
  const job = useRef<AbortController | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const help = useId();
  const [drag, hover] = useState(false);
  useEffect(
    () => () => {
      job.current?.abort();
      client.dispose();
    },
    [client],
  );
  function cancel() {
    job.current?.abort();
    job.current = null;
    client.dispose();
    setBusy(false);
    remember(false);
  }
  useEffect(() => {
    if (!active && job.current) cancel();
  }, [active]);
  async function submit(file?: File | string, mode: Example = 'noise') {
    if (job.current) return;
    const task = (job.current = new AbortController());
    const { signal } = task;
    setResult(undefined);
    setBusy(true);
    setPercent(-1);
    fail('');
    try {
      if (file && typeof file !== 'string' && (!file.size || file.size > maxClipBytes))
        throw Error('请选择非空且不超过 20 MB 的声音片段。');
      const sample = file ?? (await example(lesson, mode, signal));
      const source = warm ? undefined : await recordingSource(lesson, signal);
      signal.throwIfAborted();
      const found = await client.locate(source, sample, (p) => {
        if (!signal.aborted) setPercent(p);
      });
      if (!signal.aborted) {
        remember(found.indexed);
        setIndex(0);
        setResult({ ...found, demo: file ? undefined : mode });
      }
    } catch (e) {
      if (!signal.aborted) {
        client.dispose();
        remember(false);
        fail(e instanceof Error ? e.message : '未能读取录音。');
      }
    } finally {
      if (!signal.aborted) {
        setBusy(false);
        job.current = null;
      }
    }
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    hover(false);
    const files = e.dataTransfer.files;
    if (files.length === 1) void submit(files[0]);
    else fail('请一次选择一个本地音频文件。');
  }
  if (!active) return null;
  if (result)
    return (
      <Results
        lesson={lesson}
        index={index}
        setIndex={setIndex}
        result={result}
        choose={choose}
        clear={() => setResult(undefined)}
        retry={(mode) => void submit(undefined, mode)}
      />
    );
  if (busy)
    return (
      <div className="ls-scan">
        <LoaderCircle className="spin" size={27} />
        <p role="status">
          {percent < 0 ? (warm ? '正在对照声音…' : '正在读取声音片段…') : '正在分析这节课 · ' + percent + '%'}
        </p>
        {percent >= 0 && <progress value={percent} max="100" aria-label="分析课堂录音" />}
        <p>长录音首次分析可能需要一些时间。请保持窗口打开。</p>
        <Btn onClick={cancel}>停止定位</Btn>
      </div>
    );
  return (
    <div className="ls-entry">
      <p className="ls-title">这一小段，老师是什么时候讲的？</p>
      <p className="ls-help">在《{lesson.title}》里找原声，无需转写。建议选 5 到 12 秒连续讲话。</p>
      <input
        ref={field}
        hidden
        type="file"
        accept={audioTypes}
        aria-label="选择声音片段"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) void submit(file);
        }}
      />
      <button
        type="button"
        className={'ls-drop' + (drag ? ' over' : '')}
        aria-label="选择声音片段"
        aria-describedby={help}
        onClick={() => field.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          hover(true);
        }}
        onDragLeave={() => hover(false)}
        onDrop={drop}
      >
        <span className="ls-badge">
          <FileAudio size={25} />
        </span>
        <strong>
          <Upload size={16} />
          选择声音片段
        </strong>
        <small id={help}>3 到 26 秒 · 最多 20 MB</small>
        <small>支持 WAV、M4A、MP3 等音频</small>
      </button>
      {error && (
        <p className="ls-error" role="alert">
          <AlertCircle size={17} />
          {error}
        </p>
      )}
      <ImportBookmark onUse={(value) => void submit(value)} />
      {isDemoAudio(lesson) && (
        <Btn className="ls-full" tone="soft" icon={AudioLines} onClick={() => void submit()}>
          试找 6.4 秒示例
        </Btn>
      )}
      <div className="ls-privacy">
        <ShieldCheck size={16} />
        <p>
          {warm ? '可复用这节课的声音索引。' : '本机比对频谱变化，片段不上传。'}
          关闭精听时清除临时索引。只查同一来源的录音，不能靠复述搜索。
        </p>
      </div>
    </div>
  );
}
