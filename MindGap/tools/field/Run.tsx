import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Check,
  CircleHelp,
  EyeOff,
  FileText,
  Flag,
  Headphones,
  Play,
  Timer,
  X,
} from 'lucide-react';
import {
  allocate,
  answer,
  columns,
  devices,
  elapsed,
  levels,
  result,
  searchLimit,
  seconds,
  serial,
  swipes,
  tools,
  transferLimit,
  type Close,
  type Intro,
  type Quiz,
  type RecordItem,
  type Search,
  type Tool,
} from './protocol.ts';

function useWatch(max: number, timeout: () => void) {
  const [start] = useState(() => ({ wall: Date.now(), clock: performance.now() }));
  const [ms, set] = useState(0);
  const ended = useRef(false);
  const end = useRef(timeout);
  end.current = timeout;
  function read() {
    if (ended.current) return;
    const n = elapsed(start, max);
    if (n >= max) {
      ended.current = true;
      end.current();
      return;
    }
    return n;
  }
  useEffect(() => {
    function tick() {
      const n = read();
      if (n !== undefined) set(n);
    }
    const timer = window.setInterval(tick, 100);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  function within(fn: (n: number) => void) {
    const n = read();
    if (n !== undefined) fn(n);
  }
  return { ms, within };
}

function Clock({ ms, max }: { ms: number; max: number }) {
  const remaining = Math.ceil((max - ms) / 1000);
  return (
    <div className={'clock' + (remaining <= 10 ? ' hurry' : '')} role="timer" aria-label="剩余时间">
      <Timer size={20} />
      <b>
        {String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}
      </b>
      <progress max={max} value={ms} aria-label="已用时间" />
    </div>
  );
}

function Text({ name, children, hint }: { name: string; children: ReactNode; hint: string }) {
  return (
    <label className="text-label">
      {children}
      <textarea name={name} maxLength={240} rows={2} placeholder={hint} />
    </label>
  );
}
function Options({
  name,
  children,
  choices,
}: {
  name: string;
  children: ReactNode;
  choices: readonly string[];
}) {
  return (
    <fieldset>
      <legend>{children}</legend>
      <div className="options">
        {choices.map((v) => (
          <label key={v}>
            <input name={name} type="radio" value={v} required />
            <span>{v}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
function field(fd: FormData, k: string) {
  return String(fd.get(k) ?? '').trim();
}

function Gather({ rehearse, done }: { rehearse: boolean; done: (s: Intro) => void }) {
  return (
    <form
      className="stack"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        const a = new FormData(e.currentTarget);
        done({
          level: field(a, 'level') as Intro['level'],
          device: field(a, 'device') as Intro['device'],
          before: field(a, 'before'),
        });
      }}
    >
      <div>
        <h1>
          最近一次课后回听，
          <br />
          你想找的是哪句话？
        </h1>
        <p className="lead">先征得同意，再追问：当时用什么找？卡在哪一步？</p>
      </div>
      {!rehearse && (
        <div className="consent">
          <p>
            可这样介绍：“我们想知道，课后找原话和独立做题时，哪里最让人为难。我们只记用时、首答和不含个人信息的反馈，不录音、不记名。你可以不回答、随时退出。愿意参加，并同意我们在参赛材料里使用去除身份信息后的结果吗？”
          </p>
          <label className="tick">
            <input type="checkbox" required />
            已获同意。对方未参与开发，也没看过这套材料和题目。
          </label>
        </div>
      )}
      <Options name="device" choices={devices}>
        学习设备上的入口
      </Options>
      <Options name="level" choices={levels}>
        以前学过 SQL 计数吗？
      </Options>
      <Text name="before" hint="只写做法与困难，别写人名、学校、联系方式。">
        原来的做法与困难 <small>选填</small>
      </Text>
      <button className="primary next">
        查看本轮安排 <ArrowRight />
      </button>
    </form>
  );
}

function Prep({ tool, start }: { tool: Tool; start: () => void }) {
  return (
    <div className="stack">
      <div>
        <div className="eyebrow">
          <Headphones /> 计时前 · 仅记录员查看
        </div>
        <h1>本轮使用{tools[tool]}</h1>
      </div>
      <div className="inset">
        <h3>{tool === 'mindgap' ? '用空白测试库导入，不用内置示例' : '在学习设备打开「同材阅读器.html」'}</h3>
        <p>
          {tool === 'mindgap'
            ? '导入试用包内的五页课件，关联同名 WAV、SRT。保留默认对齐与讲解设置，不加笔记、书签或旧问答。'
            : '使用配套的五页课件、录音和字幕。可以搜全文、点时间和调速。每次用新窗口从头打开。'}
        </p>
        <p>从第 1 页、录音 00:00 暂停开始。让对方熟悉控件，不演示题目。只用分配的这一个工具。</p>
      </div>
      <div className="reference">
        <h2>记住这两处，不要提示对方</h2>
        <p>
          <BookOpen />
          课件第 3 页「重修一门课，该怎么数？」
        </p>
        <p>
          <AudioLines />
          听完第 6 句（00:32.9–00:39.5）：“按行计数是两次。先对课程号去重，才知道是同一门课。”
        </p>
        <p className="fine">00:26 开头只是在提问。从这里起播可以，但要等到解释播完，才点「听到解释」。</p>
      </div>
      <button className="primary next" onClick={start}>
        <Play /> 显示任务并计时
      </button>
    </div>
  );
}
function Find({ done }: { done: (t: Search) => void }) {
  const [marks, set] = useState<Pick<Search, 'audio' | 'page'>>({ audio: null, page: null });
  const { within, ms } = useWatch(searchLimit, () => done({ ...marks, ms: searchLimit }));
  function mark(k: 'audio' | 'page') {
    within((n) => {
      const next = { ...marks, [k]: marks[k] === null ? n : null };
      if (next.page !== null && next.audio !== null) done({ ...next, ms: n });
      else set(next);
    });
  }
  return (
    <div className="stack">
      <Clock ms={ms} max={searchLimit} />
      <div>
        <div className="eyebrow">请念给同学听</div>
        <h1>
          小林重修一次，
          <br />
          为什么只算一门课？
        </h1>
        <p className="task">
          请指出课件中比较“选课记录数”和“不同课程数”的那一页，再播放老师解释原因的原话。顺序不限。
        </p>
      </div>
      <div className="marks">
        {(['page', 'audio'] as const).map((k) => {
          const stamped = marks[k] !== null,
            Icon = stamped ? Check : k === 'page' ? FileText : AudioLines;
          return (
            <button type="button" aria-pressed={stamped} key={k} onClick={() => mark(k)}>
              <Icon />
              <span>
                {k === 'page' ? '指到对比页' : '听到解释'}
                <small>{stamped ? seconds(marks[k]) + ' · 再点撤回' : '核对后点这里'}</small>
              </span>
            </button>
          );
        })}
      </div>
      <p className="fine">两处都核对后立即停表。确认前不能透露页码和时间。</p>
      <button className="quiet" onClick={() => within((ms) => done({ ...marks, ms }))}>
        未找全，提前结束
      </button>
    </div>
  );
}
function SetAside({ search, go }: { search: Search; go: () => void }) {
  return (
    <div className="stack">
      <div className="eyebrow">
        <EyeOff /> 已停表 · {seconds(search.ms)}
      </div>
      <h1>请把学习设备放到一旁。</h1>
      <div className="inset">
        <h2>接下来换一个例子</h2>
        <p>
          关闭课件、笔记和提示，不讲解上一题。请对方口头回答三个数，记录员按顺序填下第一次说的数。没有回答就留空。
        </p>
        <p>点下方按钮后开始 60 秒计时。时间到会锁定已填内容。</p>
      </div>
      <button className="primary next" onClick={go}>
        <Play /> 已收起资料，显示新题
      </button>
    </div>
  );
}
function Transfer({ done }: { done: (q: Quiz) => void }) {
  const [raw, write] = useState(['', '', '']);
  function seal(ms: number) {
    done({ ms, values: raw.map((v) => (v === '' ? null : Number(v))) as Quiz['values'] });
  }
  const { ms, within } = useWatch(transferLimit, () => seal(transferLimit));
  return (
    <div className="stack">
      <Clock ms={ms} max={transferLimit} />
      <div>
        <h1>
          换成刷卡记录，
          <br />
          三个数各是多少？
        </h1>
        <p className="task">
          下方每格是一条刷卡记录，依次列出读到的卡号。NULL 表示没有读到。按顺序说出三个表达式的结果。
        </p>
      </div>
      <ol className="swipes" aria-label="刷卡记录">
        {swipes.map((v, i) => (
          <li key={i} className={v ? '' : 'null'}>
            {v ?? 'NULL'}
          </li>
        ))}
      </ol>
      <div className="inputs">
        {columns.map((col, i) => (
          <label key={col}>
            <code>{col}</code>
            <input
              inputMode="numeric"
              type="text"
              maxLength={3}
              autoComplete="off"
              value={raw[i]}
              placeholder="—"
              onChange={(e) => {
                const val = e.target.value;
                if (/^\d{0,3}$/.test(val)) within(() => write((a) => a.map((v, j) => (j === i ? val : v))));
              }}
            />
          </label>
        ))}
      </div>
      <button className={raw.some(Boolean) ? 'primary next' : 'quiet'} onClick={() => within(seal)}>
        {raw.some(Boolean) ? '锁定首答' : '没有作答，结束本题'}
      </button>
    </div>
  );
}

function Feedback({ done, rehearse }: { rehearse: boolean; done: (d: Close) => void }) {
  return (
    <form
      className="stack"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        done({
          observed: field(d, 'observed'),
          feedback: field(d, 'feedback'),
          issue: field(d, 'issue') as Close['issue'],
          searchHelp: d.has('searchHelp'),
          quizHelp: d.has('quizHelp'),
        });
      }}
    >
      <div>
        <h1>
          哪一步帮到了你？
          <br />
          哪一步让你想放弃？
        </h1>
        <p className="lead">先听反馈，再对答案。只记与任务有关的内容。</p>
      </div>
      <Text name="feedback" hint="对方怎么说？允许不回答。">
        同学的反馈 <small>选填</small>
      </Text>
      <Text name="observed" hint="例如两次跳到提问处，第三次才听到解释。区分看到的动作与自己的推测。">
        你观察到的动作 <small>选填</small>
      </Text>
      <div className="flags">
        <h3>是否有额外帮助？</h3>
        <label className="tick">
          <input type="checkbox" name="searchHelp" />
          找出处时，旁人给了提示或用了规定外的工具
        </label>
        <label className="tick">
          <input type="checkbox" name="quizHelp" />
          换题后看了资料、提示或得到他人帮助
        </label>
        <p className="fine">查找阶段使用所分配工具的功能，包括知隙讲解，不算额外帮助。</p>
      </div>
      <label className="select">
        设备中断、误触或未按流程操作的环节
        <select name="issue">
          {['无', '查找', '换题', '两段'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      {!rehearse && (
        <label className="tick">
          <input type="checkbox" required />
          已去掉可识别身份的信息。只记首答，不用提示后改对的答案替代。
        </label>
      )}
      <button className="primary next">
        <Flag />
        {rehearse ? '结束演练' : '保存本轮记录'}
      </button>
    </form>
  );
}

export function Debrief({ row }: { row: RecordItem }) {
  const status = result(row);
  return (
    <div className="debrief">
      <div className="evidence">
        <b>两处依据</b>
        <span>课件 {seconds(row.search.page)}</span>
        <span>原声 {seconds(row.search.audio)}</span>
        <strong>{status.found ? '独立找全' : '未独立找全'}</strong>
      </div>
      <div className="evidence">
        <b>换题首答</b>
        <span>{row.quiz.values.map((v) => (v === null ? '—' : v)).join('、')}</span>
        <span>{seconds(row.quiz.ms)}</span>
        <strong>
          {status.transferred ? '独立答对' : status.answered ? '答对，非独立记录' : '未全部答对'}
        </strong>
      </div>
      <p className="fine">
        查找额外帮助：{row.searchHelp ? '有' : '无'}　换题额外帮助：{row.quizHelp ? '有' : '无'}　异常：
        {row.issue}
      </p>
    </div>
  );
}

export function Review({ row }: { row: RecordItem }) {
  return (
    <div className="stack">
      <Debrief row={row} />
      <div className="inset">
        <h2>
          <CircleHelp /> 和同学一起核对
        </h2>
        <p>第 3 页讲的是同一门课留下两条选课记录。00:26 是提问；00:33 左右开始解释为什么要去重。</p>
        <p>
          闸机共写入 <b>{answer[0]} 条</b>记录，其中 <b>{answer[1]} 条</b>读到卡号。去掉重复后剩下
          A7、B2、C5，共 <b>{answer[2]} 张</b>不同的卡。
        </p>
      </div>
      {row.observed && (
        <p>
          <b>观察：</b>
          {row.observed}
        </p>
      )}
      {row.feedback && (
        <p>
          <b>反馈：</b>
          {row.feedback}
        </p>
      )}
    </div>
  );
}

export function Run({
  rows,
  number,
  rehearse,
  finish,
  leave,
}: {
  rows: RecordItem[];
  number: number;
  rehearse: boolean;
  finish: (r: RecordItem) => void;
  leave: () => void;
}) {
  const [intro, begin] = useState<Intro>();
  const [tool, assign] = useState<Tool>('mindgap');
  const [step, to] = useState(0);
  const [search, store] = useState<Search>();
  const [quiz, save] = useState<Quiz>();
  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('.run main')?.focus({ preventScroll: true });
  }, [step]);
  const title = ['了解习惯', '准备材料', '找出处', '收起资料', '做新题', '听反馈'][step];
  function cancel() {
    if (window.confirm('退出本轮并丢弃这次填写的内容？之前保存的记录不受影响。')) leave();
  }
  return (
    <div className="run">
      <div className="runbar">
        <span className={'tag' + (rehearse ? ' practice' : '')}>
          {rehearse ? '演练 · 不保存' : serial(number)}
        </span>
        <span className="step-number">
          {step + 1} / 6　{title}
        </span>
        <button className="quiet" onClick={cancel}>
          <X />
          退出本轮
        </button>
      </div>
      <main className="paper" tabIndex={-1}>
        {step === 0 && (
          <Gather
            rehearse={rehearse}
            done={(s) => {
              begin(s);
              assign(rehearse ? 'mindgap' : allocate(rows, s));
              to(1);
            }}
          />
        )}
        {step === 1 && <Prep tool={tool} start={() => to(2)} />}
        {step === 2 && (
          <Find
            done={(s) => {
              store(s);
              to(3);
            }}
          />
        )}
        {step === 3 && search && <SetAside search={search} go={() => to(4)} />}
        {step === 4 && (
          <Transfer
            done={(s) => {
              save(s);
              to(5);
            }}
          />
        )}
        {step === 5 && quiz && search && intro && (
          <Feedback
            rehearse={rehearse}
            done={(s) => finish({ number, tool, ...intro, search, quiz, ...s })}
          />
        )}
      </main>
    </div>
  );
}
