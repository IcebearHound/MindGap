import { useEffect, useId, useRef, useState, useMemo } from 'react';
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Captions,
  CheckCircle2,
  CircleHelp,
  Crop,
  BookOpenCheck,
  Download,
  Expand,
  Headphones,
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
  ScanLine,
  Images,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { uid, noteLabels, newAttachment, type Lesson, type Note, type Source } from '../core/model.ts';
import { clock, today, excerpt, parseTime } from '../core/time.ts';
import { useData, getLesson, change, flush, readFile } from '../core/vault.ts';
import { makeMarker } from '../core/markers.ts';
import { rewind } from '../rewind/open.tsx';
import { pageAt, pageOf, cuesAt } from '../core/timeline.ts';
import { currentPlace, player, pause, isBusy, playPause, seek, persistPlayhead } from '../core/media.ts';
import { sheet, toast, work, dismiss, pick } from '../core/navigation.ts';
import { openLesson } from '../core/open.ts';
import { exportText, saveAs } from '../core/native.ts';
import { recognizePhoto } from '../perception/index.ts';
import { sameTimeline } from '../photo/anchors.ts';
import { PhotoClock } from '../photo/PhotoClock.tsx';
import { inspectBoard } from '../photo/BoardCompare.tsx';
import { BoardDetail, BoardThumbnail, useBoard } from '../photo/BoardView.tsx';
import { PhotoPreview } from '../photo/Preview.tsx';
import { FindPage, canVerifyFrame, usePageCheck } from '../photo/FindPage.tsx';
import { useBoardText } from '../photo/useBoardText.ts';
import { MomentLink } from '../moment/Moment.tsx';
import { PhotoCrop } from '../photo/index.ts';
import { openHandout } from '../handout/index.ts';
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
import { checkedSource, revisions } from '../core/corrections.ts';
import { ask, showTurn } from './Chat.tsx';
import { Citations } from './Citations.tsx';
import type { Citation } from './citation.ts';
import { QuestionTrace } from './Questions.tsx';
import { SourceRow, Rich } from './Rich.tsx';
import { onDemand } from './onDemand.tsx';
import { usePhoneLayout } from './viewport.ts';
import '../styles/notes.css';

