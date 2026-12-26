import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeft,
  ArrowUpRight,
  AudioLines,
  BookOpen,
  Check,
  ChevronRight,
  CircleHelp,
  Download,
  FileInput,
  FolderOpen,
  Layers3,
  ListChecks,
  LockKeyhole,
  MessageCircle,
  MonitorSmartphone,
  Plus,
  Printer,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  blank,
  bookSchema,
  devices,
  levels,
  limit,
  recordSchema,
  seconds,
  serial,
  summarize,
  tools,
  type Book,
  type RecordItem,
  type Tool,
} from './protocol.ts';
import { Debrief, Review, Run } from './Run.tsx';
import './record.css';

declare const __RELEASE__: string;
declare const __LOGO__: string;
const release = __RELEASE__;

function Guide({ start, allowed }: { start: (r: boolean) => void; allowed: boolean }) {
  return (
    <main className="guide">
      <section className="cover">
        <div>
          <p className="eyebrow">
            <MonitorSmartphone />
            记录员用 · 约 5 分钟 / 人
          </p>
          <h1>
            找回老师的原话，
            <br />
            <em>换个例子还会算吗？</em>
          </h1>
          <p className="lead">用同一节数据库短课，分别看两件事：学生能否找到依据，收起资料后能否独立作答。</p>
          <div className="actions">
            <button className="primary" onClick={() => start(false)} disabled={!allowed}>
              <Plus /> 记录一位同学
            </button>
            <button className="outline" onClick={() => start(true)}>
              先演练一轮 <ChevronRight />
            </button>
          </div>
          <p className="fine">
            {allowed
              ? '演练不计入结果。正式试用前请先征得同意。'
              : '请先在「试用结果」导出并清空已有记录，再开始新的一组。'}
          </p>
        </div>
        <figure className="route">
          <div className="route-head">
            <span>聚合与分组</span>
            <small>5 页 · 合成录音 01:15</small>
          </div>
          <ol>
            <li>
              <span className="node">
                <AudioLines />
              </span>
              <div>
                <b>找到课件和原声</b>
                <p>两处分别记时</p>
              </div>
              <time>02:00</time>
            </li>
            <li>
              <span className="node">
                <Layers3 />
              </span>
              <div>
                <b>收起资料，换题</b>
                <p>只记录第一次回答</p>
              </div>
              <time>01:00</time>
            </li>
            <li>
              <span className="node">
                <MessageCircle />
              </span>
              <div>
                <b>听完反馈再讲答案</b>
                <p>保留没找到、没答出的经历</p>
              </div>
            </li>
          </ol>
        </figure>
      </section>
      <section className="prep">
        <h2>开始前，分开两块屏幕</h2>
        <div className="columns">
          <div>
            <h3>
              <ListChecks /> 记录员留在这页
            </h3>
            <p>
              把判据留给自己看。每位同学只试一种工具。按使用入口和是否学过 SQL
              分组，组内依次安排知隙、阅读器、阅读器、知隙，循环使用。
            </p>
            <details>
              <summary>怎么保证两种工具起点一致？</summary>
              <p>
                用同一台学习设备、相同的声音环境和熟悉时间。每轮准备好第 1 页、00:00
                暂停。知隙按默认画像，不启用额外模型或展示历史笔记。只比较材料准备好以后的查找和换题。
              </p>
            </details>
          </div>
          <div>
            <h3>
              <BookOpen /> 同学用另一台设备
            </h3>
            <p>
              解压试用包。知隙组用全新测试库，导入「课堂材料」里的课件、录音和字幕。阅读器组使用相同内容，可以搜索、点字幕和拖动录音。
            </p>
            <a className="link" href="./同材阅读器.html" target="_blank" rel="noopener noreferrer">
              打开同材阅读器 <ArrowUpRight />
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}

type Stats = ReturnType<typeof summarize>;
function Comparison({ rows }: { rows: RecordItem[] }) {
  const [device, useDevice] = useState('');
  const [level, useLevel] = useState('');
  const group = rows.filter((r) => (!device || device === r.device) && (!level || level === r.level));
  const groupStats = (t: Tool) => summarize(group.filter((r) => r.tool === t));
  const app = groupStats('mindgap'),
    reference = groupStats('reader');
  const metrics: [string, (s: Stats) => string][] = [
    ['独立找全两处', (s) => s.found + ' / ' + s.n],
    ['用时中位数', (s) => seconds(s.median)],
    ['独立答对三项', (s) => s.transferred + ' / ' + s.n],
    ['两项都做到', (s) => s.both + ' / ' + s.n],
    ['查找获帮助', (s) => s.searchHelp + ' 人'],
    ['换题获帮助', (s) => s.quizHelp + ' 人'],
    ['换题未答全', (s) => String(s.incomplete)],
    ['异常记录', (s) => String(s.issues)],
  ];
  return (
    <section className="results">
      <div className="results-head">
        <h2>两种工具的首轮表现</h2>
        <div className="selectors">
          <select aria-label="按入口筛选" value={device} onChange={(e) => useDevice(e.target.value)}>
            <option value="">全部入口</option>
            {devices.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <select aria-label="按经验筛选" value={level} onChange={(e) => useLevel(e.target.value)}>
            <option value="">全部经验</option>
            {levels.map((d) => (
              <option key={d} value={d}>
                {d} SQL 计数
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="caption">
        当前：{device || '全部入口'} · {level ? level + ' SQL 计数' : '全部经验'} · 共 {group.length} 人
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">观察项</th>
            <th scope="col">
              知隙<small>{app.n} 人</small>
            </th>
            <th scope="col">
              同材阅读器<small>{reference.n} 人</small>
            </th>
          </tr>
        </thead>
        <tbody>
          {metrics.map(([name, read]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{app.n ? read(app) : '—'}</td>
              <td>{reference.n ? read(reference) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="notes">
        {(!app.n || !reference.n) && <p className="warning">两侧都需要记录才能对照。“—”表示没有可用数据。</p>}
        <p>
          查找限 120 秒，要指出第 3 页并播出解释原话。换题限 60
          秒，收起资料后看首答。两段独立判定：有额外帮助或出现异常的环节不算独立成功，仍计入分母。
        </p>
        <p>
          中位数只用独立找全者的用时，取第二处核对的时间；请和成功人数一起看。未答全指有空格，帮助和异常可重叠。
        </p>
        <p>
          本表是同一段合成教材的现场观察。分组按顺序安排，未随机分配。换题是即时应用，不代表长期成绩变化。
        </p>
      </div>
    </section>
  );
}

function History({
  book,
  remove,
  restore,
  download,
  dirty,
}: {
  book: Book;
  remove: (n?: number) => void;
  restore: () => void;
  download: () => void;
  dirty: boolean;
}) {
  const rows = book.records;
  return (
    <main className="history">
      <div className="bar">
        <div>
          <div className="eyebrow">聚合与分组 · 知隙 {book.version}</div>
          <h1>
            试用结果 <small>{rows.length} 人</small>
          </h1>
        </div>
        {!!rows.length && (
          <div className="actions">
            <button className="outline" onClick={() => window.print()}>
              <Printer /> 打印对照表
            </button>
            <button className="primary" onClick={download}>
              <Download /> 导出完整记录
            </button>
          </div>
        )}
      </div>
      {!rows.length ? (
        <div className="empty">
          <FolderOpen size={44} />
          <h2>还没有正式记录</h2>
          <p>演练不记入结果。已有记录文件可以在这里打开。</p>
          <button className="outline" onClick={restore}>
            <FileInput /> 打开记录文件
          </button>
        </div>
      ) : (
        <>
          <p className="caption noprint">
            {dirty ? '有尚未导出的记录。' : '记录只在当前页面和你自己保存的文件中。'}导出 JSON
            含全部文字与首答，打印只含当前筛选的对照表。
          </p>
          {book.version !== release && (
            <p className="warning noprint">
              这是 {book.version} 的数据。为避免混入其他版本，当前只供回看与导出。
            </p>
          )}
          <Comparison rows={rows} />
          <section className="raw">
            <h2>全部记录</h2>
            <p>逐条核对原始记录，撤回时用本轮编号删除。已导出或打印的副本需要另行处理。</p>
            {[...rows].reverse().map((r) => (
              <details key={r.number}>
                <summary>
                  <span>
                    {serial(r.number)} · {tools[r.tool]}
                  </span>
                  <small>
                    {r.device} · {r.level} SQL 计数
                  </small>
                </summary>
                <Debrief row={r} />
                <dl>
                  {[
                    ['原来的做法与困难', r.before],
                    ['现场观察', r.observed],
                    ['同学反馈', r.feedback],
                  ].map(([label, text]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{text || '未填写'}</dd>
                    </div>
                  ))}
                </dl>
                <button className="quiet danger" onClick={() => remove(r.number)}>
                  <Trash2 />
                  删除 {serial(r.number)}
                </button>
              </details>
            ))}
            <button className="quiet danger clear" onClick={() => remove()}>
              <Trash2 />
              清空本页记录
            </button>
          </section>
        </>
      )}
    </main>
  );
}

type Screen = 'home' | 'run' | 'review' | 'history';
function Observer() {
  const [book, set] = useState(() => blank(release));
  const [dirty, mark] = useState(false);
  const [screen, view] = useState<Screen>('home');
  const [practice, test] = useState(false);
  const [last, select] = useState<RecordItem>();
  const [message, tell] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const rows = book.records;
  const canRecord = rows.length < limit && book.version === release && book.next < 100000;
  function open(s: Screen) {
    select(undefined);
    tell('');
    view(s);
  }
  function start(rehearse: boolean) {
    test(rehearse);
    open('run');
  }
  function finish(entry: RecordItem) {
    const row = recordSchema.parse(entry);
    if (!practice) {
      set({ ...book, next: row.number + 1, records: [...rows, row] });
      mark(true);
    }
    select(row);
    view('review');
  }
  useEffect(() => {
    if (!dirty && (screen !== 'run' || practice)) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, screen, practice]);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
  }, [screen]);
  async function restore(e: ChangeEvent<HTMLInputElement>) {
    const source = e.target.files?.[0];
    e.target.value = '';
    if (!source || rows.length) return;
    try {
      if (source.size > 3000000) throw Error();
      const saved = bookSchema.parse(JSON.parse(await source.text()));
      if (!saved.records.length) throw Error();
      set(saved);
      mark(false);
      tell('已打开 ' + saved.records.length + ' 条记录。');
    } catch {
      tell('读不到有效记录。请选择由本工具导出的原始 JSON 文件。');
    }
  }
  function remove(n?: number) {
    const label = n ? '删除 ' + serial(n) : '清空 ' + rows.length + ' 条记录';
    if (!window.confirm(label + '？这会从当前页面永久移除记录，之前导出的文件不会被改动。')) return;
    const next = n ? rows.filter((r) => r.number !== n) : [];
    set(next.length ? { ...book, records: next } : blank(release));
    mark(!!next.length);
    tell('已移除。若有旧的导出文件，也请处理对应副本。');
  }
  function download() {
    if (!rows.length) return;
    const blob = new Blob([JSON.stringify(book, null, 2)], { type: 'application/json;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = '知隙课堂试用-' + book.version + '-' + rows.length + '人.json';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    tell('已请求下载。关闭前请在下载目录确认 JSON 文件已保存。');
    mark(false);
  }
  const running = screen === 'run';
  return (
    <>
      <header>
        <div className="shell">
          <div className="brand">
            <img alt="" src={__LOGO__} />
            <b>知隙</b>
            <span>课堂试用</span>
          </div>
          {running ? (
            <small className="offline">
              <LockKeyhole /> 仅本页
            </small>
          ) : (
            <nav aria-label="观察工具">
              <button aria-current={screen === 'home' ? 'page' : undefined} onClick={() => open('home')}>
                准备
              </button>
              <button
                aria-current={screen === 'history' ? 'page' : undefined}
                onClick={() => open('history')}
              >
                试用结果<span>{rows.length}</span>
                {dirty && <i aria-label="有改动" />}
              </button>
            </nav>
          )}
        </div>
      </header>
      <div className="shell">
        {message && (
          <div role="status" className="notice">
            {message}
          </div>
        )}
        {screen === 'home' && <Guide allowed={canRecord} start={start} />}
        {running && (
          <Run
            rehearse={practice}
            rows={rows}
            number={book.next}
            finish={finish}
            leave={() => open('home')}
          />
        )}
        {screen === 'review' && last && (
          <main className="paper stack recap">
            <div className="eyebrow">
              <Check /> {practice ? '演练结束 · 本轮未保存' : serial(last.number) + ' · 已记在本页'}
            </div>
            <h1>回看这一轮</h1>
            <Review row={last} />
            {!practice && (
              <p className="warning">
                离开页面前请导出记录。文件包含文字与首答，提交前先检查是否需要进一步去除身份信息。
              </p>
            )}
            <div className="actions">
              {practice ? (
                <button className="primary" onClick={() => open('home')}>
                  <ArrowLeft />
                  返回准备
                </button>
              ) : (
                <>
                  <button className="primary" onClick={download}>
                    <Download /> 导出全部 {rows.length} 条
                  </button>
                  <button className="outline" onClick={() => open('history')}>
                    查看结果
                  </button>
                  {canRecord && (
                    <button className="quiet" onClick={() => start(false)}>
                      <RotateCcw /> 下一位
                    </button>
                  )}
                </>
              )}
            </div>
          </main>
        )}
        {screen === 'history' && (
          <History
            book={book}
            remove={remove}
            restore={() => file.current?.click()}
            download={download}
            dirty={dirty}
          />
        )}
        <input
          type="file"
          hidden
          ref={file}
          accept="application/json,.json"
          aria-label="导入试用记录"
          onChange={restore}
        />
        {!running && (
          <footer>
            <span>
              <ShieldCheck /> 不联网，不自动保存。关页前请导出，妥善保管文件。
            </span>
            <details>
              <summary>
                <CircleHelp /> 记录说明
              </summary>
              <p>
                本工具不读取学习库、设备标识或录音。仅手动导出本页记录，每份最多 {limit}{' '}
                人。关闭后要继续，可在「试用结果」打开一份同版本的 JSON
                文件。请勿在输入区填写可识别身份的信息。
              </p>
            </details>
          </footer>
        )}
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Observer />);
