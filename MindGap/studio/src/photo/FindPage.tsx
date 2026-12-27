import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, Check, Crop, Images, ScanSearch, SearchX, Undo2 } from 'lucide-react';
import type { Lesson } from '../core/model.ts';
import { isBusy } from '../core/media.ts';
import { close, sheet } from '../core/navigation.ts';
import { excerpt } from '../core/time.ts';
import { data, originalFile } from '../core/vault.ts';
import { termAt } from '../grounding/definitions.ts';
import { PageView } from '../reader/index.ts';
import { format } from '../reader/common.ts';
import { Btn, useLayer } from '../ui/common.tsx';
import { PhotoPreview } from './Preview.tsx';
import { explore } from '../ui/Rich.tsx';
import { PhotoCrop } from './PhotoCrop.tsx';
import type { PageResult, Review } from './pageMatch.ts';
import './find.css';

type Input = { l: Lesson; image: Blob; page: number; choose: (index: number) => void; cached?: Picked };
type Options = Input & { disabled: boolean; onInspect: () => void; checking: boolean };

function visualDeck(l: Lesson) {
  const deck = l.files.find((f) => f.id === l.deck);
  if (!deck || l.slides.length < 2 || !/\.(pdf|pptx|lens)$/i.test(deck.name) || isBusy()) return;
  return deck;
}

// Budget the background job separately from an explicit full search. No
// page is preselected unless the entire deck was compared, without skips.
export function canVerifyFrame(l: Lesson) {
  const deck = visualDeck(l);
  return !!deck && deck.size <= 40 * 1024 * 1024 && l.slides.length <= 80;
}

