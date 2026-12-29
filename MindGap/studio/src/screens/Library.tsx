import { useMemo, useDeferredValue, useState } from 'react';
import {
  ArrowUpRight,
  AudioLines,
  ChevronDown,
  ChevronRight,
  File,
  Folder,
  FolderOpen,
  Image as Picture,
  LibraryBig,
  Mic,
  MoreHorizontal,
  NotebookPen,
  Paperclip,
  Pin,
  PinOff,
  Plus,
  Search,
  Star,
  Upload,
} from 'lucide-react';
import { useData, data, change } from '../core/vault.ts';
import { courseLabel, titleOf, type Lesson } from '../core/model.ts';
import { openLesson } from '../core/open.ts';
import { close, sheet, toast } from '../core/navigation.ts';
import { sizeOf, clock, dateLabel, relativeDay } from '../core/time.ts';
import { Btn, Empty, Row, CourseIcon, IconBtn, PageHeader, Segments } from '../ui/common.tsx';
import { onDemand } from '../ui/onDemand.tsx';
import { allNotes, showNote, NoteItem } from '../ui/Notes.tsx';
import { filesFor, manageLesson, importCourse, newClass, quickStart } from '../ui/Resources.tsx';
import '../styles/list-page.css';
import '../styles/library.css';

const Lookup = onDemand(() => import('../lookup/Lookup.tsx'));

export function findInLibrary(initial = '') {
  sheet('搜索全部资料', <Lookup initial={initial} />, 'l');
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
