import { useMemo, useDeferredValue, useState } from 'react';
import {
  ArrowUpRight,
  AudioLines,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  File,
  Folder,
  FolderOpen,
  Image as Picture,
  LibraryBig,
  MessageCircle,
  Mic,
  MoreHorizontal,
  NotebookPen,
  Paperclip,
  Pin,
  PinOff,
  Plus,
  Search,
  Sparkles,
  Star,
  Upload,
} from 'lucide-react';
import { useData, data, change } from '../core/vault.ts';
import { courseLabel, titleOf, type Lesson, type Source } from '../core/model.ts';
import { openLesson } from '../core/open.ts';
import { close, work, sheet, toast } from '../core/navigation.ts';
import { sizeOf, excerpt, clock, dateLabel, relativeDay } from '../core/time.ts';
import { findEvidence, literalRefs } from '../intelligence/retrieval.ts';
import { eventInfo } from './Planner.tsx';
import {
  Btn,
  Callout,
  Empty,
  Row,
  CourseIcon,
  IconBtn,
  Section,
  PageHeader,
  Segments,
  More,
} from '../ui/common.tsx';
import { explore } from '../ui/Rich.tsx';
import { Comparison, Held, SearchHit } from '../compare/Comparison.tsx';
import { include, type Selection } from '../compare/excerpts.ts';
import { showTurn } from '../ui/Chat.tsx';
import { allNotes, showNote, NoteItem } from '../ui/Notes.tsx';
import { filesFor, manageLesson, importCourse, newClass, quickStart } from '../ui/Resources.tsx';
import '../styles/list-page.css';
import '../styles/library.css';