export function usePageCheck(l: Lesson, image: Blob | undefined, page: number, candidate?: Blob) {
  const [finished, set] = useState<{
    image: Blob;
    candidate?: Blob;
    deck: string;
    slides: Lesson['slides'];
    cached?: Picked;
  }>();
  const active = useRef<AbortController | null>(null);
  const deck = visualDeck(l);
  const eligible = deck && deck.size <= 40 * 1024 * 1024 && image;
  const current =
    finished &&
    finished.image === eligible &&
    finished.candidate === candidate &&
    finished.deck === deck?.id &&
    finished.slides === l.slides
      ? finished
      : undefined;
  useEffect(() => {
    if (!eligible || !deck) return;
    const ctrl = new AbortController();
    active.current = ctrl;
    const key = { image: eligible, candidate, deck: deck.id, slides: l.slides };
    const timer = setTimeout(async () => {
      try {
        ctrl.signal.throwIfAborted();
        const [file, lib] = await Promise.all([originalFile(l, deck.id), import('./pageMatch.ts')]);
        ctrl.signal.throwIfAborted();
        const count = l.slides.length;
        const first = count <= lib.reviewSize ? 0 : Math.max(0, Math.min(count - 18, page - 8));
        const range = { first, end: count <= lib.reviewSize ? count : first + 18 };
        const found = await lib.compareViews(
          eligible,
          file,
          range,
          ctrl.signal,
          () => {},
          range.end - range.first === count ? candidate : undefined,
        );
        if (!ctrl.signal.aborted) set({ ...key, cached: { range, ...found } });
      } catch {
        // Opening the full finder is still possible, including an explicit
        // retry and a useful error when a source file is unavailable.
        if (!ctrl.signal.aborted) set(key);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [eligible, candidate, deck?.id, l.slides, page]);
  function stop() {
    active.current?.abort();
    if (eligible && deck && !current) set({ image: eligible, candidate, deck: deck.id, slides: l.slides });
  }
  const cached = current?.cached;
  const pageHint =
    cached && cached.range.first === 0 && cached.range.end === l.slides.length
      ? cached.value.distinct
      : undefined;
  return { cached, pageHint, stop, checking: !!eligible && !current };
}

export function FindPage({ disabled, onInspect, checking, ...input }: Options) {
  const { l } = input;
  if (!visualDeck(l)) return null;
  const matches = input.cached?.source === input.image ? input.cached.value.pages : undefined;
  return (
    <Btn
      icon={ScanSearch}
      small
      aria-label="按画面找页"
      tone={matches?.length ? 'soft' : 'outline'}
      disabled={disabled}
      onClick={() => {
        onInspect();
        sheet('按画面找页', <Finder {...input} />, 'xl');
      }}
    >
      {checking
        ? '正在找页…'
        : matches?.length === 1
          ? '核对 P' + (matches[0] + 1)
          : matches?.length
            ? matches.length + ' 页相似'
            : '按画面找页'}
    </Btn>
  );
}

type Ready = { file: File; ranges: Review[] };
type Picked = { source: Blob; range: Review; value: PageResult };
function Finder({ l, image, page, choose, cached }: Input) {
  const layer = useLayer();
  const [book, open] = useState<Ready>();
  const [block, change] = useState(0);
  const [cropped, setCrop] = useState<Blob>();
  const [match, show] = useState<Picked>();
  const [done, report] = useState(0);
  const [error, warn] = useState('');
  const [attempt, retry] = useState(0);
  const [focus, select] = useState(0);
  const [preview, setPreview] = useState<'ready' | 'error'>();
  const pending = useRef<AbortController | null>(null);
  const query = cropped ?? image;
  const group = book?.ranges[block];
  const result = match && match.source === query && match.range === group ? match.value : undefined;
  const target = result?.pages[focus];
  const region = target != null && !error ? result?.regions?.[target] : undefined;
  const frameStyle = region
    ? ({
        '--outline': [region.top, 1 - region.right, 1 - region.bottom, region.left]
          .map((value) => value * 100 + '%')
          .join(' '),
      } as CSSProperties)
    : undefined;
  const total = group ? group.end - group.first : 0;

  useEffect(() => {
    let live = true;
    Promise.all([originalFile(l, l.deck!), import('./pageMatch.ts')])
      .then(([file, lib]) => {
        if (!live) return;
        const ranges = lib.sections(l.slides.length);
        change(
          Math.max(
            0,
            ranges.findIndex((r) => page >= r.first && page < r.end),
          ),
        );
        open({ file, ranges });
      })
      .catch(() => {
        if (live) warn('课件原件暂时无法打开，请在课堂文件中检查原稿。');
      });
    return () => {
      live = false;
    };
  }, [l, page]);

  useEffect(() => {
    if (!book || !group) return;
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    pending.current = ctrl;
    report(0);
    warn('');
    show(undefined);
    select(0);
    setPreview(undefined);
    if (
      !attempt &&
      cached?.source === query &&
      cached.range.first === group.first &&
      cached.range.end === group.end
    ) {
      show({ source: query, range: group, value: cached.value });
      return () => ctrl.abort();
    }
    import('./pageMatch.ts')
      .then(({ comparePhoto }) =>
        comparePhoto(query, book.file, group, signal, (n) => {
          if (!signal.aborted) report(n);
        }),
      )
      .then((value) => {
        if (!signal.aborted) show({ source: query, range: group, value });
      })
      .catch((e) => {
        if (!signal.aborted) warn(e instanceof Error ? e.message : '这次比对没有完成，请重试。');
      });
    return () => ctrl.abort();
  }, [book, group, query, attempt, cached]);

  function stop() {
    pending.current?.abort();
    warn('已停止比对。可以重新框选，或直接返回编辑。');
  }

  function accept() {
    if (target == null || preview !== 'ready') return;
    const current = data().lessons.find((x) => x.id === l.id);
    if (isBusy() || !current || current.deck !== l.deck || current.slides !== l.slides) {
      warn('课堂已变动，请返回重新打开照片。');
      return;
    }
    choose(target);
    close(layer);
  }
  const missing = result?.skipped.length ?? 0;
  function switchPage(index: number) {
    if (index === focus) return;
    setPreview(undefined);
    select(index);
  }
  const pptx = book && format(book.file) === 'pptx';
  const scanning = !result && !error;
  const empty = total > 0 && missing === total;
  const crop = () => {
    if (scanning) stop();
    sheet('框出投影 · 仅用于找页', <PhotoCrop file={image} onUse={setCrop} />, 'l');
  };
  return (
    <div className="find-page">
      <div className="find-intro">
        <span>在本机比对画面，不需要识别文字。有黑边或桌面？框住投影的四角再试。</span>
        {book && book.ranges.length > 1 && (
          <label>
            范围
            <select aria-label="比对范围" value={block} onChange={(e) => change(+e.currentTarget.value)}>
              {book.ranges.map((r, i) => (
                <option key={i} value={i}>
                  P{r.first + 1} – P{r.end}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="find-pair">
        <div className="find-item">
          <div className="find-head">
            <b>{cropped ? '选区' : '照片'}</b>
            <div className="row">
              {cropped && (
                <Btn small icon={Undo2} tone="quiet" onClick={() => setCrop(undefined)}>
                  用整张
                </Btn>
              )}
              <Btn small icon={Crop} tone="soft" onClick={crop}>
                {cropped ? '重新框选' : '框出投影'}
              </Btn>
            </div>
          </div>
          <div className="find-picture">
            <PhotoPreview file={query} alt={cropped ? '用于找页的投影选区' : '用于比对的照片'} />
          </div>
        </div>
        <div className="find-item">
          <div className="find-head">
            <b>
              {region
                ? '局部相似'
                : result?.status === 'several'
                  ? '相似页'
                  : target != null
                    ? '候选页'
                    : '课件'}
            </b>
            {result && result.pages.length > 1 ? (
              <div className="find-tabs" role="group" aria-label="相似的课件页">
                {result.pages.map((id, i) => (
                  <button type="button" key={id} aria-pressed={focus === i} onClick={() => switchPage(i)}>
                    P{id + 1}
                  </button>
                ))}
              </div>
            ) : target != null ? (
              <strong>P{target + 1}</strong>
            ) : null}
          </div>
          <div className={'find-picture' + (region ? ' find-region' : '')} style={frameStyle}>
            {error ? (
              <div className="find-status" role="alert">
                <SearchX size={23} />
                <b>{error}</b>
                {book && (
                  <Btn small onClick={() => retry(attempt + 1)}>
                    重新比对
                  </Btn>
                )}
              </div>
            ) : scanning ? (
              <div className="find-status" role="status">
                <Images size={22} />
                <b>{total ? '逐页比对 · ' + done + ' / ' + total : '正在打开课件'}</b>
                <progress aria-label="逐页比对" max={total || 1} value={total ? done : undefined} />
                {book && (
                  <Btn small tone="quiet" onClick={stop}>
                    停止比对
                  </Btn>
                )}
              </div>
            ) : target != null && book ? (
              <PageView
                key={target}
                file={book.file}
                page={target}
                lookupTerm={(text, offset) => termAt(l, text, offset)}
                onText={(text) => explore(l, target, text)}
                onReady={(kind) => setPreview(kind === 'paper' ? 'ready' : 'error')}
                onError={() => setPreview('error')}
              />
            ) : (
              <div className="find-status" role="status">
                <SearchX size={23} />
                <b>{empty ? '没有可比对的原页' : '没找到足够相似的页面'}</b>
                <span>
                  {empty
                    ? pptx
                      ? '无法确认幻灯片的可见画面，请从原稿导出 PDF。'
                      : '请检查课件是否包含原始 PDF 页面。'
                    : '让投影铺满选框再试。拍的是手写板书？可以回去识别文字。'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
      {target != null && !error && (
        <b className="find-title">
          P{target + 1} · {excerpt(l.slides[target].title, 74)}
        </b>
      )}
      {result && !empty && missing > 0 && (
        <details className="find-missed">
          <summary>
            本次比对了 {total - missing} / {total} 页 · 查看跳过的页码
          </summary>
          <p>
            {result.skipped.map((i) => 'P' + (i + 1)).join('、')}。
            {pptx ? '隐藏、动画或排版复杂的页可能无法比对，可从原稿导出 PDF。' : '这些页没有可供比对的原图。'}
          </p>
        </details>
      )}
      <div className="find-end">
        <small className="sub" aria-live="polite">
          {target != null && !error
            ? preview === 'error'
              ? '无法打开原页，请返回检查课件。'
              : preview !== 'ready'
                ? '正在打开原页…'
                : result?.status === 'several'
                  ? '有多页相似，点页码切换核对。'
                  : region
                    ? '框内与照片相似，放大可隐藏标框。'
                    : '选页不会更改照片和时间。'
            : cropped
              ? '选区只用于比对，不替换照片。'
              : '只在本机比对，不改变照片。'}
        </small>
        <div className="actions">
          <Btn icon={ArrowLeft} onClick={() => close(layer)}>
            返回编辑
          </Btn>
          {target != null && !error && (
            <Btn tone="accent" icon={Check} disabled={preview !== 'ready'} onClick={accept}>
              固定到 P{target + 1}
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
}
