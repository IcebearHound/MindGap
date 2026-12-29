import { removeLessons } from './Remove.tsx';
import { useState, useEffect, useMemo } from 'react';
import {
  AudioLines,
  Camera,
  Check,
  ChevronRight,
  Download,
  FileAudio,
  FileText,
  Folder,
  Image,
  Import,
  Link,
  Mic,
  NotebookPen,
  Paperclip,
  PencilLine,
  Presentation,
  ScanText,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  type Lesson,
  type Deck,
  type Tone,
  type Cue,
  type Attachment,
  colors,
  newLesson,
  newAttachment,
  findLesson,
  titleOf,
} from '../core/model.ts';
import {
  data,
  useData,
  update,
  change,
  flush,
  getLesson,
  readFile,
  replaceWorkspace,
} from '../core/vault.ts';
import { addDeck, canAddDeck, deckPreview } from '../core/late-deck.ts';
import { suggestPhoto } from '../alignment/index.ts';
import { lecture } from '../core/engines.ts';
import { recordingSource } from '../core/recordingSource.ts';
import { clock, dateLabel, sizeOf, today, excerpt } from '../core/time.ts';
import { normalizeCues, timeline, pageAt, originLabel, chronology } from '../core/timeline.ts';
import { pause, player, isBusy, inspectAudio, startTake, attachTrack, seek } from '../core/media.ts';
import { checksRecording, matchesRecording, removeAttachment, voiceStamp } from '../core/voice.ts';
import { openLesson } from '../core/open.ts';
import { sheet, toast, pick, work } from '../core/navigation.ts';
import { saveAs, isAndroid } from '../core/native.ts';
import {
  Btn,
  Badge,
  Row,
  IconBtn,
  Field,
  Form,
  Empty,
  Section,
  Callout,
  task,
  Toggle,
  CourseIcon,
  confirmAction,
} from './common.tsx';
import { importPack, shareLesson } from '../screens/Transfer.tsx';
import { SaveIssue } from './SaveIssue.tsx';
import { TryMic } from './SoundCheck.tsx';
import { photoNote } from './Notes.tsx';
import { transcribe } from '../perception/index.ts';
import { stopIndex } from '../intelligence/retrieval.ts';
import { readCourse } from '../reader/index.ts';
import { audioTypes, cueTypes, OptionalMaterials, useMaterials } from '../combined/Materials.tsx';
import { includeMaterials } from '../combined/plan.ts';