type Place = { page: number; time: number; verifyPhoto?: () => boolean };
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
  const marker = makeMarker(l, p, isBusy(), 'question');
  change(l.id, (x) => {
    if (!l.audio) x.duration = Math.max(x.duration, p.time + 1);
    x.notes.push(marker);
  });
  toast('已标记 · P' + (p.page + 1) + '，留到课后回看', 'ok', {
    label: '补充问题',
    fn: () => noteEditor(getLesson(l.id), { id: marker.id }),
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
export function photoNote(l: Lesson, file?: File, camera = false, place: Place = currentPlace(l)) {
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
  const photo = kind === 'photo' && !!(n?.file || init.image);
  sheet(
    photo
      ? n
        ? '整理照片与识字'
        : '照片与课堂对齐'
      : n
        ? '编辑课堂记录'
        : kind === 'ink'
          ? '保存手写笔记'
          : kind === 'question'
            ? '记下疑问'
            : '记一笔',
    <NoteForm id={l.id} init={init} old={n} kind={kind} place={place} />,
    photo ? 'xl' : 'm',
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
function usePhotoFile(id?: string, file?: Blob) {
  const [stored, setStored] = useState<Blob | null>();
  useEffect(() => {
    if (file || !id) return;
    let live = true;
    setStored(undefined);
    readFile(id).then(
      (blob) => {
        if (live) setStored(blob);
      },
      () => {
        if (live) setStored(null);
      },
    );
    return () => {
      live = false;
    };
  }, [id, file]);
  return file ?? (id ? stored : undefined);
}
export function Photo({
  id,
  file,
  alt,
  board,
}: {
  id?: string;
  file?: Blob;
  alt: string;
  board?: Note['board'];
}) {
  const source = usePhotoFile(id, file);
  if (board) return <BoardThumbnail file={source} points={board} alt={alt} />;
  return <PhotoPreview file={source} alt={alt} />;
}
export function showPhoto(id: string, text: string, board?: Note['board'], file?: File) {
  sheet(
    board || file ? '查看板面' : '查看原图',
    <div className="full-photo">
      <Photo id={id} file={file} board={board} alt={text} />
    </div>,
    'xl',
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
  const phone = usePhoneLayout();
  const [type, setType] = useState(kind);
  const incoming = n ? undefined : init.image;
  const original = usePhotoFile(n?.file, incoming);
  const [originalOcr, setOriginalOcr] = useState(n?.ocr);
  const [progress, setProgress] = useState(''),
    [err, error] = useState('');
  const touched = useRef(false);
  // Old notes were saved as full photos. A title-only edit must not make
  // a new crop permanent; the suggestion is available via 用板面.
  const initiallyFull = !!n && !n.board;
  const [full, showFull] = useState(initiallyFull);
  const [framed, frame] = useState<{ file: File; ocr?: string }>();
  const readFrom = useRef<File | undefined>(undefined);
  const chosen = framed?.file ?? incoming;
  const picture = chosen || n?.file;
  const photo = kind === 'photo' && !!picture;
  const copy = !!n && !!framed;
  // The original is the only attachment unless the user asks to keep just
  // the board. Save the normalized corners, not a second classroom photo.
  const inspection = useBoard(
    photo ? original : undefined,
    n?.board || undefined,
    photo && !n && !place.verifyPhoto && canVerifyFrame(l),
  );
  const found = inspection?.state === 'ready' ? inspection : undefined;
  const trial = !framed && inspection?.state === 'candidate' ? inspection : undefined;
  const pending = !framed && !full && inspection?.state === 'loading';
  const source = !full && n?.board && !found ? undefined : original;
  const query = framed?.file ?? (!full ? found?.file : undefined) ?? source;
  const check = usePageCheck(l, photo && !pending && query ? query : undefined, place.page, trial?.file);
  const suggestion = found ?? (trial && trial.file === check.cached?.source ? trial : undefined);
  const board = !framed && !full ? suggestion : undefined;
  const image = framed?.file ?? board?.file ?? source;
  const selection = original && !framed && suggestion ? { original, points: suggestion.points } : undefined;
  const edited = framed ? framed.ocr : originalOcr;
  const auto = useBoardText(
    !n && edited === undefined && !check.checking && !progress ? (framed?.file ?? board?.file) : undefined,
  );
  const ocr = edited ?? auto.result?.value ?? '';
  function setOcr(value: string) {
    if (framed) frame({ ...framed, ocr: value });
    else {
      readFrom.current = board?.file;
      setOriginalOcr(value);
    }
  }
  const [caption, setText] = useState<string>();
  const title = n?.text || init.text || '';
  const text = caption ?? (copy && title === noteLabels.photo ? title + ' · 校正版' : title);
  const defaultStamp = String(Math.round(place.time * 1000) / 1000);
  const [stamp, setStamp] = useState(defaultStamp);
  const [pickedTime, setPickedTime] = useState<{ source: Lesson; before: string; at: number }>();
  function manualTime(value: string) {
    touched.current = true;
    setStamp(value);
    setPickedTime(undefined);
  }
  // The receiver may stamp sub-millisecond audio positions. Rounding is for display only.
  const noteTime = () =>
    pickedTime?.at ?? ((n || place.verifyPhoto) && stamp === defaultStamp ? place.time : parseTime(stamp));
  const [initialPin] = useState(() => {
    if (n) return n.pinnedPage ?? -1;
    if (place.verifyPhoto) return place.page;
    const auto =
      !!(l.audio || l.cues.length || (isBusy() && l.projection)) &&
      (isBusy() || pageAt(l, place.time) === place.page);
    return auto ? -1 : place.page;
  });
  const [{ pin, previous, compared, automatic }, linkTo] = useState<{
    pin: number;
    automatic?: boolean;
    previous?: number;
    compared?: Lesson;
  }>({ pin: initialPin });
  // Suggestions can fill a blank draft, never displace a live position,
  // a paired capture, an old note, a timestamp, or a student's own choice.
  useEffect(() => {
    const target = check.pageHint;
    if (
      target == null ||
      n ||
      place.verifyPhoto ||
      touched.current ||
      isBusy() ||
      l.audio ||
      l.cues.length ||
      l.projection ||
      place.time !== 0 ||
      initialPin < 0 ||
      initialPin === target ||
      !l.slides[target]
    )
      return;
    linkTo({ pin: target, previous: initialPin, compared: l, automatic: true });
  }, [check.pageHint, l, n, place, initialPin]);
  function setPin(pin: number) {
    touched.current = true;
    linkTo({ pin });
  }
  function selectVisual(next: number) {
    touched.current = true;
    linkTo({ pin: next, previous: next === pin ? previous : pin, compared: l });
  }
  function switchView() {
    touched.current = true;
    if (automatic) setPin(initialPin);
    if (auto.result?.value) setOcr(auto.result.value);
    showFull(!full);
    error('');
  }
  const match = useMemo(() => (ocr.trim().length > 1 ? suggestPhoto(l.slides, ocr) : null), [ocr, l.slides]);
  const [favorite, star] = useState(n?.star || false);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  function chooseImage(next?: File) {
    const choose = () => {
      touched.current = true;
      if (automatic && next !== board?.file) setPin(initialPin);
      if (!next) showFull(true);
      // Preserve a correction to this exact board. Never copy OCR of a
      // wider view into a file meant to exclude the surroundings.
      const same = next && next === board?.file;
      // A confirmed new crop gets its own recognition job, not the
      // original's text. An empty string means the user already edited it.
      const value = same ? (next === readFrom.current ? originalOcr : auto.result?.value) : undefined;
      if (same && auto.result?.value) setOcr(auto.result.value);
      frame(next ? { file: next, ocr: value } : undefined);
      error('');
    };
    if (!framed?.ocr?.trim()) return choose();
    confirmAction(
      next ? '使用新的选区？' : '恢复原图？',
      '将放弃当前选区及其文字。原图和原图文字不变。',
      choose,
      next ? '使用新选区' : '恢复原图',
    );
  }
  function scanOrConfirm() {
    if (auto.result?.running) {
      auto.stop();
      setOcr('');
      return;
    }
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
  let mapped = place.page,
    at = place.time;
  try {
    at = noteTime();
    mapped = pageAt(l, at);
  } catch {}
  async function scan() {
    if (progress) {
      ctl.current?.abort();
      return;
    }
    if (!image) return;
    if (edited === undefined) setOcr(ocr);
    auto.stop();
    check.stop();
    error('');
    setProgress('准备识别…');
    const next = new AbortController();
    ctl.current = next;
    try {
      stopIndex();
      const text = await recognizePhoto(image, {
        signal: next.signal,
        onProgress: (v, message) => setProgress((message || '识别图片') + ' ' + Math.round(v * 100) + '%'),
      });
      if (next.signal.aborted) return;
      if (!text.trim()) error('没有识别到清晰文字。试着换个角度拍摄，或手动填写。');
      else setOcr(text);
    } catch (e) {
      if (!next.signal.aborted) error(e instanceof Error ? e.message : '照片识别失败。');
    } finally {
      setProgress('');
    }
  }
  const alignment = photo && (
    <PhotoClock
      l={l}
      text={ocr}
      onInspect={() => {
        touched.current = true;
      }}
      page={pin === -1 ? mapped : pin}
      time={at}
      disabled={!!progress}
      restore={pickedTime ? () => manualTime(pickedTime.before) : undefined}
      apply={({ time }) => {
        touched.current = true;
        setPickedTime({ source: l, before: pickedTime?.before ?? stamp, at: time });
        setStamp(String(time));
      }}
    />
  );
  return (
    <Form
      className={photo ? 'photo-editor' : 'note-editor'}
      protect
      dirty={
        !!chosen ||
        !!pickedTime ||
        pin !== initialPin ||
        favorite !== !!n?.star ||
        ocr !== (n?.ocr || '') ||
        full !== initiallyFull
      }
      disabled={!!progress}
      label={copy ? '保存为校正版' : n ? '保存更改' : '保存笔记'}
      onSubmit={async () => {
        const value = text.trim() || (picture ? noteLabels[kind] : '');
        if (!value) throw Error('写下你的内容再保存。');
        touched.current = true;
        const corners = pending && !n ? await inspection.corners() : board?.points;
        const time = noteTime();
        const live = player().recording !== 'off';
        const actual = getLesson(id);
        if (place.verifyPhoto && !place.verifyPhoto())
          throw Error('原课堂、课件或录音已变化，请从收件箱重新选择位置。');
        if (n && !actual.notes.includes(n)) throw Error('这条记录已更新或移除，请重新打开。');
        if (pickedTime && !sameTimeline(pickedTime.source, actual))
          throw Error('课堂时间轴已变化，请重新核对时刻。');
        if (compared && (compared.deck !== actual.deck || compared.slides !== actual.slides))
          throw Error('比对后课件有变化，请重新核对页码。');
        if (pin !== -1 && !actual.slides[pin]) throw Error('课件页已变化，请重新选择。');
        if (!Number.isFinite(time) || time < 0 || time > Math.max(actual.duration, live ? player().time : 0))
          throw Error('时间超出课堂范围，请调整到 ' + clock(actual.duration) + ' 之内。');
        const attachment = chosen
          ? newAttachment(chosen, chosen.name, type === 'ink' ? 'ink' : 'photo')
          : null;
        let view = corners ?? n?.board;
        if (full) view = initiallyFull ? n?.board : false;
        if (framed) view = false;
        const entry: Note = {
          ...n,
          id: n && !copy ? n.id : uid(),
          text: value,
          time,
          updated: Date.now(),
          created: n && !copy ? n.created : today(),
          type,
          star: favorite,
          sample: false,
          pinnedPage: pin === -1 ? undefined : pin,
          file: attachment?.id || n?.file,
          board: photo ? view : undefined,
          ocr: ocr.trim() || undefined,
          refs: init.refs || n?.refs,
        };
        change(
          id,
          (x) => {
            if (attachment) x.files.push(attachment);
            if (live) x.duration = Math.max(time + 1, x.duration);
            if (n && !copy) x.notes = x.notes.map((old) => (old.id === n.id ? entry : old));
            else x.notes.push(entry);
          },
          attachment && chosen ? new Map([[attachment.id, chosen]]) : undefined,
        );
        await flush();
        if (copy) {
          showNote(getLesson(id), entry.id);
          toast('已另存校正版，原笔记已保留。', 'ok');
          return;
        }
        toast(
          '已关联 P' + (pageOf(getLesson(id), entry) + 1) + ' · ' + clock(time),
          'ok',
          n
            ? undefined
            : {
                label: '查看',
                fn: () => showNote(getLesson(id), entry.id),
              },
        );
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
          {photo && (
            <div className="between photo-position">
              <Badge
                icon={framed ? Crop : board || pending ? ScanLine : ImageIcon}
                tone={framed || board ? 'jade' : 'gray'}
              >
                {framed
                  ? '校正版'
                  : board?.state === 'candidate'
                    ? '已校正投影'
                    : board
                      ? 'AI 已校正'
                      : pending
                        ? '正在找板面…'
                        : '原图'}
              </Badge>
              {!framed && (suggestion || n?.board) && (
                <button
                  type="button"
                  className="board-view"
                  onClick={switchView}
                  disabled={!!progress || pending}
                >
                  <Images size={16} />
                  {full ? '用板面' : '用原图'}
                </button>
              )}
              {framed ? (
                <Btn small icon={Undo2} disabled={!!progress} tone="quiet" onClick={() => chooseImage()}>
                  恢复原图
                </Btn>
              ) : (
                <small className="sub">
                  {place.verifyPhoto && pin === place.page && at === place.time && '邀请时 · '}P
                  {(pin === -1 ? mapped : pin) + 1} · {clock(at)}
                </small>
              )}
            </div>
          )}
          {photo && image && !pending ? (
            <button
              type="button"
              className="board-preview enlarge"
              aria-label={selection ? '核对取景' : '放大照片'}
              onClick={() => inspectBoard(selection && suggestion ? suggestion.file : image, selection, full)}
            >
              <PhotoPreview file={image} alt="预览" />
              <Expand size={19} />
            </button>
          ) : (
            <div className="board-preview">
              {n?.board && !full && !framed && inspection?.state === 'failed' ? (
                <span className="sub">板面暂时无法显示。</span>
              ) : (
                <PhotoPreview file={pending && n?.board ? undefined : image} alt="预览" />
              )}
            </div>
          )}
          {board && (
            <div className="between board-storage">
              <small className="sub">{n ? '只改显示范围，原图会保留。' : '保存和同步时会保留原图。'}</small>
              <button
                type="button"
                className="link"
                disabled={!!progress}
                onClick={() => chooseImage(board.file)}
              >
                {n ? '另存板面' : '只存板面'}
              </button>
            </div>
          )}
          {!framed && inspection?.state === 'several' && (
            <small className="sub">有多个板面，已保留原图。可点「框选矫正」选其中一个。</small>
          )}
          <div className="actions">
            {photo && (
              <Btn
                icon={Crop}
                small
                disabled={!!progress || !original}
                onClick={() => {
                  touched.current = true;
                  check.stop();
                  if (original)
                    sheet(
                      '框选黑板',
                      <PhotoCrop file={original} start={suggestion?.points} onUse={chooseImage} />,
                      'l',
                    );
                }}
              >
                {framed ? '重新框选' : '框选矫正'}
              </Btn>
            )}
            {photo && image && (
              <FindPage
                l={l}
                image={image}
                page={pin === -1 ? mapped : pin}
                disabled={!!progress || pending}
                checking={check.checking}
                cached={check.cached}
                onInspect={() => {
                  touched.current = true;
                  check.stop();
                }}
                choose={selectVisual}
              />
            )}
            <Btn
              icon={progress || auto.result?.running ? X : ScanText}
              disabled={!image || pending}
              small
              onClick={scanOrConfirm}
              tone="soft"
            >
              {progress || auto.result?.running ? '取消识别' : ocr.trim() ? '重新提取文字' : '识别图中文字'}
            </Btn>
          </div>
          {previous != null && (
            <div className="between photo-picked" role="status">
              <b>
                {automatic ? '自动匹配到' : '按画面选了'} P{pin + 1}
              </b>
              <Btn icon={Undo2} tone="quiet" small onClick={() => setPin(previous)}>
                {previous === -1 ? '改回随时间轴' : '改回 P' + (previous + 1)}
              </Btn>
            </div>
          )}
          {phone && alignment}
          {(progress || auto.result?.status) && (
            <small className="brand-ink" role="status">
              {progress || auto.result?.status}
            </small>
          )}
          {err && <ErrorLine message={err} />}
          {framed && (
            <small className="sub" role="status">
              {copy ? '校正版将另存为新笔记，原笔记不变。' : '这条笔记将只保存矫正后的照片。'}
              {originalOcr?.trim() && !ocr.trim() && !auto.result?.running && '未沿用原图文字。'}
            </small>
          )}
        </div>
      )}
      <div
        className="note-fields"
        onFocusCapture={() => {
          touched.current = true;
        }}
        onPointerDownCapture={() => {
          touched.current = true;
        }}
      >
        {(picture || ocr) && (
          <Field label="图片文字（可校正）">
            <textarea
              rows={photo ? 5 : ocr ? 4 : 2}
              disabled={!!progress}
              maxLength={15000}
              value={ocr}
              onChange={(e) => setOcr(e.target.value)}
              placeholder="识别后检查术语、数字和公式；也可以手动填写。"
            />
          </Field>
        )}
        {!phone && alignment}
        {match && (
          <Callout
            icon={Link}
            tone={match.confidence < 0.55 || (pin >= 0 && pin !== match.page) ? 'peach' : 'jade'}
          >
            <b>
              按文字，照片可能对应 P{match.page + 1} · {excerpt(l.slides[match.page].title, 32)}
            </b>
            <p>{match.reason}</p>
            {pin >= 0 && pin !== match.page && <p>仍固定在 P{pin + 1}。核对无误再改页。</p>}
            <button
              type="button"
              className="link"
              disabled={pin === match.page}
              onClick={() => setPin(match.page)}
            >
              {pin === match.page ? '已选中此页' : '固定到这一页，保留原时间'}
            </button>
          </Callout>
        )}
        <Field label={picture ? '标题或说明' : type === 'question' ? '哪里还不明白？' : '笔记内容'}>
          <textarea
            data-focus={photo ? undefined : true}
            rows={picture ? 2 : 5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={32000}
            required={!picture}
            placeholder={
              phone
                ? picture
                  ? '这张图里，最重要的是什么？'
                  : type === 'question'
                    ? '记下没跟上的地方…'
                    : '写下课堂重点…'
                : '写下重点，Ctrl + Enter 保存…'
            }
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') e.currentTarget.form?.requestSubmit();
            }}
          />
        </Field>
        <div className="split">
          <Field label={'课堂秒数 · ' + clock(at)}>
            <input required inputMode="decimal" value={stamp} onChange={(e) => manualTime(e.target.value)} />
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
      </div>
    </Form>
  );
}

function PhotoDetail({ note }: { note: Note }) {
  const file = usePhotoFile(note.file);
  return (
    <BoardDetail
      file={file}
      alt={note.text}
      choice={note.board}
      enlarge={(view) => showPhoto(note.file!, note.text, undefined, view)}
    />
  );
}

export function explainNote(l: Lesson, n: Note) {
  const question = n.type === 'question';
  ask(l, pageOf(l, n), (question ? '' : '解释这条课堂笔记：') + n.text, {
    note: n.id,
    time: n.time,
    material: question ? undefined : (n.ocr || n.text).slice(0, 600),
  });
}

export function showNote(l: Lesson, note: string) {
  if (!isBusy()) pause();
  sheet('课堂记录', <Details id={l.id} note={note} />);
}
function releasedImage(lesson: Lesson, note: Note) {
  const file = note.file;
  if (!file || lesson.deck === file || lesson.audio === file) return;
  if (lesson.notes.some((other) => other.id !== note.id && other.file === file)) return;
  return file;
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
  const response = n.response;
  const original =
    response && l.history.find((h) => h.id === response.turn && h.question === response.question);
  const audit = checkedSource(original);
  const corrections = revisions(l).current.get(n.id);
  const checkable =
    n.type === 'note' &&
    !n.sample &&
    n.text.trim().length >= 3 &&
    n.text.trim().length <= 900 &&
    (!!s.text.trim() || cues.some((c) => c.origin !== 'asr' && c.text.trim()));
  const isPhoto = n.type === 'photo' && !!n.file;
  const removeImage = releasedImage(l, n);
  return (
    <div className="stack">
      <div className={isPhoto ? 'between photo-meta' : 'between'}>
        <div className="row">
          <Badge tone={l.tone} icon={noteTypes[n.type]}>
            {audit
              ? '我的订正'
              : response
                ? '我的作答'
                : corrections
                  ? '原笔记 · 已订正'
                  : noteLabels[n.type]}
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
          {isPhoto ? (
            <Btn small icon={ScanText} tone="soft" onClick={() => noteEditor(l, { id: n.id })}>
              整理照片与识字
            </Btn>
          ) : (
            <IconBtn icon={Pencil} label="编辑内容与时间" onClick={() => noteEditor(l, { id: n.id })} />
          )}
        </div>
      </div>
      <MomentLink l={l} n={n} />
      {n.file &&
        (isPhoto ? (
          <PhotoDetail key={n.file} note={n} />
        ) : (
          <button className="enlarge" onClick={() => showPhoto(n.file!, n.text)}>
            <Photo id={n.file} alt={n.text} />
            <Expand size={19} />
          </button>
        ))}
      {n.id === 'demo-n3' && <BoardDemo />}
      {audit ? (
        <div className="audit-excerpt">
          <small>当时记的是</small>
          {audit.quote}
        </div>
      ) : (
        response && <div className="prompt-box">{response.question}</div>
      )}
      <Rich text={n.text} lesson={l} page={i} />
      {corrections?.map((c) => (
        <Row
          key={c.id}
          title="查看订正"
          icon={BookOpenCheck}
          sub={<span className="clamp">{excerpt(c.text, 120)}</span>}
          onClick={() => showNote(l, c.id)}
        />
      ))}
      {response && (
        <div>
          {n.refs?.length ? (
            <>
              <Section title="我选的原文" count={n.refs.length} />
              <Citations refs={n.refs} lesson={l.id} response={n.id} />
            </>
          ) : (
            <small className="sub">这次作答未附原文。</small>
          )}
        </div>
      )}
      {n.ocr && (
        <div className="box">
          <small className="sub">图片提取文字</small>
          <Rich text={n.ocr} lesson={l} page={i} />
        </div>
      )}
      <div className="actions">
        {checkable && (
          <Btn
            icon={BookOpenCheck}
            tone={corrections ? 'soft' : 'accent'}
            onClick={() =>
              ask(l, i, '「' + excerpt(s.title, 22) + '」这条笔记记对了吗？', {
                note: n.id,
                time: n.time,
                checkNote: true,
              })
            }
          >
            {corrections ? '再次核对' : '核对笔记'}
          </Btn>
        )}
        {response ? (
          original ? (
            <Btn icon={Sparkles} onClick={() => showTurn(l, original.id)}>
              {audit ? '查看核对过程' : '对照原讲解'}
            </Btn>
          ) : (
            <small className="sub">原提问已移除</small>
          )
        ) : (
          <Btn tone={checkable ? undefined : 'accent'} icon={Sparkles} onClick={() => explainNote(l, n)}>
            结合课件讲解
          </Btn>
        )}
        {!corrections && (
          <Btn
            icon={Plus}
            tone={response ? 'accent' : undefined}
            onClick={() =>
              makeCard(
                l,
                i,
                response
                  ? {
                      note: n,
                      question: audit
                        ? '关于「' + excerpt(s.title, 36) + '」，我当时需要订正什么？'
                        : response.question,
                      answer: n.text,
                      time: n.time,
                      basis: { kind: 'response', refs: n.refs ?? [] },
                    }
                  : { note: n },
              )
            }
          >
            复习卡
          </Btn>
        )}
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
        <Section title={audit ? '订正位置' : response ? '作答位置' : '课堂依据'} />
        <Row
          icon={l.audio ? Play : BookOpen}
          title={s.title}
          sub={'回到 P' + (i + 1) + (l.audio ? ' · 播放 ' + clock(n.time) : '')}
          onClick={() => jumpTime(l, n.time, i)}
        />
        {nearest && (
          <Row
            icon={l.audio ? AudioLines : Captions}
            title={nearest.text}
            sub={(l.audio ? '附近的原声 · ' : '附近的转写 · ') + clock(nearest.start)}
            onClick={() => {
              if (l.audio) return jumpTime(l, nearest.start);
              if (isBusy()) return toast('请先保存录音，再查看转写。', 'info');
              openLesson(l, { tab: 'audio', time: nearest.start });
            }}
          />
        )}
        {!response && n.refs?.map((s, i) => <SourceRow key={i} source={s} />)}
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
            confirmAction(
              '删除课堂记录？',
              audit && audit.note && revisions(l).current.get(audit.note)?.length === 1
                ? '这是原笔记当前唯一的订正。删除后，原笔记会重新参与讲解。已创建的复习卡会保留。'
                : corrections
                  ? '订正和核对时引用的原文会保留。'
                  : (removeImage
                      ? '关联图片也会从本机移除。'
                      : n.file
                        ? '其他记录还在使用这张图片，原件会保留。'
                        : '') + '已创建的复习卡会保留。',
              async () => {
                // The confirmed scope may have changed during the dialog.
                const latest = getLesson(id);
                if (!latest.notes.includes(n) || releasedImage(latest, n) !== removeImage)
                  throw Error('这条记录或关联图片有变化，请重新核对。');
                change(
                  id,
                  (x) => {
                    x.notes = x.notes.filter((r) => r.id !== note);
                    if (removeImage) x.files = x.files.filter((f) => f.id !== removeImage);
                  },
                  new Map(),
                  removeImage ? [removeImage] : [],
                );
                await flush();
                dismiss();
                toast('已移除课堂记录。');
              },
            )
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
export type NoteLanding = { note: Note; match?: Extract<Citation, { state: 'found' }>['match'] };

export function NoteItem({
  l,
  n,
  context = false,
  landing,
}: {
  l: Lesson;
  n: Note;
  context?: boolean;
  landing?: NoteLanding;
}) {
  const Icon = noteTypes[n.type],
    i = pageOf(l, n);
  const description = useId();
  const { responses, current } = revisions(l);
  const audit = responses.has(n.id);
  // Keep the verified slice, including its line breaks. The normal card folds
  // whitespace and cuts off the tail, which may be the very sentence we need.
  const match = landing?.match;
  const ocr = match && n.ocr?.includes(match.quote);
  const passage = match && (
    <div className={ocr ? 'note-passage ocr-note' : 'note-passage'}>
      {ocr && (
        <small>
          <ScanText size={15} /> 图片识别文字
        </small>
      )}
      {match.before && <Rich as="span" text={match.before} lesson={l} page={i} />}
      <mark>
        <Rich as="span" text={match.quote} lesson={l} page={i} />
      </mark>
      {match.after && <Rich as="span" text={match.after} lesson={l} page={i} />}
    </div>
  );
  return (
    <div
      className={'note-item type-' + n.type + (landing ? ' highlight-note' : '')}
      id={'note-' + n.id}
      aria-current={landing ? 'location' : undefined}
    >
      <div className="note-top">
        <button className="stamp" onClick={() => jumpTime(l, n.time, i)}>
          <Play size={11} fill="currentColor" />
          {l.audio || isBusy() ? clock(n.time) : 'P' + (i + 1)}
        </button>
        <Icon size={14} />
        <small>
          {audit
            ? '我的订正'
            : current.has(n.id)
              ? '已订正'
              : n.response
                ? '我的作答'
                : n.solved
                  ? '已解决'
                  : noteLabels[n.type]}
        </small>
        {landing && <small className="note-origin">· {match ? '本次引用' : '来源位置'}</small>}
        {context && <small className="cut">{l.course}</small>}
        <div className="grow" />
        <IconBtn
          icon={Star}
          label={n.star ? '取消收藏' : '收藏'}
          size={15}
          className={n.star ? 'starred' : ''}
          onClick={() => toggleStar(l.id, n.id)}
        />
        <IconBtn
          icon={MoreHorizontal}
          label="笔记详情"
          aria-haspopup="dialog"
          aria-describedby={description}
          size={17}
          onClick={() => showNote(l, n.id)}
        />
      </div>
      {/* The detail button owns keyboard activation. Keep terms and text
          selection usable inside its larger pointer target. */}
      <div
        id={description}
        className="note-copy"
        onClick={(e) => {
          if (e.defaultPrevented || window.getSelection()?.toString()) return;
          showNote(l, n.id);
        }}
      >
        {n.response && !audit && <b className="clamp">{excerpt(n.response.question, 84)}</b>}
        {match && !ocr ? passage : <Rich text={excerpt(n.text, 340)} lesson={l} page={i} />}
        {ocr && passage}
        {n.file && <Photo id={n.file} alt={n.text} board={n.board} />}
        {n.id === 'demo-n3' && <BoardDemo />}
        {n.ocr && !ocr && (
          <span className="ocr-note clamp">
            <ScanText size={15} /> {n.ocr}
          </span>
        )}
      </div>
      {n.type === 'question' && !n.solved && (
        <div className="row wrap">
          <button className="link" onClick={() => ask(l, i, n.text, { time: n.time, note: n.id })}>
            现在解惑
            <ArrowRight size={14} />
          </button>
          {!isBusy() && (
            <button
              className="link rw-entry"
              onClick={() => rewind(!!n.sample, { lesson: l.id, note: n.id })}
            >
              <Headphones size={16} />
              疑问复盘
            </button>
          )}
        </div>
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
        (n.response
          ? (revisions(l).responses.has(n.id) ? '我的订正' : '我的作答') + '\n\n' + n.response.question
          : revisions(l).current.has(n.id)
            ? '原笔记 · 已订正'
            : noteLabels[n.type]) +
        '\n\n' +
        n.text +
        (n.ocr ? '\n\n识别文字：' + n.ocr : '') +
        (n.file ? '\n\n图片文件：' + l.files.find((f) => f.id === n.file)?.name : '') +
        (n.refs
          ?.map(
            (r) =>
              '\n\n> ' +
              r.kind +
              ' P' +
              (r.page + 1) +
              ' · ' +
              clock(r.time) +
              ' ' +
              r.quote.replaceAll('\n', '\n> '),
          )
          .join('') || '')
      );
    });
  await exportText(
    l.title + ' · 笔记.md',
    '# ' + l.course + ' · ' + l.title + '\n\n' + lines.join('\n\n'),
    'text/markdown',
  );
}
const Sketch = onDemand(async () => ({ default: (await import('../ink/Sketch.tsx')).Sketch }));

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
