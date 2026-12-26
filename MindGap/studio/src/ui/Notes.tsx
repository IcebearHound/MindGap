import { useEffect, useRef, useState, useMemo } from 'react';
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  CheckCircle2,
  CircleHelp,
  Download,
  Expand,
  Image as ImageIcon,
  Link,
  MoreHorizontal,
  NotebookPen,
  PenLine,
  Pencil,
  Play,
  Plus,
  Quote,
  ScanText,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { uid, noteLabels, newAttachment, type Lesson, type Note, type Source } from '../core/model.ts';
import { clock, today, excerpt, parseTime } from '../core/time.ts';
import { useData, getLesson, change, flush, readFile } from '../core/vault.ts';
import { pageAt, pageOf, cuesAt } from '../core/timeline.ts';
import { currentPlace, player, pause, isBusy, playPause, seek, persistPlayhead } from '../core/media.ts';
import { sheet, toast, work, dismiss, pick } from '../core/navigation.ts';
import { openLesson } from '../core/open.ts';
import { exportText, saveAs } from '../core/native.ts';
import { recognizePhoto } from '../perception/index.ts';
import { PhotoCrop } from '../photo/index.ts';
import { openHandout } from '../handout/index.ts';
import { Crop } from 'lucide-react';
import { intervalFor } from '../core/timeline.ts';
import { suggestPhoto } from '../alignment/index.ts';
import { stopIndex } from '../intelligence/retrieval.ts';
import {
  Badge,
  Btn,
  IconBtn,
  Callout,
  Row,
  Empty,
  Field,
  Form,
  Segments,
  Section,
  confirmAction,
  ErrorLine,
} from './common.tsx';
import { makeCard } from '../screens/Practice.tsx';
import { ask } from './Chat.tsx';
import { QuestionTrace } from './Questions.tsx';
import { SourceRow, Rich } from './Rich.tsx';
import { Sketch } from '../ink/Sketch.tsx';
import '../styles/notes.css';