export const deckTypes = '.pptx,.pdf,.lens,.md,.markdown,.txt';
export { audioTypes, cueTypes };
const toneLabels = ['鸢尾', '松绿', '琥珀', '靛蓝', '莓果', '天蓝'];
export function tones(tone: Tone, select: (v: Tone) => void) {
  return (
    <div className="color-select" aria-label="课程颜色">
      {colors.map((c, i) => (
        <button
          type="button"
          key={c}
          className={'tone-' + c}
          aria-label={toneLabels[i]}
          aria-pressed={c === tone}
          onClick={() => select(c)}
        >
          {c === tone && <Check size={16} />}
        </button>
      ))}
    </div>
  );
}
export function quickStart() {
  if (isBusy()) return openLesson(player().id);
  sheet('开始学习', <QuickStart />);
}
function QuickStart() {
  const w = useData();
  const ready = w.lessons.filter((x) => !x.audio && !x.cues.length && !x.notes.length && !x.sample);
  return (
    <div className="stack quick-start">
      <button className="start-record" onClick={() => newClass(undefined, undefined, true)}>
        <span>
          <Mic size={23} />
        </span>
        <div className="item-text">
          <b>开始记课</b>
          <small>同步录音、拍照、手写和疑问标记</small>
        </div>
        <ChevronRight size={19} />
      </button>
      <div className="two-quick">
        <button onClick={() => importCourse()}>
          <Presentation />
          <b>导入课件</b>
          <small>PDF / PPTX / .lens</small>
        </button>
        <button onClick={() => newClass()}>
          <NotebookPen />
          <b>新建课堂</b>
          <small>手动建课或粘贴文字</small>
        </button>
      </div>
      {ready.length > 0 && (
        <div>
          <Section title="用已有课件录音" />
          {ready.slice(0, 4).map((l) => (
            <Row
              key={l.id}
              lead={<CourseIcon lesson={l} />}
              title={l.title}
              sub={l.course}
              onClick={() => confirmRecord(l)}
            />
          ))}
        </div>
      )}
      <Row
        title="接收学习包"
        icon={Import}
        sub="从另一台设备接续资料和进度"
        onClick={() => pick('.mgpack,.mglegacy', importPack)}
      />
    </div>
  );
}
export function importCourse(file?: File): void {
  if (isBusy()) return toast('正在录音，结束后再导入课件。', 'info');
  if (!file) return pick(deckTypes, (f) => importCourse(f));
  task(
    '正在读取课件',
    (onProgress, signal) => readCourse(file, { onProgress, signal }),
    (deck) => newClass(deck, file),
  );
}
export function offerDeck(l: Lesson, file?: File): void {
  if (isBusy()) return toast('请先结束并保存录音。', 'info');
  pause();
  if (!file) return pick(deckTypes, (f) => offerDeck(l, f));
  task(
    '将课件与课堂对齐',
    async (onProgress, signal) => {
      const deck = await readCourse(file, { onProgress, signal });
      const source = getLesson(l.id);
      const lesson = deckPreview(source, deck);
      return { source, lesson };
    },
    ({ source, lesson }) =>
      sheet('补上课堂课件', <DeckMatch source={source} lesson={lesson} file={file} />, 'l'),
  );
}
function DeckMatch({ source, lesson: l, file }: { source: Lesson; lesson: Lesson; file: File }) {
  const [fixed, set] = useState(new Map<string, number>());
  const [limit, more] = useState(12);
  const [look, preview] = useState(false);
  const rows = timeline(l);
  const timed = !!(l.audio || l.cues.length);
  const sorted = useMemo(() => l.notes.slice().sort((a, b) => a.time - b.time), [l.notes]);
  const matched = rows.filter((row) => row.method === 'text' && row.confidence >= 0.55).length;
  const choices = useMemo(
    () =>
      sorted.slice(0, limit).map((n) => ({
        n,
        auto: pageAt(l, n.time),
        photo: n.ocr?.trim() ? suggestPhoto(l.slides, n.ocr) : null,
      })),
    [sorted, l, limit],
  );
  const choose = (id: string, i: number) =>
    set((old) => {
      const next = new Map(old);
      if (i < 0) next.delete(id);
      else next.set(id, i);
      return next;
    });
  return (
    <Form
      protect
      dirty={fixed.size > 0}
      label="关联到这节课"
      onSubmit={async () => {
        const w = data();
        if (isBusy() || source !== getLesson(l.id)) throw Error('这节课有变化，请重新预览。');
        const item = newAttachment(file, file.name, 'deck');
        await replaceWorkspace(w, addDeck(w, l, item, fixed), new Map([[item.id, file]]), []);
        openLesson(l.id, { page: l.page, time: l.pos });
        toast(
          '已关联 ' + l.slides.length + ' 页课件，原记录已保留。',
          'ok',
          l.audio && !l.cues.length ? { label: '本机转写', fn: () => startASR(getLesson(l.id)) } : undefined,
        );
      }}
    >
      <div className="file-ok">
        <span>
          <Presentation />
        </span>
        <div className="item-text">
          <b className="cut">{file.name}</b>
          <small>
            {l.slides.length} 页 · {l.title}
          </small>
        </div>
      </div>
      <Callout icon={Link}>
        {timed
          ? l.cues.length
            ? '按 ' + l.cues.length + ' 段转写匹配，' + matched + ' 页有较强文字依据，其余页请核对。'
            : '暂按录音时长均分。关联后可在本机转写，进一步匹配页码。'
          : '没有时间轴，笔记默认留在第一页，可逐条指定页码。'}
        <p>
          保留原来的录音、照片和时间点。{source.slides[0].text.trim() ? '原页文字另存为第一页笔记。' : ''}
          固定的记录不再随转写移动。
        </p>
      </Callout>
      <button className="link" type="button" onClick={() => preview(!look)}>
        {look ? '收起对齐预览' : '核对课件页码'}
      </button>
      {look && <CuePreview lesson={l} entries={rows.map((row, i) => ({ row, i, first: row.reason }))} />}
      {!!l.notes.length && (
        <>
          <Section title="核对笔记与照片" count={l.notes.length} />
          <div className="deck-match">
            {choices.map(({ n, auto, photo }) => (
              <div className="box" key={n.id}>
                <label>
                  <b>
                    {timed ? clock(n.time) + ' · ' : ''}
                    {excerpt(n.text, 74)}
                  </b>
                  <select
                    aria-label={'关联页码：' + excerpt(n.text, 38)}
                    value={fixed.get(n.id) ?? -1}
                    onChange={(e) => choose(n.id, +e.target.value)}
                  >
                    <option value={-1}>
                      {timed ? '随时间 · ' : '默认 · '}P{auto + 1} {excerpt(l.slides[auto].title, 20)}
                    </option>
                    {l.slides.length <= 350 &&
                      l.slides.map((s, i) => (
                        <option value={i} key={i}>
                          固定 P{i + 1} · {excerpt(s.title, 28)}
                        </option>
                      ))}
                    {l.slides.length > 350 && fixed.has(n.id) && (
                      <option value={fixed.get(n.id)!}>固定 P{fixed.get(n.id)! + 1}</option>
                    )}
                  </select>
                </label>
                {l.slides.length > 350 && (
                  <Field label="手动指定页码">
                    <input
                      type="number"
                      min={1}
                      max={l.slides.length}
                      onChange={(e) => choose(n.id, +e.target.value - 1)}
                    />
                  </Field>
                )}
                {photo && photo.page !== auto && (
                  <button type="button" className="link" onClick={() => choose(n.id, photo.page)}>
                    按图片文字固定到 P{photo.page + 1} ·{' '}
                    {photo.confidence < 0.55 ? '弱匹配，请核对' : '文字匹配'}
                  </button>
                )}
              </div>
            ))}
            {limit < sorted.length && (
              <Btn small onClick={() => more(limit + 12)}>
                继续核对 · 余 {sorted.length - limit} 条
              </Btn>
            )}
          </div>
        </>
      )}
    </Form>
  );
}
export function newClass(deck?: Deck, file?: File, record = false, suggested?: string) {
  sheet(
    record ? '开始记课' : deck ? '导入课件' : '新建课堂',
    <LessonForm deck={deck} file={file} record={record} suggested={suggested} />,
  );
}
function LessonForm({
  deck,
  file,
  record = false,
  original,
  suggested,
}: {
  deck?: Deck;
  file?: File;
  record?: boolean;
  original?: Lesson;
  suggested?: string;
}) {
  const w = useData();
  const subjects = Array.from(new Map(w.lessons.map((l) => [l.course, l.tone])).entries());
  const initial =
    suggested || original?.course || deck?.title || w.lessons.find((l) => !l.sample)?.course || '';
  const [course, setCourse] = useState(initial);
  const [tone, setTone] = useState<Tone>(
    original?.tone ||
      subjects.find(([name]) => name === initial)?.[1] ||
      colors[w.lessons.length % colors.length],
  );
  const [recording, setRecording] = useState(record);
  const [text, setText] = useState('');
  const draft = useMaterials(deck);
  const combined = !!(draft.plan || draft.error);
  const title =
    original?.title ||
    file?.name.replace(/\.[^\.]+$/, '') ||
    (record ? dateLabel(today()) + ' 课堂笔记' : '');
  const slides = deck?.slides;
  return (
    <Form
      protect
      dirty={combined}
      disabled={!!draft.error && !draft.editing}
      className={deck && file && !record ? 'bundle-form' : ''}
      extra={
        draft.editing ? (
          <Btn tone="quiet" onClick={() => draft.change()}>
            取消校正
          </Btn>
        ) : (
          combined && (
            <span className="item-text">
              <b className="cut" title={file?.name}>
                {file?.name}
              </b>
              <small>共 {draft.materials.audio && draft.materials.caption ? 3 : 2} 个文件 · 一节新课堂</small>
            </span>
          )
        )
      }
      label={
        original
          ? '保存更改'
          : recording
            ? '建课并录音'
            : draft.editing
              ? '更新对齐预览'
              : combined
                ? '确认建课'
                : '进入课堂'
      }
      icon={recording ? Mic : Check}
      onSubmit={async (fd) => {
        if (isBusy()) throw Error('请先结束当前录音。');
        if (draft.editing) {
          draft.apply();
          return false;
        }
        const name = course.trim(),
          title = String(fd.get('title')).trim();
        if (!name || !title) throw Error('请填写课程和本节标题。');
        if (original) {
          update((s) => {
            const l = findLesson(s, original.id);
            Object.assign(l, { course: name, title, tone, updated: Date.now() });
            s.events.forEach((e) => {
              if (e.lesson === l.id) e.course = name;
            });
          });
          toast('课堂信息已更新。');
          return;
        }
        const lines = text
          .split(/^---+\s*$/m)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((p) => ({ title: p.split('\n')[0].replace(/^#+ /, '').slice(0, 140) || title, text: p }));
        if (lines.length > 20000) throw Error('一次最多导入 20,000 页，请按章节拆分。');
        const l = newLesson(name, title, slides || lines, tone, today());
        l.terms = deck?.terms.filter((t) => t.term && t.definition).slice(0, 30000) || [];
        const files = new Map<string, Blob>();
        if (file) {
          const ref = newAttachment(file, file.name, 'deck');
          l.files.push(ref);
          files.set(ref.id, file);
          l.deck = ref.id;
        }
        if (draft.plan) {
          const current = data();
          const staged = includeMaterials(current, l, files, draft.plan);
          draft.setSaving(true);
          try {
            await replaceWorkspace(current, staged.next, staged.files, []);
          } finally {
            draft.setSaving(false);
          }
          openLesson(l.id, { tab: 'audio' });
          return;
        }
        update((s) => {
          s.lessons.unshift(l);
          s.active = l.id;
        }, files);
        await flush();
        openLesson(l);
        if (recording) work(() => startTake(l.id));
      }}
    >
      {deck && file && (
        <div className="file-ok">
          <span>
            <Presentation />
          </span>
          <div className="item-text">
            <b className="cut">{file.name}</b>
            <small>
              已识别 {deck.slides.length} 页 · {deck.terms.length} 个术语 · {sizeOf(file.size)}
            </small>
          </div>
        </div>
      )}
      <Field label="课程">
        <input
          data-focus
          disabled={draft.saving}
          autoComplete="off"
          value={course}
          maxLength={120}
          placeholder="例如 数据库系统"
          onChange={(e) => setCourse(e.target.value)}
          required={!draft.editing}
        />
      </Field>
      {subjects.length > 0 && (
        <div className="actions prompts subject-hints">
          {subjects.slice(0, 6).map(([name, color]) => (
            <button
              type="button"
              key={name}
              disabled={draft.saving}
              onClick={() => {
                setCourse(name);
                setTone(color);
              }}
            >
              {excerpt(name, 13)}
            </button>
          ))}
        </div>
      )}
      <Field label="本节标题">
        <input
          name="title"
          disabled={draft.saving}
          maxLength={200}
          required={!draft.editing}
          defaultValue={title}
          placeholder="例如 第三讲 · 聚合与分组"
        />
      </Field>
      <div className="field" inert={draft.saving}>
        <span>课堂颜色</span>
        {tones(tone, setTone)}
      </div>
      {!original && !deck && !record && (
        <Field label="课件正文（可选）" hint="单独一行 --- 可分页。没有课件也可以记课。">
          <textarea
            rows={4}
            placeholder="粘贴课程内容，第一行作为页标题…"
            value={text}
            maxLength={320000}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
      )}
      {deck && file && !original && !recording && <OptionalMaterials deck={deck} file={file} draft={draft} />}
      {!original && !record && !combined && (
        <Toggle title="进入课堂时开始录音" checked={recording} onChange={setRecording} />
      )}
      {recording && (
        <>
          <Callout tone="peach" icon={Mic}>
            {isAndroid ? '锁屏后会继续录音。' : '录音期间请保持应用开启。'}结束后可在本机转写，音频不会上传。
            <TryMic />
          </Callout>
          <label className="choice-row">
            <input type="checkbox" required />
            <span>我已获得本次录音所需的同意</span>
          </label>
        </>
      )}
    </Form>
  );
}
export function confirmRecord(l: Lesson) {
  if (l.audio || l.notes.length || l.cues.length) {
    return sheet(
      '本课已有记录',
      <div className="stack">
        <p>新开一次课堂，不覆盖已有音频、转写或笔记。</p>
        <Btn tone="accent" icon={Mic} onClick={() => newClass(undefined, undefined, true, l.course)}>
          为这门课新建录音
        </Btn>
        {l.deck && (
          <Btn
            icon={Presentation}
            onClick={() =>
              work(async () => {
                const f = await readFile(l.deck!);
                const copy = new File([f], l.files.find((x) => x.id === l.deck)!.name, { type: f.type });
                newClass({ title: l.title, slides: l.slides, terms: l.terms }, copy, true, l.course);
              })
            }
          >
            沿用这份课件重新录制
          </Btn>
        )}
      </div>,
      's',
    );
  }
  sheet(
    '开始录音',
    <Form
      label="我已获同意，开始录音"
      icon={Mic}
      onSubmit={() => {
        openLesson(l);
        work(() => startTake(l.id));
      }}
    >
      <p>
        从「{l.title}」第 {player().id === l.id ? player().page + 1 : l.page + 1}{' '}
        页开始录音。跳页、回讲、拍照和笔记都会留下时间点，音频仅保存到本机。
      </p>
      <Callout tone="peach">
        录课前请获得在场人员同意。
        {isAndroid ? '录音期间可锁屏，进入系统相机时仍会继续。' : '结束前请不要关闭知隙或让电脑休眠。'}
        <TryMic />
      </Callout>
    </Form>,
    's',
  );
}
export function manageLesson(l: Lesson) {
  sheet('管理课堂', <LessonActions id={l.id} />);
}
function LessonActions({ id }: { id: string }) {
  const l = useData().lessons.find((x) => x.id === id);
  if (!l) return null;
  return (
    <div>
      <Row
        icon={PencilLine}
        title="编辑课堂信息"
        sub={titleOf(l)}
        onClick={() => sheet('编辑课堂', <LessonForm original={l} />)}
      />
      <Row icon={Folder} title="课堂文件" sub={l.files.length + ' 个附件'} onClick={() => filesFor(l)} />
      <Row
        icon={Share2}
        title="分享与接力"
        sub="带走这节课的材料、标记、对话和复习进度"
        onClick={() => shareLesson(l.id)}
      />
      <Row
        icon={Trash2}
        title="删除这节课"
        className="danger-row"
        onClick={() => removeLessons([getLesson(l.id)])}
      />
    </div>
  );
}
export function filesFor(l: Lesson) {
  sheet('课堂文件', <Files id={l.id} />);
}
function reconnect(id: string, ref: Attachment, damaged = false) {
  pick('', (file) => {
    if (file.size !== ref.size) throw Error('大小与原文件不符。请选择原来的「' + ref.name + '」。');
    const l = getLesson(id);
    const checked = checksRecording(l, ref.id);
    confirmAction(
      '重新关联原件？',
      <>
        <p>
          请确认所选的「{file.name}」就是「{ref.name}」的原始文件。
        </p>
        {checked && <p>会先核对录音内容。只有与建卡时完全一致的文件才能关联。</p>}
        {damaged && <p>将替换本机这份异常的文件。如需保留，请先返回下载。</p>}
        <p>不会重置页码、笔记或进度。</p>
      </>,
      async () => {
        if (isBusy()) throw Error('请先保存录音。');
        if (checked && !matchesRecording(l, ref.id, await voiceStamp(file)))
          throw Error('与建卡时的录音内容不符。未更改文件，请选择原件。');
        if (l.deck === ref.id) {
          const desc = await readCourse(file);
          if (desc.slides.length !== l.slides.length) throw Error('页数不符，请确认是同一份课件。');
        }
        if (l.audio === ref.id && Math.abs((await inspectAudio(file)).duration - l.duration) > 1)
          throw Error('音频与原时长不符。');
        const live = getLesson(id);
        if (isBusy() || live.files !== l.files || live.cards !== l.cards || !live.files.includes(ref))
          throw Error('课堂已更新，请重新打开「课堂文件」。');
        change(
          id,
          (x) => {
            const item = x.files.find((f) => f.id === ref.id);
            if (item) item.type = file.type;
          },
          new Map([[ref.id, file]]),
        );
        await flush();
        openLesson(id);
        toast('已重新关联原文件。');
      },
      '确认关联',
      false,
    );
  });
}
function Files({ id }: { id: string }) {
  const l = useData().lessons.find((x) => x.id === id)!;
  const [lost, report] = useState<string[]>([]);
  const [damaged, mark] = useState<string[]>([]);
  const [unchecked, pending] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function verify() {
      const missing: string[] = [];
      const changed: string[] = [];
      const queue = new Map<string, Blob>();
      pending(l.files.filter((f) => checksRecording(l, f.id)).map((f) => f.id));
      for (const f of l.files) {
        if (signal.aborted) return;
        try {
          const blob = await readFile(f.id);
          if (blob.size !== f.size) missing.push(f.id);
          else if (checksRecording(l, f.id)) queue.set(f.id, blob);
        } catch {
          missing.push(f.id);
        }
      }
      if (signal.aborted) return;
      report(missing);
      mark([]);
      pending([...queue.keys()]);
      for (const [key, blob] of queue) {
        if (signal.aborted) return;
        try {
          if (!matchesRecording(l, key, await voiceStamp(blob, signal))) changed.push(key);
        } catch {
          if (signal.aborted) return;
          changed.push(key);
        }
        if (signal.aborted) return;
        mark([...changed]);
        pending((old) => old.filter((k) => k !== key));
      }
    }
    void verify();
    return () => controller.abort();
  }, [l.files, l.cards]);
  return (
    <div className="stack">
      <SaveIssue onExport={() => shareLesson()} />
      <div className="between">
        <Badge tone={l.tone}>{l.course}</Badge>
        <Btn small icon={Paperclip} onClick={() => pick('', (f) => addReference(id, f))}>
          添加附件
        </Btn>
      </div>
      <div>
        {!l.files.length ? (
          <Empty title="还没有原始文件" detail="这里保存导入的原件、录音和课堂照片。" icon={Folder} />
        ) : (
          l.files.map((f) => (
            <div className="row file-row" key={f.id}>
              {damaged.includes(f.id) ? (
                <>
                  <Row
                    icon={Link}
                    title={<span className="cut">{f.name}</span>}
                    sub={<span className="bad">录音核对未通过 · 重新关联原件</span>}
                    onClick={() => reconnect(id, f, true)}
                  />
                  <IconBtn
                    icon={Download}
                    label="下载本机文件"
                    onClick={() => work(async () => saveAs(f.name, await readFile(f.id)))}
                  />
                </>
              ) : lost.includes(f.id) ? (
                <Row
                  icon={Link}
                  title={<span className="cut">{f.name}</span>}
                  sub={<span className="bad">原件缺失 · 重新关联 {sizeOf(f.size)}</span>}
                  onClick={() => reconnect(id, f)}
                />
              ) : (
                <Row
                  icon={
                    f.kind === 'audio'
                      ? FileAudio
                      : f.kind === 'photo' || f.kind === 'ink'
                        ? Image
                        : f.kind === 'deck'
                          ? Presentation
                          : FileText
                  }
                  title={<span className="cut">{f.name}</span>}
                  sub={
                    sizeOf(f.size) +
                    ' · ' +
                    (unchecked.includes(f.id)
                      ? '正在核对原声卡…'
                      : l.audio === f.id
                        ? '当前录音'
                        : l.deck === f.id
                          ? '当前课件'
                          : '本机文件')
                  }
                  side={<Download size={17} />}
                  onClick={() => work(async () => saveAs(f.name, await readFile(f.id)))}
                />
              )}
              {(f.kind === 'file' || f.kind === 'caption' || (f.kind === 'audio' && f.id !== l.audio)) && (
                <IconBtn
                  icon={Trash2}
                  label="移除附件"
                  onClick={() =>
                    confirmAction(
                      '移除文件？',
                      l.cards.some((c) => c.voice?.audio === f.id)
                        ? '有 ' +
                            l.cards.filter((c) => c.voice?.audio === f.id).length +
                            ' 张原声卡使用这份录音。移除后这些卡将无法回听，问题、卡背和复习记录会保留。'
                        : '不会删除笔记或已采用的文字。',
                      () =>
                        change(
                          id,
                          (x) => {
                            removeAttachment(x, f.id);
                          },
                          new Map(),
                          [f.id],
                        ),
                    )
                  }
                />
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
export function addReference(id: string, file: File) {
  const info = newAttachment(file, file.name, 'file');
  change(id, (x) => x.files.push(info), new Map([[info.id, file]]));
  // The vault already reports failed saves and provides its own retry action.
  void flush().then(
    () => toast('已存入课堂文件。'),
    () => {},
  );
}
export function attach(l: Lesson) {
  pause();
  sheet('关联课堂资料', <AttachmentActions id={l.id} />);
}
function AttachmentActions({ id }: { id: string }) {
  const l = useData().lessons.find((x) => x.id === id);
  if (!l) return null;
  return (
    <div>
      <SaveIssue onExport={() => shareLesson()} />
      {canAddDeck(l) && (
        <Row
          icon={Presentation}
          title="补上课堂课件"
          sub="保留已有录音、笔记与照片，按原时刻对齐"
          onClick={() => offerDeck(l)}
        />
      )}
      <Row
        icon={AudioLines}
        title="关联录音"
        sub="M4A、WAV、MP3 或 WebM"
        onClick={() => pick(audioTypes, (f) => importAudio(l.id, f))}
      />
      {l.audio && (
        <Row
          icon={Sparkles}
          title="本机语音转写"
          sub="使用课件词条辅助识别普通话"
          onClick={() => startASR(l)}
        />
      )}
      <Row
        icon={FileText}
        title="导入带时间的字幕"
        sub="SRT、VTT 或含 [00:23] 的 TXT"
        onClick={() => pick(cueTypes, (f) => importCues(l.id, f))}
      />
      <Row icon={Camera} title="添加照片" sub="按当前时刻定位，可识别图中文字" onClick={() => photoNote(l)} />
      <Row
        icon={Paperclip}
        title="添加参考文件"
        sub="保留原件供以后取用"
        onClick={() => pick('', (f) => addReference(l.id, f))}
      />
      <Row icon={Folder} title="课堂文件" sub={l.files.length + ' 个附件'} onClick={() => filesFor(l)} />
    </div>
  );
}
export function importAudio(id: string, file: File) {
  if (isBusy()) throw Error('请先保存录音。');
  task(
    '正在读取录音',
    (progress, signal) => inspectAudio(file, progress, signal),
    (wave) => {
      const l = getLesson(id);
      sheet(
        '确认关联音频',
        <Form
          label="关联录音"
          icon={AudioLines}
          onSubmit={async () => {
            await attachTrack(id, file, file.name, wave);
            openLesson(id, { time: 0 });
            toast('录音已就绪', 'ok', { label: '本机转写', fn: () => startASR(getLesson(id)) });
          }}
        >
          <div className="file-ok">
            <span>
              <FileAudio />
            </span>
            <div className="item-text">
              <b className="cut">{file.name}</b>
              <small>
                {clock(wave.duration)} · {sizeOf(file.size)}
              </small>
            </div>
          </div>
          <p>
            关联到「{l.title}」。更换音轨会重置手动页码锚点，笔记按原来的时间保留。
            {l.audio ? '旧音轨仍可在课堂文件中找到。' : ''}
            {l.audio && l.cards.some((c) => c.voice?.audio === l.audio) && '已保存的原声卡仍将播放旧音轨。'}
          </p>
        </Form>,
      );
    },
  );
}
export function importCues(id: string, file: File) {
  task(
    '读取课堂字幕',
    async () => lecture.readTranscript(file),
    (cues) =>
      confirmCues(
        id,
        cues.map((c) => ({ ...c, origin: 'import' })),
        file,
      ),
  );
}
export function startASR(l: Lesson) {
  pause();
  sheet(
    '本机语音转写',
    <Form
      label="开始转写"
      icon={AudioLines}
      onSubmit={() => {
        stopIndex();
        task(
          '正在识别普通话',
          async (onProgress, signal) => {
            const source = recordingSource(l, signal);
            const hints = [...l.terms.map((t) => t.term), ...l.slides.map((s) => s.title + ' ' + s.text)];
            const cues = await transcribe(await source, { onProgress, signal, hints });
            if (!cues.length) throw Error('没有识别到语句。请检查录音是否有清晰的普通话讲解。');
            return cues;
          },
          (cues) =>
            confirmCues(
              l.id,
              cues.map((c) => ({ ...c, origin: 'asr' as const })),
            ),
        );
      }}
    >
      <p>
        {l.title} · {clock(l.duration)}。音频只在设备上处理。识别期间请保持知隙打开。
      </p>
      <Callout tone="jade" icon={ScanText}>
        会参照本课术语和课件文字辅助识别。英文、数字和嘈杂环境中的语句可能听错，采纳前可先预览。
      </Callout>
      {l.cues.length > 0 && <p className="sub">已有 {l.cues.length} 段转写，仅在你确认后替换。</p>}
    </Form>,
  );
}
export function confirmCues(id: string, cues: Cue[], file?: File) {
  const l = getLesson(id);
  const cleaned = normalizeCues(cues, l.audio ? l.duration : undefined);
  const old = cleaned.at(-1)!;
  const duration = l.audio
    ? l.duration
    : Math.max(
        old.end,
        old.start + 1,
        l.notes.reduce((t, n) => Math.max(t, n.time + 1), 0),
        ...Object.values(l.anchors).map((t) => t + 2),
      );
  if (duration > 604800 || cleaned.length > 100000) throw Error('转写超出可用范围，请拆分为多节课堂。');
  const candidate = { ...l, cues: cleaned, duration };
  const rows = timeline(candidate);
  const match = rows.filter((r) => r.method === 'text' && r.confidence >= 0.55).length;
  const fixed = rows.filter((r) => r.method === 'manual').length;
  let cursor = 0;
  const preview = chronology(candidate).map((row) => {
    while (cursor < cleaned.length && cleaned[cursor].start < row.start) cursor++;
    return {
      row,
      i: row.page,
      first: cleaned[cursor]?.start < row.end ? cleaned[cursor].text : '此页起点附近没有可用语句。',
    };
  });
  sheet(
    '核对转写与页码',
    <Form
      label="采用这版对齐"
      onSubmit={async () => {
        const desc = file ? newAttachment(file, file.name, 'caption') : null;
        change(
          id,
          (x) => {
            x.cues = cleaned;
            x.duration = duration;
            x.pos = Math.min(duration, x.pos);
            x.page = pageAt(candidate, x.pos);
            if (desc) x.files.push(desc);
          },
          desc && file ? new Map([[desc.id, file]]) : undefined,
        );
        await flush();
        if (player().id === id) seek(getLesson(id).pos);
        openLesson(id, { tab: 'audio' });
        toast('已关联 ' + cleaned.length + ' 段，可逐句校对。');
      }}
    >
      <Callout icon={Check}>
        {cleaned.length} 段文字 ·{' '}
        {l.projection
          ? '保留 ' + preview.length + ' 段实际翻页，涉及 ' + fixed + ' 页'
          : [
              fixed && fixed + ' 页已固定',
              match && match + ' 页文字匹配',
              rows.length > match + fixed && rows.length - match - fixed + ' 页需复核',
            ]
              .filter(Boolean)
              .join(' · ')}
        。{l.cues.length ? '采纳会替换当前转写。' : ''}
      </Callout>
      <CuePreview lesson={l} entries={preview} />
    </Form>,
    'l',
  );
}
function CuePreview({
  lesson,
  entries,
}: {
  lesson: Lesson;
  entries: { row: ReturnType<typeof timeline>[number]; i: number; first: string }[];
}) {
  const [limit, more] = useState(40);
  return (
    <div className="choices-scroll preview-cues">
      {entries.slice(0, limit).map(({ row, i, first }, k) => (
        <div key={k}>
          <b>
            P{i + 1}　{lesson.slides[i].title}
          </b>
          <small>
            {clock(row.start)} · {originLabel(row)}
          </small>
          <p>{excerpt(first, 350)}</p>
        </div>
      ))}
      {limit < entries.length && (
        <Btn onClick={() => more(limit + 40)} small>
          继续核对 · 还有 {entries.length - limit} 页
        </Btn>
      )}
    </div>
  );
}