export function findInLibrary(initial = '') {
  sheet('搜索全部资料', <Lookup initial={initial} />, 'l');
}
function Lookup({ initial }: { initial: string }) {
  const w = useData();
  const [text, setText] = useState(initial),
    query = useDeferredValue(text).trim().toLowerCase();
  const [smart, setSmart] = useState<{ q: string; list: Source[]; warning?: string }>();
  const [busy, setBusy] = useState(false);
  const [selected, choose] = useState<Selection>([]);
  const literal = useMemo(() => literalRefs(w.lessons, query, 35), [query, w.lessons]);
  const [left, right] = selected;
  if (left && right)
    return (
      <Comparison
        pair={[left, right]}
        clear={() => choose([])}
        replace={(index) => choose(index ? [left] : [undefined, right])}
      />
    );
  const held = left ?? right;
  const result = (s: Source, i: number) => (
    <SearchHit key={i} source={s} held={held} choose={(next) => choose((pair) => include(pair, next))} />
  );
  const matches = (s: string) => s.toLowerCase().includes(query);
  const lessons = query
    ? w.lessons.filter((l) => matches(titleOf(l)) || l.files.some((f) => matches(f.name))).slice(0, 8)
    : w.lessons
        .slice()
        .sort((a, b) => b.updated - a.updated)
        .slice(0, 4);
  const chat = query
    ? w.lessons
        .flatMap((l) =>
          l.history.filter((h) => matches(h.question) || matches(h.answer)).map((h) => ({ l, h })),
        )
        .slice(0, 8)
    : [];
  const terms = query
    ? w.lessons
        .flatMap((l) =>
          l.terms.filter((t) => matches(t.term) || matches(t.definition)).map((t) => ({ l, t })),
        )
        .slice(0, 8)
    : [];
  const events = query
    ? w.events.filter((e) => matches([e.title, e.location, e.detail, e.course].join(' '))).slice(0, 8)
    : [];
  const enabled = smart?.q === query;
  async function lookup() {
    const q = text.trim().toLowerCase();
    if (!q || busy) return;
    setBusy(true);
    try {
      const answer = await findEvidence(w.lessons, q, undefined, 8);
      setSmart({ q, list: answer.matched ? answer.choices : [], warning: answer.warning });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack lookup">
      <div className="lookup-query">
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            work(lookup);
          }}
        >
          <div className="input-search grow">
            <Search size={18} />
            <input
              type="search"
              data-focus
              autoFocus
              maxLength={500}
              value={text}
              placeholder="搜课件、录音转写、笔记、问答和日程…"
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <Btn
            icon={Sparkles}
            tone="accent"
            type="submit"
            disabled={!text.trim() || !w.lessons.length}
            spin={busy}
          >
            语义搜索
          </Btn>
        </form>
        {held && <Held pick={held} clear={() => choose([])} />}
      </div>
      {enabled && (
        <div>
          <Section title="意思相近的课堂片段" icon={Sparkles}>
            <More onClick={() => setSmart(undefined)}>按原文查找</More>
          </Section>
          {smart.warning && <Callout tone="peach">{smart.warning}</Callout>}
          {smart.list.map(result)}
          {!smart.list.length && <p className="sub">现有资料里没找到足够相关的片段。换一个说法试试？</p>}
        </div>
      )}
      {lessons.length > 0 && (
        <div>
          <Section title={query ? '课堂与文件' : '最近的课堂'} />
          {lessons.map((l) => (
            <Row
              lead={<CourseIcon lesson={l} />}
              key={l.id}
              title={l.title}
              sub={(courseLabel(l) || dateLabel(l.date)) + ' · ' + l.slides.length + ' 页'}
              onClick={() => openLesson(l)}
            />
          ))}
        </div>
      )}
      {!query && w.lessons.length > 0 && (
        <Callout icon={Sparkles}>
          输入关键词可直接定位原文。想找一个说法不同的概念？用「语义搜索」在这台设备上比对课堂片段。
        </Callout>
      )}
      {chat.length > 0 && (
        <div>
          <Section title="相关提问" />
          {chat.map(({ l, h }) => (
            <Row
              key={h.id}
              icon={MessageCircle}
              title={<span className="cut">{h.question}</span>}
              sub={
                <span className="cut">
                  {l.title} · {excerpt(h.answer, 65)}
                </span>
              }
              onClick={() => showTurn(l, h.id)}
            />
          ))}
        </div>
      )}
      {events.length > 0 && (
        <div>
          <Section title="日程" />
          {events.map((e) => (
            <Row
              key={e.id}
              icon={CalendarDays}
              title={e.title}
              sub={dateLabel(e.date) + ' ' + e.time + ' · ' + e.location}
              onClick={() => eventInfo(e.id)}
            />
          ))}
        </div>
      )}
      {terms.length > 0 && (
        <div>
          <Section title="术语" />
          {terms.map(({ l, t }, i) => (
            <Row
              icon={BookOpen}
              key={i}
              title={t.term}
              sub={<span className="cut">{l.title + ' · ' + t.definition}</span>}
              onClick={() =>
                explore(
                  l,
                  Math.max(
                    0,
                    l.slides.findIndex((s) => s.text.includes(t.term)),
                  ),
                  t.term,
                )
              }
            />
          ))}
        </div>
      )}
      {literal.length > 0 && (
        <div>
          <Section title="课堂原文" count={literal.length} />
          {literal.map(result)}
        </div>
      )}
      {!enabled &&
        query &&
        !literal.length &&
        !chat.length &&
        !events.length &&
        !lessons.length &&
        !terms.length && (
          <Empty title="没有完全匹配的结果" icon={Search} detail="试试上方的语义搜索，或减少关键词。" />
        )}
      {!w.lessons.length && !w.events.length && (
        <Empty icon={FolderOpen} title="暂无资料">
          <Btn onClick={() => importCourse()}>导入课件</Btn>
        </Empty>
      )}
    </div>
  );
}
export function selectLesson(title: string, action: (lesson: Lesson) => void) {
  const ls = data().lessons;
  if (!ls.length) return toast('先导入课件或新建课堂。', 'info', { label: '开始', fn: quickStart });
  sheet(
    title,
    <>
      {ls.map((l) => (
        <Row
          lead={<CourseIcon lesson={l} />}
          title={l.title}
          sub={(courseLabel(l) || dateLabel(l.date)) + (l.sample ? ' · 示例' : '')}
          key={l.id}
          onClick={() => action(l)}
        />
      ))}
    </>,
  );
}
export function LectureRow({ l, compact = false }: { l: Lesson; compact?: boolean }) {
  const context = courseLabel(l) || (compact ? relativeDay(l.date) : '');
  return (
    <div className={'lecture-row' + (compact ? ' short' : '')}>
      <button className="resume-row grow" title={l.title} onClick={() => openLesson(l)}>
        <CourseIcon lesson={l} size={compact ? 42 : 48} />
        <span className="item-text">
          <b className="cut">{l.title}</b>
          <small className="cut">
            {context && (
              <span>
                {context}
                <span className="meta-separator"> · </span>
              </span>
            )}
            <span>
              {!compact && l.page > 0
                ? '读到 P' + (l.page + 1) + ' / ' + l.slides.length
                : l.slides.length + ' 页'}
              {l.audio ? ' · ' + clock(l.duration) : ''}
              {l.sample ? ' · 示例' : ''}
            </span>
          </small>
        </span>
      </button>
      {!compact && (
        <>
          <button className="asset-stat" title="查看这堂课的所有笔记" onClick={() => allNotes(l)}>
            <NotebookPen size={16} />
            {l.notes.length || '—'} 笔记
          </button>
          <button className="asset-stat" title="查看附件" onClick={() => filesFor(l)}>
            <Paperclip size={16} />
            {l.files.length || '—'} 附件
          </button>
          <span className="date-stat">{relativeDay(l.date)}</span>
          <IconBtn
            label={l.pinned ? '取消置顶' : '置顶这节课'}
            className={l.pinned ? 'brand-ink' : ''}
            icon={l.pinned ? PinOff : Pin}
            size={17}
            onClick={() => {
              change(l.id, (x) => {
                x.pinned = !x.pinned;
              });
              toast(l.pinned ? '已取消置顶' : '课堂已置顶');
            }}
          />
        </>
      )}
      {compact ? (
        <IconBtn label={'进入' + l.title} size={17} icon={ChevronRight} onClick={() => openLesson(l)} />
      ) : (
        <IconBtn label={'管理' + l.title} icon={MoreHorizontal} onClick={() => manageLesson(l)} />
      )}
    </div>
  );
}
function foldersOf(lessons: Lesson[]) {
  const folders = new Map<string, { tone: Lesson['tone']; count: number }>();
  for (const l of lessons) {
    const folder = folders.get(l.course);
    if (folder) folder.count++;
    else folders.set(l.course, { tone: l.tone, count: 1 });
  }
  return folders;
}
function Folders({
  folders,
  total,
  subject,
  filter,
  picker = false,
}: {
  folders: ReturnType<typeof foldersOf>;
  total: number;
  subject: string;
  filter: (course: string) => void;
  picker?: boolean;
}) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const courses = [...folders.keys()].filter((c) => c && c.toLowerCase().includes(term));
  return (
    <div className={picker ? 'folder-list course-picker' : 'folder-list'}>
      {picker && folders.size > 6 && (
        <div className="input-search">
          <Search size={17} />
          <input
            type="search"
            placeholder="查找课程"
            aria-label="查找课程"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      {[...(term ? [] : ['']), ...courses].map((c) => {
        const folder = c ? folders.get(c) : undefined;
        return (
          <button
            type="button"
            key={c}
            aria-pressed={subject === c}
            className={'tone-' + (folder?.tone || 'iris')}
            onClick={() => {
              filter(c);
              if (picker) close();
            }}
          >
            {folder ? <Folder size={18} /> : <LibraryBig size={18} />}
            <span className="cut grow">{c || '全部课程'}</span>
            <small>{folder?.count ?? total}</small>
          </button>
        );
      })}
      {term && !courses.length && <p className="sub">没有匹配的课程</p>}
      <button
        type="button"
        className="new-folder"
        onClick={() => {
          if (picker) close();
          newClass();
        }}
      >
        <Plus size={17} />
        新建课程
      </button>
    </div>
  );
}
export default function Library() {
  const w = useData();
  const [selected, filter] = useState('');
  const [view, setView] = useState<'课堂' | '笔记' | '收藏' | '附件'>('课堂');
  const [query, type] = useState('');
  const terms = useDeferredValue(query).toLowerCase().trim(),
    accept = (s: string) => !terms || s.toLowerCase().includes(terms);
  const folders = useMemo(() => foldersOf(w.lessons), [w.lessons]);
  const subject = folders.has(selected) ? selected : '';
  const folderProps = { folders, subject, filter, total: w.lessons.length };
  const list = w.lessons
    .filter((l) => !subject || l.course === subject)
    .sort((a, b) => +b.pinned - +a.pinned || b.updated - a.updated);
  const lessons = list.filter((l) => accept(titleOf(l)) || l.files.some((f) => accept(f.name)));
  const notes =
    view === '笔记' || view === '收藏'
      ? list
          .flatMap((l) =>
            l.notes
              .filter(
                (n) => (view === '笔记' || n.star) && accept([l.course, l.title, n.text, n.ocr].join(' ')),
              )
              .map((n) => ({ l, n })),
          )
          .sort((a, b) => b.n.updated - a.n.updated)
      : [];
  const files =
    view === '附件'
      ? list.flatMap((l) => l.files.filter((f) => accept(f.name + ' ' + titleOf(l))).map((f) => ({ l, f })))
      : [];
  const [count, display] = useState(42);
  const total = view === '课堂' ? lessons.length : view === '附件' ? files.length : notes.length;
  return (
    <div className="page list-page library-page">
      <PageHeader
        title="课程资料"
        sub={
          !!w.lessons.length &&
          folders.size +
            ' 门课程 · ' +
            w.lessons.length +
            ' 节课 · ' +
            w.lessons.reduce((n, l) => n + l.notes.length, 0) +
            ' 条笔记'
        }
      >
        <Btn aria-label="新建课堂" icon={Plus} onClick={() => newClass(undefined, undefined, false, subject)}>
          <span>
            新建<span className="lecture-label">课堂</span>
          </span>
        </Btn>
        <Btn icon={Upload} tone="accent" onClick={() => importCourse()}>
          导入课件
        </Btn>
      </PageHeader>
      {w.lessons.length ? (
        <div className="lib-columns">
          <Folders {...folderProps} />
          <section className="surface pad">
            <div className="lib-tools">
              <Segments
                className="list-tabs"
                label="按类型查看"
                options={['课堂', '笔记', '收藏', '附件']}
                value={view}
                onChange={setView}
              />
              <div className="input-search">
                <button
                  type="button"
                  className="choose-folder"
                  aria-haspopup="dialog"
                  onClick={() => sheet('筛选课程', <Folders {...folderProps} picker />)}
                >
                  <span>{subject || '全部课程'}</span>
                  <ChevronDown size={16} />
                </button>
                <Search size={16} />
                <input
                  aria-label="筛选列表"
                  type="search"
                  placeholder={'筛选' + view}
                  value={query}
                  onChange={(e) => type(e.target.value)}
                />
              </div>
            </div>
            {view === '课堂' && lessons.slice(0, count).map((l) => <LectureRow key={l.id} l={l} />)}
            {(view === '笔记' || view === '收藏') &&
              notes.slice(0, count).map(({ n, l }) => (
                <div className="lib-note" key={n.id}>
                  <button className="link" onClick={() => openLesson(l)}>
                    <span>{titleOf(l)}</span>
                    <ArrowUpRight size={14} />
                  </button>
                  <NoteItem l={l} n={n} context />
                </div>
              ))}
            {view === '附件' &&
              files.slice(0, count).map(({ l, f }) => (
                <Row
                  key={f.id}
                  icon={
                    f.kind === 'photo' || f.kind === 'ink' ? Picture : f.kind === 'audio' ? AudioLines : File
                  }
                  title={<span className="cut">{f.name}</span>}
                  sub={l.title + ' · ' + sizeOf(f.size)}
                  onClick={() => {
                    const n = l.notes.find((n) => n.file === f.id);
                    if (n) showNote(l, n.id);
                    else filesFor(l);
                  }}
                />
              ))}
            {total > count && (
              <Btn tone="quiet" onClick={() => display(count + 50)}>
                继续查看（还有 {total - count} 条）
              </Btn>
            )}
            {!total && (
              <Empty
                title={terms ? '未找到匹配内容' : '还没有' + view}
                detail={view === '收藏' ? '在笔记中点亮收藏，即可在这里取用。' : undefined}
                icon={view === '收藏' ? Star : FolderOpen}
              >
                {terms ? (
                  <Btn onClick={() => findInLibrary(query)}>搜索全部资料</Btn>
                ) : lessons.length > 0 ? (
                  <Btn onClick={() => (view === '附件' ? filesFor(lessons[0]) : openLesson(lessons[0]))}>
                    {view === '附件' ? '添加附件' : '前往课堂'}
                  </Btn>
                ) : (
                  <Btn onClick={() => filter('')}>全部课程</Btn>
                )}
              </Empty>
            )}
          </section>
        </div>
      ) : (
        <section className="surface pad">
          <Empty
            title="从第一节课开始"
            detail="导入 PDF、PPTX、LectureLens 课件或文本文档。没有课件也可以录课。"
            icon={FolderOpen}
          >
            <Btn icon={Mic} tone="soft" onClick={quickStart}>
              开始记课
            </Btn>
          </Empty>
        </section>
      )}
    </div>
  );
}
