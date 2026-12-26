import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Edit3,
  LoaderCircle,
  NotebookPen,
  Presentation,
  RotateCcw,
  ScanText,
  Search,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { type Lesson } from '../core/model.ts';
import { getLesson, change, originalFile } from '../core/vault.ts';
import { toast, sheet, close } from '../core/navigation.ts';
import { timeline } from '../core/timeline.ts';
import { clock } from '../core/time.ts';
import { isBusy, pause, goPage } from '../core/media.ts';
import { PageView } from '../reader/index.ts';
import {
  type ScanResult,
  mergeScans,
  needsScan,
  SCAN_BATCH_SIZE,
  scanPdf,
  scanPptx,
} from '../scans/index.ts';
import { stopIndex } from '../intelligence/retrieval.ts';
import { Btn, Badge, IconBtn, Callout, Empty, Row, Field, Form, task } from './common.tsx';
import { Rich, explore, wordAt } from './Rich.tsx';
import { displayText } from './slideText.ts';
import { clearCitation } from './citationFocus.ts';
import { termAt } from '../grounding/definitions.ts';
import { offerDeck } from './Resources.tsx';
import { canAddDeck } from '../core/late-deck.ts';
import '../styles/slides.css';
import '../scans/review.css';

type Display = { l: Lesson; i: number };
function SqlExercise({ l, i }: Display) {
  const [second, change] = useState(i === 1 ? 'NULL' : 'DB01');
  const count = second === 'OS02' ? 2 : 1;
  const library = i === 4;
  if (i === 3)
    return (
      <div className="sql-join">
        <div className="join-table">
          <span>姓名</span>
          <span>课程号</span>
          <b>小夏</b>
          <button type="button" onClick={() => explore(l, i, 'NULL')}>
            NULL
          </button>
        </div>
        <div className="join-values">
          {['COUNT(*)', 'COUNT(course_id)'].map((q, k) => (
            <button type="button" key={q} onClick={() => explore(l, i, q)}>
              <code>{q}</code>
              <b>{1 - k}</b>
            </button>
          ))}
        </div>
      </div>
    );
  const q = library ? 'book_id' : 'course_id';
  const first = library ? 'B101' : 'DB01';
  const other = library ? 'B202' : 'OS02';
  const actual = second === 'NULL' ? second : second === 'DB01' ? first : other;
  const queries = ['COUNT(*)', 'COUNT(' + q + ')', 'COUNT(DISTINCT ' + q + ')'];
  return (
    <div className="sql-demo">
      <div className="sql-dataset">
        <div className="dataset-top">
          <span>{library ? '借阅记录' : '选课记录'}</span>
          <span>小林</span>
        </div>
        <div className="dataset-rows">
          <span>{library ? '首次' : '秋学期'}</span>
          <b>{first}</b>
          <span>{library ? '再次' : '春学期'}</span>
          <label>
            <select
              aria-label={library ? '第二次借阅的书号' : '第二条记录的课程号'}
              value={second}
              onChange={(e) => change(e.currentTarget.value)}
            >
              <option value="DB01">{first}</option>
              <option value="OS02">{other}</option>
              <option value="NULL">NULL</option>
            </select>
            <ChevronDown size={13} />
          </label>
        </div>
      </div>
      <ArrowRight className="sql-arrow" size={22} />
      <div className="sql-metrics" aria-live="polite">
        {queries.map((v, j) => (
          <button
            key={v}
            type="button"
            className={j === (i === 1 ? 1 : 2) ? 'important' : ''}
            onClick={() => explore(l, i, v)}
          >
            <code>{v}</code>
            <b>{j === 0 ? 2 : j === 1 ? (second === 'NULL' ? 1 : 2) : count}</b>
          </button>
        ))}
      </div>
      <div className="example-feedback">
        <SlidersHorizontal size={15} />
        {second === 'NULL'
          ? '第二行为空，但这条记录还在。'
          : actual === first
            ? library
              ? '两次借阅，同一本书。'
              : '两次选课，同一门课。'
            : library
              ? '换成另一本书，书目数变成 2。'
              : '换一门课程，课程数变成 2。'}
        <button
          type="button"
          onClick={() => change(second === 'DB01' ? 'OS02' : second === 'OS02' ? 'NULL' : 'DB01')}
        >
          换个条件
        </button>
      </div>
    </div>
  );
}
function Slope({ l, i }: Display) {
  const [value, move] = useState(0.85);
  const x = (v: number) => 35 + v * 129,
    y = (v: number) => 202 - v * 43;
  const slope = 2 + value;
  const f = (v: number) => 1 + slope * (v - 1);
  const pts = Array.from({ length: 101 }, (_, i) => i * 0.021)
    .map((t) => x(t) + ',' + y(t * t))
    .join(' ');
  return (
    <div className="slope-demo">
      <svg viewBox="0 0 328 224" fill="none" role="img" aria-label="函数 x 平方的割线随 h 变化">
        <defs>
          <pattern id="slope-grid" width="32.25" height="21.5" patternUnits="userSpaceOnUse">
            <path d="M32 0H0V22" stroke="currentColor" opacity=".12" />
          </pattern>
        </defs>
        <rect width="328" height="224" fill="url(#slope-grid)" rx="12" />
        <path
          d="M35 9V202H322M31 13l4-5 4 5m278 185 6 4-6 4"
          stroke="currentColor"
          opacity=".52"
          strokeWidth="1.4"
        />
        <polyline points={pts} stroke="var(--brand)" strokeWidth="3.5" strokeLinecap="round" />
        <line
          x1={x(0.55)}
          y1={y(0.1)}
          x2={x(2.1)}
          y2={y(3.2)}
          stroke="var(--success)"
          strokeDasharray="6 3"
          strokeWidth="2"
        />
        <line x1={x(0.75)} y1={y(f(0.75))} x2={x(2.08)} y2={y(f(2.08))} stroke="#f29b53" strokeWidth="2.8" />
        <circle cx={x(1)} cy={y(1)} r="5.5" fill="var(--success)" />
        <circle cx={x(1 + value)} cy={y((1 + value) ** 2)} r="5.5" fill="#f29b53" />
        <g fill="currentColor" fontSize="13">
          <text x={x(1) - 62} y={y(1) - 12}>
            A (1, 1)
          </text>
          <text x={x(1 + value) + 3} y={y((1 + value) ** 2) - 12}>
            B
          </text>
          <text x="48" y="30" fill="var(--brand-text)">
            y = x²
          </text>
        </g>
      </svg>
      <div className="slope-controls">
        <button type="button" onClick={() => explore(l, i, '割线')}>
          割线斜率 <b>{slope.toFixed(2)}</b>
        </button>
        <button type="button" onClick={() => explore(l, i, '切线斜率')}>
          切线斜率 <b>2.00</b>
        </button>
        <label>
          h = {value.toFixed(2)}
          <input
            type="range"
            aria-label="横坐标增量"
            min=".01"
            max="1"
            step=".01"
            value={value}
            onChange={(e) => move(+e.target.value)}
          />
        </label>
        <small>向左拖动，让 B 靠近 A</small>
      </div>
    </div>
  );
}
function Binary({ l, i }: Display) {
  const arr = [1, 3, 5, 7, 11, 13, 18, 22];
  const [target, set] = useState(i === 2 ? 12 : 13);
  const [a, left] = useState(0),
    [b, right] = useState(arr.length - 1);
  const [history, add] = useState<string[]>([]);
  const mid = Math.floor((a + b) / 2),
    hit = a <= b && arr[mid] === target;
  const advance = () => {
    if (a > b || hit) return;
    add([...history, arr[mid] + (arr[mid] < target ? ' < ' : ' > ') + target]);
    if (arr[mid] < target) left(mid + 1);
    else right(mid - 1);
  };
  function again() {
    left(0);
    right(arr.length - 1);
    add([]);
  }
  return (
    <div className="binary-demo">
      <div className="between">
        <b>目标值：{target}</b>
        <button
          className="link"
          onClick={() => {
            again();
            set(target === 13 ? 12 : 13);
          }}
        >
          换个目标
        </button>
      </div>
      <div className="cells">
        {arr.map((n, j) => (
          <button
            key={j}
            className={j < a || j > b ? 'out' : j === mid ? (hit ? 'hit' : 'mid') : ''}
            type="button"
            onClick={() => {
              set(n);
              again();
            }}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="binary-result" aria-live="polite">
        <span>
          {a > b
            ? '区间为空，未找到 ' + target
            : hit
              ? '命中下标 ' + mid + '，找到了 ' + target
              : '中点值 ' + arr[mid] + (arr[mid] < target ? ' 太小，排除左半边' : ' 太大，排除右半边')}
        </span>
        {a > b || hit ? (
          <Btn small icon={RotateCcw} onClick={again}>
            重来
          </Btn>
        ) : (
          <Btn small tone="soft" onClick={advance}>
            下一步
            <ChevronRight size={15} />
          </Btn>
        )}
      </div>
      <button className="link" onClick={() => explore(l, i, '闭区间')}>
        闭区间 [{a}, {b}] · 第 {history.length + 1} 步
      </button>
    </div>
  );
}
function ExampleSlide({ l, i }: Display) {
  const s = l.slides[i];
  return (
    <div className={'example-slide tone-' + l.tone} data-slide={i} data-lesson={l.id}>
      <div className="example-by">
        <span className="sample-index">{String(i + 1).padStart(2, '0')}</span>
        <span>{l.course}</span>
        <i />
        <span>交互示例</span>
      </div>
      <button className="slide-h" onClick={() => explore(l, i, s.title)}>
        <h2>{s.title}</h2>
      </button>
      <Rich lesson={l} page={i} text={s.text} />
      {l.sample === 'sql' ? (
        <SqlExercise key={i} l={l} i={i} />
      ) : l.sample === 'calc' ? (
        <Slope l={l} i={i} />
      ) : (
        <Binary key={i} l={l} i={i} />
      )}
    </div>
  );
}
export function editSlide(l: Lesson, page: number) {
  pause();
  const slide = l.slides[page];
  sheet(
    '校订本页文字',
    <Form
      protect
      label="保存校订"
      onSubmit={(fd) => {
        const title = String(fd.get('title')).trim(),
          text = String(fd.get('body')).trim();
        if (!title) throw Error('请填写本页标题。');
        change(l.id, (x) => {
          Object.assign(x.slides[page], { title, text });
        });
        toast('已更新本页文字，原件保留。');
      }}
    >
      <Field label="页标题">
        <input required name="title" maxLength={2000} defaultValue={slide.title} />
      </Field>
      <Field label="本页内容" hint="用于讲解、页码匹配和检索。校订不会改写原文件。">
        <textarea data-focus name="body" maxLength={500000} rows={9} defaultValue={slide.text} />
      </Field>
    </Form>,
    'l',
  );
}
export function scanPages(l: Lesson, file: File, pages: number[], after: (pages: number[]) => void) {
  pause();
  stopIndex();
  const batch = pages.slice(0, SCAN_BATCH_SIZE);
  const pptx = /\.pptx$/i.test(file.name);
  const scan = pptx ? scanPptx : scanPdf;
  task(
    pptx ? '本机识别幻灯片' : '识别扫描件',
    (onProgress, signal) => scan(file, batch, { signal, onProgress, slides: l.slides }),
    (rows) => {
      sheet(
        '校对扫描文字',
        <AcceptScan l={l} file={file} rows={rows} remaining={pages.slice(batch.length)} after={after} />,
        'l',
      );
    },
  );
}

type Draft = ScanResult & { skip: boolean };
function ReviewPage({
  row,
  update,
}: {
  row: Draft;
  update: (page: number, fields: Partial<Pick<Draft, 'text' | 'skip'>>) => void;
}) {
  const { page, preview, skip } = row;
  const [src, setSrc] = useState('');
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    if (!preview) return;
    const url = URL.createObjectURL(preview);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [preview]);
  return (
    <section className="scan-review">
      <div className="between">
        <strong>
          P{page + 1}
          {row.hasNotes ? ' · 保留演讲者备注' : ''}
        </strong>
        <div className="end">
          {!skip && src && (
            <IconBtn
              icon={zoom ? ZoomOut : ZoomIn}
              label={zoom ? '还原图片' : '放大图片'}
              onClick={() => setZoom(!zoom)}
            />
          )}
          <Btn small tone="quiet" onClick={() => update(page, { skip: !skip })}>
            {skip ? '撤销跳过' : '跳过本页'}
          </Btn>
        </div>
      </div>
      {!skip && (
        <>
          {src && (
            <div className={'scan-preview' + (zoom ? ' enlarged' : '')}>
              <img src={src} alt={'第 ' + (page + 1) + ' 页识别范围'} loading="lazy" />
            </div>
          )}
          <textarea
            aria-label={'P' + (page + 1) + ' 识别文字'}
            name={'page' + page}
            rows={5}
            maxLength={500000}
            value={row.text}
            onChange={(e) => update(page, { text: e.target.value })}
          />
        </>
      )}
    </section>
  );
}

function AcceptScan({
  l,
  file,
  rows,
  remaining,
  after,
}: {
  l: Lesson;
  file: File;
  rows: ScanResult[];
  remaining: number[];
  after: (pages: number[]) => void;
}) {
  const warnings = rows.filter((r) => r.warning);
  const [drafts, edit] = useState(() =>
    rows.filter((r) => !r.warning).map((row) => ({ ...row, skip: false })),
  );
  const good = drafts.filter((r) => !r.skip && r.text.trim());
  const [next, toggle] = useState(false);
  const pptx = /\.pptx$/i.test(file.name);
  const label = good.length ? '采纳 ' + good.length + ' 页' : remaining.length ? '继续下一批' : '返回课堂';
  function update(page: number, fields: Partial<Pick<Draft, 'text' | 'skip'>>) {
    edit((rows) => rows.map((row) => (row.page === page ? { ...row, ...fields } : row)));
  }
  return (
    <Form
      protect
      label={label}
      onSubmit={() => {
        const latest = getLesson(l.id);
        if (
          !l.deck ||
          latest.deck !== l.deck ||
          latest.slides.length !== l.slides.length ||
          latest.slides.some((s, i) => s.source !== l.slides[i].source)
        ) {
          throw Error('原课件或页序已改变，请重新识别。');
        }
        if (good.length) {
          const slides = mergeScans(latest.slides, good);
          const saved = good.filter((r) => slides[r.page] !== latest.slides[r.page]);
          if (saved.length) {
            change(l.id, (x) => {
              x.slides = slides;
            });
            after(saved.map((r) => r.page));
            toast('已补入 ' + saved.length + ' 页文字，原件保留。');
          } else toast('这些页面已有正文，未覆盖。', 'info');
        }
        if (remaining.length && (next || !good.length)) scanPages(getLesson(l.id), file, remaining, after);
      }}
    >
      {drafts.length > 0 && (
        <Callout icon={ScanText}>
          {pptx ? '对照图片核对文字、数字和公式。' : '请核对公式和专有名词。'}
          留空或跳过的页面不会写入。
        </Callout>
      )}
      {warnings.length > 0 && (
        <details className="scan-skipped" open={!drafts.length}>
          <summary>已跳过 {warnings.length} 页 · 查看原因</summary>
          {warnings.map((r) => (
            <p key={r.page} className="sub">
              P{r.page + 1} · {r.warning}
            </p>
          ))}
        </details>
      )}
      {drafts.map((r) => (
        <ReviewPage key={r.page} row={r} update={update} />
      ))}
      {remaining.length > 0 && good.length > 0 && (
        <label className="choice-row">
          <input type="checkbox" checked={next} onChange={(e) => toggle(e.target.checked)} />
          继续识别下一批（剩余 {remaining.length} 页）
        </label>
      )}
    </Form>
  );
}
export function Slide({
  l,
  i,
  plain,
  onPlain,
}: {
  l: Lesson;
  i: number;
  plain: boolean;
  onPlain: () => void;
}) {
  const [original, file] = useState<{ id: string; raw: File }>();
  const [error, setError] = useState('');
  const source = l.deck && l.files.find((f) => f.id === l.deck);
  const raw = original && original.id === l.deck ? original.raw : undefined;
  const s = l.slides[i];
  const { body } = displayText(s);
  useLayoutEffect(() => clearCitation, [l.id, i, s, plain, l.terms]);
  useEffect(() => {
    setError('');
    if (!l.deck) return;
    let valid = true;
    const id = l.deck;
    originalFile(l, id)
      .then((raw) => {
        if (valid) file({ id, raw });
      })
      .catch((e) => {
        if (valid) setError(e.message);
      });
    return () => {
      valid = false;
    };
  }, [l.id, l.deck]);
  const useVisual = source && /\.(pdf|pptx|lens)$/i.test(source.name);
  const scannable = !!source && /\.(pdf|pptx)$/i.test(source.name);
  const pptx = !!source && /\.pptx$/i.test(source.name);
  const noText = useMemo(
    () => (scannable ? l.slides.flatMap((s, k) => (needsScan(s.text, pptx) ? [k] : [])) : []),
    [l.slides, scannable, pptx],
  );
  function showScanned(pages: number[]) {
    if (pages.includes(i)) onPlain();
  }
  if (l.sample && !plain) return <ExampleSlide l={l} i={i} />;
  return (
    <div className="slide-document" data-lesson={l.id} data-slide={i}>
      {useVisual && !plain ? (
        raw ? (
          <PageView
            file={raw}
            page={i}
            lookupTerm={(text, offset) => termAt(l, text, offset)}
            onText={(v) => explore(l, i, v)}
            onError={(e) => setError(e.message)}
          />
        ) : error ? (
          <Callout tone="peach">{error}</Callout>
        ) : (
          <div className="empty">
            <LoaderCircle className="spin" />
            打开课件…
          </div>
        )
      ) : (
        <div className="paper-slide" data-slide={i} data-lesson={l.id}>
          <div className="between">
            <span className="sub small-text">
              {l.course} · P{i + 1}
            </span>
            <IconBtn label="校订本页文字" icon={Edit3} onClick={() => editSlide(l, i)} />
          </div>
          <button className="slide-h" onClick={(e) => explore(l, i, wordAt(e, l, s.title))}>
            <h2>{s.title}</h2>
          </button>
          {s.text ? (
            <Rich lesson={l} page={i} text={body} slideText />
          ) : isBusy() ? (
            <div className="record-placeholder">
              <MicDot />
              <h3>听到关键处，记下一笔</h3>
              <p>照片、手写和疑问都会留下时间。</p>
            </div>
          ) : (
            <Empty
              title={scannable ? '这一页还没有文字层' : '先记下这节课的要点'}
              icon={NotebookPen}
              detail={
                scannable
                  ? '也可以直接查看原页，或识别这页的印刷文字。'
                  : '可以在此补入课件内容，或使用下方工具添加笔记。'
              }
            >
              <div className="actions">
                {canAddDeck(l) && (
                  <Btn tone="soft" icon={Presentation} onClick={() => offerDeck(l)}>
                    补上课堂课件
                  </Btn>
                )}
                <Btn icon={Edit3} onClick={() => editSlide(l, i)}>
                  补充本页文字
                </Btn>
              </div>
            </Empty>
          )}
        </div>
      )}
      {raw && scannable && needsScan(s.text, pptx) && (
        <div className="scan-foot">
          <Btn icon={ScanText} tone="soft" small onClick={() => scanPages(l, raw, [i], showScanned)}>
            识别本页文字
          </Btn>
          {noText.length > 1 && (
            <Btn small tone="quiet" onClick={() => scanPages(l, raw, noText, showScanned)}>
              批量识别 · {noText.length} 页
            </Btn>
          )}
          {pptx && <small className="scan-scope">本机识别单张图片页，跳过复杂版式</small>}
        </div>
      )}
    </div>
  );
}
function MicDot() {
  return (
    <div className="sound-mark" aria-hidden>
      {[9, 19, 35, 21, 28, 45, 24, 32, 18, 9, 22, 15].map((h, i) => (
        <i style={{ height: h }} key={i} />
      ))}
    </div>
  );
}
export function pagePicker(l: Lesson, current: number) {
  sheet('课件目录', <Directory l={l} current={current} />);
}
function Directory({ l, current }: { l: Lesson; current: number }) {
  const [q, search] = useState(''),
    [limit, extend] = useState(80);
  const match = l.slides.flatMap((s, i) =>
    (s.title + ' ' + s.text + ' ' + (i + 1)).toLowerCase().includes(q.trim().toLowerCase()) ? [i] : [],
  );
  const times = timeline(l);
  return (
    <div className="stack">
      <div className="input-search">
        <Search size={17} />
        <input
          type="search"
          placeholder="查找页码、标题或内容"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div>
        {match.slice(0, limit).map((i) => (
          <Row
            key={i}
            active={i === current}
            lead={<Badge tone={i === current ? l.tone : 'gray'}>P{i + 1}</Badge>}
            title={<span className="clamp">{l.slides[i].title}</span>}
            sub={
              l.audio
                ? times[i].unseen
                  ? '未翻到'
                  : clock(times[i].start) +
                    ((times[i].count ?? 0) > 1 ? ' · ' + times[i].count + ' 段录音' : '')
                : undefined
            }
            onClick={() => {
              close();
              if (i !== current) goPage(i);
            }}
          />
        ))}
        {match.length > limit && <Btn onClick={() => extend(limit + 80)}>更多页面</Btn>}
        {!match.length && <Empty title="没有匹配的页面" />}
      </div>
    </div>
  );
}