type Place = { page: number; time: number };
const noteTypes = {
  note: NotebookPen,
  photo: ImageIcon,
  ink: PenLine,
  question: CircleHelp,
  ai: Sparkles,
  quote: Quote,
  recall: BookOpen,
};
export function stampDoubt(l: Lesson) {
  const p = currentPlace(l);
  const id = uid();
  const here = intervalFor(l, p.page, p.time);
  const pageStart = isBusy()
    ? (l.projection?.at(-1)?.start ?? l.anchors[p.page] ?? 0)
    : (here?.start ?? p.time);
  const time = l.audio || isBusy() ? Math.min(p.time, Math.max(pageStart, p.time - 4)) : p.time;
  change(l.id, (x) => {
    if (!l.audio) x.duration = Math.max(x.duration, p.time + 1);
    x.notes.push({
      id,
      type: 'question',
      text: '没跟上：' + l.slides[p.page].title,
      time,
      star: false,
      created: today(),
      updated: Date.now(),
      pinnedPage: p.page,
    });
  });
  toast('已标记 · P' + (p.page + 1) + '，留到课后回看', 'ok', {
    label: '补充问题',
    fn: () => noteEditor(getLesson(l.id), { id }),
  });
}
export function jumpTime(l: Lesson, time: number, page?: number) {
  if (isBusy()) return toast('请先保存录音，再回听标记。', 'info');
  if (player().id !== l.id) {
    openLesson(l, { page, time, node: l.audio ? 'autoplay' : undefined });
    return;
  }
  dismiss();
  seek(time, page);
  persistPlayhead();
  if (l.audio && !player().playing) work(playPause);
}
export function photoNote(l: Lesson, file?: File, camera = false, place = currentPlace(l)) {
  if (!isBusy()) pause();
  const read = (img: File) => {
    if (
      !/^image\/(jpeg|png|webp|gif|avif|bmp|heic|heif)$/i.test(img.type) &&
      !/\.(png|jpg|jpeg|webp|avif|bmp|heic|heif)$/i.test(img.name)
    )
      throw Error('请选择一张常用格式的照片。');
    if (img.size > 50 * 1024 * 1024) throw Error('照片超过 50 MB，请另选图片。');
    noteEditor(l, { image: img, type: 'photo', text: '课堂照片', place });
  };
  if (file) read(file);
  else pick('image/*', read, camera);
}
type NoteInit = {
  id?: string;
  type?: Note['type'];
  image?: File;
  place?: Place;
  text?: string;
  refs?: Source[];
};
export function noteEditor(l: Lesson, init: NoteInit = {}) {
  const n = l.notes.find((n) => n.id === init.id);
  if (!isBusy()) pause();
  const place = n ? { time: n.time, page: pageOf(l, n) } : init.place || currentPlace(l);
  const kind = n?.type || init.type || 'note';
  sheet(
    n
      ? '编辑课堂记录'
      : kind === 'photo'
        ? '照片与课堂对齐'
        : kind === 'ink'
          ? '保存手写笔记'
          : kind === 'question'
            ? '记下疑问'
            : '记一笔',
    <NoteForm id={l.id} init={init} old={n} kind={kind} place={place} />,
  );
}
function BoardDemo() {
  return (
    <div className="board-demo">
      <div>
        <b>DB01</b>
        <b>DB01</b>
      </div>
      <svg width="155" height="31" viewBox="0 0 155 31" fill="none">
        <path
          d="M10 2 Q25 21 64 27L55 19M64 27L53 29M145 2Q130 21 90 27L99 18M90 27L103 29"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <strong>1 门课</strong>
      <small>板书示例</small>
    </div>
  );
}
export function Photo({ id, file, alt }: { id?: string; file?: Blob; alt: string }) {
  const [url, set] = useState(''),
    [err, setError] = useState(false);
  useEffect(() => {
    let live = true,
      src = '';
    setError(false);
    set('');
    const p = file ? Promise.resolve(file) : id ? readFile(id) : null;
    p?.then((blob) => {
      if (live) {
        src = URL.createObjectURL(blob);
        set(src);
      }
    }).catch(() => {
      if (live) setError(true);
    });
    return () => {
      live = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [id, file]);
  return err ? (
    <Callout tone="peach">无法预览这张图片，可在课堂文件中导出原件。</Callout>
  ) : url ? (
    <img src={url} className="note-image" onError={() => setError(true)} alt={alt} loading="lazy" />
  ) : (
    <div className="image-loading">
      <ImageIcon size={25} />
    </div>
  );
}
function NoteForm({
  id,
  old: n,
  init,
  place,
  kind,
}: {
  id: string;
  old?: Note;
  init: NoteInit;
  place: Place;
  kind: Note['type'];
}) {
  const l = getLesson(id);
  const [type, setType] = useState(kind);
  const [text, setText] = useState(n?.text || init.text || '');
  const defaultTime = Math.round(place.time * 1000) / 1000;
  const [stamp, setStamp] = useState(String(defaultTime));
  const [ocr, setOcr] = useState(n?.ocr || '');
  const auto =
    !!(l.audio || l.cues.length || (isBusy() && l.projection)) &&
    n?.pinnedPage == null &&
    (!!n || isBusy() || pageAt(l, place.time) === place.page);
  const [pin, setPin] = useState(auto ? -1 : place.page);
  const match = useMemo(() => (ocr.trim().length > 1 ? suggestPhoto(l.slides, ocr) : null), [ocr, l.slides]);
  const [progress, setProgress] = useState(''),
    [err, error] = useState('');
  const [favorite, star] = useState(n?.star || false);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const [framed, frame] = useState<File>();
  const [checkText, check] = useState(false);
  const chosen = framed || init.image;
  const picture = chosen || n?.file;
  function useImage(next?: File) {
    frame(next);
    error('');
    check(!!ocr.trim());
  }
  function scanOrConfirm() {
    if (progress || !ocr.trim()) return scan();
    confirmAction(
      '重新提取图中文字？',
      '识别成功后才会替换现有的文字，包括你手动校订过的内容。',
      () => {
        void scan();
      },
      '重新提取',
      false,
    );
  }
  let mapped = place.page;
  try {
    mapped = pageAt(l, parseTime(stamp));
  } catch {}
  async function scan() {
    if (progress) {
      ctl.current?.abort();
      return;
    }
    error('');
    setProgress('准备识别…');
    const next = new AbortController();
    ctl.current = next;
    try {
      stopIndex();
      const image = chosen || (await readFile(n!.file!));
      const text = await recognizePhoto(image, {
        signal: next.signal,
        onProgress: (v, message) => setProgress((message || '识别图片') + ' ' + Math.round(v * 100) + '%'),
      });
      if (!text) error('没有识别到清晰文字。试着换个角度拍摄，或手动填写。');
      else {
        setOcr(text);
        check(false);
      }
    } catch (e) {
      if (!next.signal.aborted) error(e instanceof Error ? e.message : '照片识别失败。');
    } finally {
      setProgress('');
    }
  }
  return (
    <Form
      protect
      dirty={!!init.image || favorite !== !!n?.star || ocr !== (n?.ocr || '')}
      disabled={!!progress}
      label={n ? '保存更改' : '保存笔记'}
      onSubmit={async () => {
        const value = text.trim() || (picture ? noteLabels[kind] : '');
        if (!value) throw Error('写下你的内容再保存。');
        const time = parseTime(stamp);
        const live = player().recording !== 'off';
        const actual = getLesson(id);
        if (!Number.isFinite(time) || time < 0 || time > Math.max(actual.duration, live ? player().time : 0))
          throw Error('时间超出课堂范围，请调整到 ' + clock(actual.duration) + ' 之内。');
        const attachment = chosen
          ? newAttachment(chosen, chosen.name, type === 'ink' ? 'ink' : 'photo')
          : null;
        const entry: Note = {
          ...n,
          id: n?.id || uid(),
          text: value,
          time,
          updated: Date.now(),
          created: n?.created || today(),
          type,
          star: favorite,
          sample: false,
          pinnedPage: pin === -1 ? undefined : pin,
          file: attachment?.id || n?.file,
          ocr: ocr.trim() || undefined,
          refs: init.refs || n?.refs,
        };
        change(
          id,
          (x) => {
            if (attachment) x.files.push(attachment);
            if (live) x.duration = Math.max(time + 1, x.duration);
            if (n) x.notes = x.notes.map((old) => (old.id === n.id ? entry : old));
            else x.notes.push(entry);
          },
          attachment && chosen ? new Map([[attachment.id, chosen]]) : undefined,
        );
        await flush();
        toast('已关联 P' + (pageOf(getLesson(id), entry) + 1) + ' · ' + clock(time), 'ok', {
          label: '查看',
          fn: () => showNote(getLesson(id), entry.id),
        });
      }}
      extra={
        <button
          className={'star-btn ' + (favorite ? 'on' : '')}
          type="button"
          aria-pressed={favorite}
          onClick={() => star(!favorite)}
        >
          <Star size={18} fill={favorite ? 'currentColor' : 'none'} />
          {favorite ? '已收藏' : '收藏'}
        </button>
      }
    >
      {['note', 'question'].includes(kind) && (
        <Segments
          label="记录类型"
          value={type}
          onChange={setType}
          options={[
            { id: 'note', label: '课堂笔记', icon: NotebookPen },
            { id: 'question', label: '我的疑问', icon: CircleHelp },
          ]}
        />
      )}
      {picture && (
        <div className="note-form-img">
          <Photo file={chosen} id={n?.file} alt="预览" />
          <div className="actions">
            {init.image && kind === 'photo' && (
              <Btn
                icon={Crop}
                small
                disabled={!!progress}
                onClick={() => sheet('框选黑板', <PhotoCrop file={init.image!} onUse={useImage} />, 'l')}
              >
                {framed ? '重新框选' : '框选矫正'}
              </Btn>
            )}
            <Btn icon={progress ? X : ScanText} small type="button" onClick={scanOrConfirm} tone="soft">
              {progress ? progress + ' · 取消' : ocr ? '重新提取文字' : '识别图中文字'}
            </Btn>
            {framed && (
              <Btn small icon={Undo2} disabled={!!progress} tone="quiet" onClick={() => useImage()}>
                恢复原图
              </Btn>
            )}
          </div>
          {framed && <small className="sub">这条笔记将只保存矫正后的照片。</small>}
          {checkText && ocr.trim() && (
            <Callout tone="peach">图片已经更换，原先的文字仍保留。请核对或重新提取。</Callout>
          )}
        </div>
      )}
      {err && <ErrorLine message={err} />}
      {match && (
        <Callout icon={Link} tone={match.confidence < 0.55 ? 'peach' : 'jade'}>
          <b>
            照片可能对应 P{match.page + 1} · {match.confidence < 0.55 ? '弱匹配，请核对' : '文字匹配'}
          </b>
          <p>{match.reason}</p>
          <button type="button" className="link" onClick={() => setPin(match.page)}>
            {pin === match.page ? '已选中此页' : '固定到这一页，保留原时间'}
          </button>
        </Callout>
      )}
      {(picture || ocr) && (
        <Field label="图片文字（可校正）">
          <textarea
            rows={ocr ? 4 : 2}
            disabled={!!progress}
            maxLength={15000}
            value={ocr}
            onChange={(e) => {
              setOcr(e.target.value);
              check(false);
            }}
            placeholder="识别后检查术语、数字和公式；也可以手动填写。"
          />
        </Field>
      )}
      <Field label={picture ? '标题或说明' : type === 'question' ? '哪里还不明白？' : '笔记内容'}>
        <textarea
          data-focus
          rows={picture ? 2 : 5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={32000}
          required={!picture}
          placeholder="写下重点，Ctrl + Enter 保存…"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') e.currentTarget.form?.requestSubmit();
          }}
        />
      </Field>
      <div className="split">
        <Field label={'课堂秒数 · ' + clock(defaultTime)}>
          <input required inputMode="decimal" value={stamp} onChange={(e) => setStamp(e.target.value)} />
        </Field>
        <Field label="关联课件页">
          <select value={pin} onChange={(e) => setPin(+e.currentTarget.value)}>
            <option value={-1}>随时间轴 · P{mapped + 1}</option>
            {l.slides.map((s, i) => (
              <option key={i} value={i}>
                固定 P{i + 1} · {excerpt(s.title, 20)}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </Form>
  );
}

export function showNote(l: Lesson, note: string) {
  if (!isBusy()) pause();
  sheet('课堂记录', <Details id={l.id} note={note} />);
}
function Details({ id, note }: { id: string; note: string }) {
  const w = useData(),
    l = w.lessons.find((x) => x.id === id)!,
    n = l.notes.find((x) => x.id === note);
  if (!n) return <Empty title="这条记录已移除" />;
  const i = pageOf(l, n),
    s = l.slides[i],
    cues = cuesAt(l, i);
  const nearest = cues.slice().sort((a, b) => Math.abs(a.start - n.time) - Math.abs(b.start - n.time))[0];
  const isQuestion = n.type === 'question';
  return (
    <div className="stack">
      <div className="between">
        <div className="row">
          <Badge tone={l.tone} icon={noteTypes[n.type]}>
            {noteLabels[n.type]}
          </Badge>
          <small className="sub">
            {l.course} · P{i + 1}
          </small>
        </div>
        <div className="row">
          <IconBtn
            icon={Star}
            label={n.star ? '取消收藏' : '收藏这条记录'}
            className={n.star ? 'starred' : ''}
            onClick={() => toggleStar(id, n.id)}
          />
          <IconBtn icon={Pencil} label="编辑内容与时间" onClick={() => noteEditor(l, { id: n.id })} />
        </div>
      </div>
      {n.file && (
        <button
          className="enlarge"
          onClick={() =>
            sheet(
              '查看原图',
              <div className="full-photo">
                <Photo id={n.file} alt={n.text} />
              </div>,
              'xl',
            )
          }
        >
          <Photo id={n.file} alt={n.text} />
          <Expand size={19} />
        </button>
      )}
      {n.id === 'demo-n3' && <BoardDemo />}
      <Rich text={n.text} lesson={l} page={i} />
      {n.ocr && (
        <div className="box">
          <small className="sub">图片提取文字</small>
          <Rich text={n.ocr} lesson={l} page={i} />
        </div>
      )}
      <div className="actions">
        <Btn
          tone="accent"
          icon={Sparkles}
          onClick={() =>
            ask(l, i, (isQuestion ? '' : '解释这条课堂笔记：') + n.text, {
              note: n.id,
              time: n.time,
              material: (n.ocr || n.text).slice(0, 600),
            })
          }
        >
          结合课件讲解
        </Btn>
        <Btn icon={Plus} onClick={() => makeCard(l, i, { note: n })}>
          复习卡
        </Btn>
      </div>
      {isQuestion && (
        <button
          className={'resolve-btn ' + (n.solved ? 'resolved' : '')}
          onClick={() =>
            change(l.id, (x) => {
              const entry = x.notes.find((v) => v.id === n.id)!;
              entry.solved = !entry.solved;
              entry.updated = Date.now();
            })
          }
        >
          <CheckCircle2 size={18} />
          {n.solved ? '已解决 · 重新标记为疑问' : '我已理解，标为已解决'}
        </button>
      )}
      {isQuestion && <QuestionTrace l={l} n={n} />}
      <div>
        <Section title="课堂依据" />
        <Row
          icon={l.audio ? Play : BookOpen}
          title={s.title}
          sub={'回到 P' + (i + 1) + (l.audio ? ' · 播放 ' + clock(n.time) : '')}
          onClick={() => jumpTime(l, n.time, i)}
        />
        {nearest && (
          <Row
            icon={AudioLines}
            title={nearest.text}
            sub={'附近的原声 · ' + clock(nearest.start)}
            onClick={() => jumpTime(l, nearest.start)}
          />
        )}
        {n.refs?.map((s, i) => (
          <SourceRow key={i} source={s} />
        ))}
      </div>
      <div className="between">
        {n.file ? (
          <Btn
            small
            icon={Download}
            tone="quiet"
            onClick={() =>
              work(async () => saveAs(l.files.find((x) => x.id === n.file)!.name, await readFile(n.file!)))
            }
          >
            导出原图
          </Btn>
        ) : (
          <span />
        )}
        <IconBtn
          icon={Trash2}
          label="删除这条记录"
          className="warn"
          onClick={() =>
            confirmAction('删除课堂记录？', '关联图片也会从本机移除，已创建的复习卡会保留。', async () => {
              change(
                id,
                (x) => {
                  x.notes = x.notes.filter((r) => r.id !== note);
                  if (n.file) x.files = x.files.filter((f) => f.id !== n.file);
                },
                new Map(),
                n.file ? [n.file] : [],
              );
              await flush();
              dismiss();
              toast('已移除课堂记录。');
            })
          }
        />
      </div>
    </div>
  );
}
function toggleStar(id: string, note: string) {
  change(id, (x) => {
    const n = x.notes.find((a) => a.id === note)!;
    n.star = !n.star;
    n.updated = Date.now();
  });
}
export function NoteItem({ l, n, context = false }: { l: Lesson; n: Note; context?: boolean }) {
  const Icon = noteTypes[n.type],
    i = pageOf(l, n);
  return (
    <div className={'note-item type-' + n.type} id={'note-' + n.id}>
      <div className="note-top">
        <button className="stamp" onClick={() => jumpTime(l, n.time, i)}>
          <Play size={11} fill="currentColor" />
          {l.audio || isBusy() ? clock(n.time) : 'P' + (i + 1)}
        </button>
        <Icon size={14} />
        <small>{n.solved ? '已解决' : noteLabels[n.type]}</small>
        {context && <small className="cut">{l.course}</small>}
        <div className="grow" />
        <IconBtn
          icon={Star}
          label={n.star ? '取消收藏' : '收藏'}
          size={15}
          className={n.star ? 'starred' : ''}
          onClick={() => toggleStar(l.id, n.id)}
        />
        <IconBtn icon={MoreHorizontal} label="笔记详情" size={17} onClick={() => showNote(l, n.id)} />
      </div>
      <div
        className="note-copy"
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter') showNote(l, n.id);
        }}
        onClick={(e) => {
          if (e.defaultPrevented || window.getSelection()?.toString()) return;
          showNote(l, n.id);
        }}
      >
        <Rich text={excerpt(n.text, 340)} lesson={l} page={i} />
        {n.file && <Photo id={n.file} alt={n.text} />}
        {n.id === 'demo-n3' && <BoardDemo />}
        {n.ocr && (
          <span className="ocr-note clamp">
            <ScanText size={15} /> {n.ocr}
          </span>
        )}
      </div>
      {n.type === 'question' && !n.solved && (
        <button className="link" onClick={() => ask(l, i, n.text, { time: n.time, note: n.id })}>
          现在解惑
          <ArrowRight size={14} />
        </button>
      )}
    </div>
  );
}

export function allNotes(l: Lesson) {
  sheet('本课笔记', <Notebook id={l.id} />, 'l');
}
function Notebook({ id }: { id: string }) {
  const w = useData(),
    l = w.lessons.find((x) => x.id === id)!;
  const [q, setQ] = useState(''),
    [tab, setTab] = useState<'全部' | '收藏' | '疑问' | '图像'>('全部');
  const list = l.notes
    .filter(
      (n) =>
        [n.text, n.ocr].join('\n').toLowerCase().includes(q.trim().toLowerCase()) &&
        (tab === '全部' ||
          (tab === '收藏' && n.star) ||
          (tab === '疑问' && n.type === 'question') ||
          (tab === '图像' && (n.file || n.type === 'ink'))),
    )
    .sort((a, b) => a.time - b.time);
  return (
    <div className="stack">
      <div className="between wrap">
        <Badge tone={l.tone}>
          {l.course} · {l.notes.length} 条
        </Badge>
        <div className="actions">
          <Btn icon={Download} small onClick={() => work(() => exportNotes(l))}>
            导出笔记
          </Btn>
          <Btn small icon={BookOpen} onClick={() => openHandout(l)}>
            随课讲义
          </Btn>
          <Btn small tone="accent" icon={Plus} onClick={() => noteEditor(l)}>
            记一笔
          </Btn>
        </div>
      </div>
      <input
        type="search"
        placeholder="查找文字与照片识别结果"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <Segments label="筛选笔记" value={tab} onChange={setTab} options={['全部', '收藏', '疑问', '图像']} />
      <div>
        {list.length ? (
          list.map((n) => <NoteItem key={n.id} n={n} l={l} />)
        ) : (
          <Empty title="没有对应的笔记" />
        )}
      </div>
    </div>
  );
}
export async function exportNotes(l: Lesson) {
  const lines = l.notes
    .slice()
    .sort((a, b) => a.time - b.time)
    .map((n) => {
      const p = pageOf(l, n);
      return (
        '## P' +
        (p + 1) +
        ' · ' +
        clock(n.time) +
        ' · ' +
        noteLabels[n.type] +
        '\n\n' +
        n.text +
        (n.ocr ? '\n\n识别文字：' + n.ocr : '') +
        (n.file ? '\n\n图片文件：' + l.files.find((f) => f.id === n.file)?.name : '') +
        (n.refs?.map((r) => '\n\n> ' + r.kind + ' ' + clock(r.time) + ' ' + r.quote).join('') || '')
      );
    });
  await exportText(
    l.title + ' · 笔记.md',
    '# ' + l.course + ' · ' + l.title + '\n\n' + lines.join('\n\n'),
    'text/markdown',
  );
}
export function drawNote(l: Lesson) {
  const place = currentPlace(l);
  if (!isBusy()) pause();
  sheet(
    '手写笔记',
    <Sketch
      lesson={l}
      place={place}
      onSave={(image, annotated) => {
        const lesson = getLesson(l.id);
        if (annotated && lesson.deck !== l.deck) throw Error('课件已更换，请重新打开这一页。');
        noteEditor(lesson, {
          type: 'ink',
          place,
          image,
          text: annotated ? '手写批注 · P' + (place.page + 1) : '手写笔记',
        });
      }}
    />,
    'xl',
  );
}
