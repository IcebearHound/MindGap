import { useState, useMemo, useRef, type KeyboardEvent } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Columns2,
  CornerDownRight,
  Download,
  GitFork,
  MessageCircle,
  Plus,
  Search,
  Sparkles,
  Waypoints,
  X,
} from 'lucide-react';
import { useData } from '../core/vault.ts';
import { current, titleOf, type Lesson, type Turn } from '../core/model.ts';
import { useUI, go, sheet, work } from '../core/navigation.ts';
import { openLesson, openMap } from '../core/open.ts';
import { arrange, fork } from '../core/graph.ts';
import { tutor } from '../core/engines.ts';
import { exportText } from '../core/native.ts';
import { plainTurn, studyMode } from '../study/marks.ts';
import { Btn, Badge, CourseIcon, PageHeader, Row, Empty, IconBtn, Segments, More } from '../ui/common.tsx';
import { ask, showTurn } from '../ui/Chat.tsx';
import { Citations } from '../ui/Citations.tsx';
import { Rich, SourceRow } from '../ui/Rich.tsx';
import { usePhoneLayout } from '../ui/viewport.ts';
import { Outline, Tree } from '../map/Forest.tsx';
import { compareQuestions, MapAnswer } from '../map/Contrast.tsx';
import { place } from '../map/compare.ts';
import { TrailFocus } from '../map/Trail.tsx';
import { indexTrails } from '../map/trails.ts';
import '../styles/map.css';

// Returning from a citation can reopen the pair with a single tap.
// A changed history or a page reload naturally discards this shortcut.
const lastPair = new WeakMap<Turn[], [string, string]>();

function Paths({ l, start }: { l: Lesson; start?: string }) {
  const phone = usePhoneLayout();
  const [id, point] = useState(start || l.history.at(-1)?.id || '');
  const [query, search] = useState('');
  const graph = useMemo(() => arrange(l.history), [l.history]);
  const selected = graph.byId.get(id) ?? graph.byId.get(l.history.at(-1)?.id || '')!;
  const [mode, layout] = useState<'地图' | '列表'>(() =>
    phone || graph.list.length > 700 ? '列表' : '地图',
  );
  const trails = useMemo(() => (phone ? indexTrails(graph) : undefined), [phone, graph]);
  const trace = useMemo(() => selected && trails?.(selected), [trails, selected]);
  const [scope, within] = useState('');
  const [first, pick] = useState<string | null>(null);
  const [seek, locate] = useState(0);
  const [recent, remember] = useState(() => lastPair.get(l.history));
  const space = useRef<HTMLElement>(null);
  const term = query.trim().toLowerCase();
  const group = graph.byId.get(scope);
  const fullList = group && mode === '列表' ? graph.children.get(group.node.id)! : graph.list;
  const nodes = useMemo(
    () =>
      term
        ? fullList.filter(
            ({ node }) =>
              node.question.toLowerCase().includes(term) || node.answer.toLowerCase().includes(term),
          )
        : fullList,
    [fullList, term],
  );
  const matching = useMemo(() => (term ? new Set(nodes.map((x) => x.node.id)) : undefined), [term, nodes]);
  if (!selected)
    return (
      <section className="surface">
        <Empty
          icon={Waypoints}
          title="从一个真实问题开始"
          detail="课堂里的问题和追问，会在这里长成可回看的分支。"
        >
          <Btn icon={Sparkles} tone="accent" onClick={() => ask(l, l.page)}>
            问这一页
          </Btn>
        </Empty>
      </section>
    );
  const h = selected.node;
  const children = graph.children.get(h.id)!;
  const up = selected.level ? graph.byId.get(h.parentId!)?.node : undefined;
  const a = graph.byId.get(first ?? '')?.node;
  const choosing = first !== null;
  const saved = recent && graph.byId.has(recent[0]) && graph.byId.has(recent[1]) ? recent : null;
  const focus =
    phone &&
    mode === '列表' &&
    !choosing &&
    (!matching || matching.has(h.id)) &&
    (!group || h.parentId === scope);
  const recentButton = saved && (
    <button className="link" onClick={() => compareQuestions(l, fork(graph, ...saved)!)}>
      上次对照
    </button>
  );

  function move(x: Turn) {
    point(x.id);
    locate((i) => i + 1);
  }
  function browse(x: Turn) {
    if (group && x.parentId !== scope) within('');
    if (matching && !matching.has(x.id)) search('');
    move(x);
  }
  function open(x: Turn) {
    browse(x);
    showTurn(l, x.id);
  }
  function follow() {
    layout('列表');
    within(h.id);
    search('');
    if (phone) move(children[0].node);
  }
  function startComparison() {
    pick('');
    space.current
      ?.querySelector<HTMLButtonElement>('[data-turn][tabindex="0"]')
      ?.focus({ preventScroll: true });
  }
  function select(x: Turn) {
    if (choosing) {
      move(x);
      if (!a || x.id === a.id) {
        pick(a ? '' : x.id);
        return;
      }
      const ids: [string, string] = [a.id, x.id];
      const pair = fork(graph, ...ids);
      if (!pair) return;
      lastPair.set(l.history, ids);
      remember(ids);
      pick(null);
      compareQuestions(l, pair);
      return;
    }
    if (phone && mode === '列表' && h.id !== x.id) browse(x);
    else if (innerWidth < 1000 || (h.id === x.id && mode === '地图')) open(x);
    else browse(x);
  }
  function keys(e: KeyboardEvent<HTMLElement>) {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && (choosing || query || group)) {
      e.preventDefault();
      if (choosing) pick(null);
      else if (query) search('');
      else within('');
      return;
    }
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-turn]');
    if (!el) return;
    const pos = graph.byId.get(el.dataset.turn!)!;
    if (e.key === 'Enter' && !choosing && mode === '列表' && (phone || h.id === pos.node.id)) {
      e.preventDefault();
      open(pos.node);
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const next =
        e.key === 'ArrowLeft'
          ? graph.byId.get(pos.node.parentId || '')
          : graph.children.get(pos.node.id)?.[0];
      e.preventDefault();
      if (next) browse(next.node);
      return;
    }
    const i = nodes.indexOf(pos);
    const steps: Record<string, number> = {
      ArrowUp: -1,
      ArrowDown: 1,
      PageUp: -8,
      PageDown: 8,
      Home: -nodes.length,
      End: nodes.length,
    };
    if (!Object.hasOwn(steps, e.key) || !nodes.length) return;
    e.preventDefault();
    move(nodes[Math.max(0, Math.min(nodes.length - 1, i + steps[e.key]))].node);
  }
  const tools = (
    <>
      <Segments
        label="对话视图"
        options={['地图', '列表']}
        value={mode}
        onChange={(s) => {
          layout(s);
          within('');
        }}
      />
      <form
        className="input-search"
        onSubmit={(e) => {
          e.preventDefault();
          if (nodes.length) move(nodes[(nodes.indexOf(selected) + 1) % nodes.length].node);
        }}
      >
        {phone && query ? (
          <IconBtn icon={X} size={16} label="清除搜索" onClick={() => search('')} />
        ) : (
          <Search size={16} />
        )}
        <input
          type="search"
          aria-label="搜索分支"
          value={query}
          placeholder="搜索分支"
          onChange={(e) => search(e.target.value)}
        />
        {term && (
          <button type="submit" title="下一个匹配" disabled={!nodes.length}>
            {nodes.length}
            <ChevronRight size={13} />
          </button>
        )}
      </form>
    </>
  );
  const props = { l, selected, seek, first: a?.id, select };
  return (
    <div className={'conversation-grid' + (phone ? ' phone-map' : '')}>
      <section className="surface tree-space" ref={space} onKeyDown={keys}>
        {mode === '地图' ? (
          <Tree {...props} graph={graph} matching={matching}>
            {tools}
          </Tree>
        ) : (
          <>
            <div className="tree-tools">{tools}</div>
            {group && (
              <div className="map-group">
                <GitFork size={16} />
                <span className="cut">只看追问 · {group.node.question}</span>
                {phone && !choosing && recentButton}
                <IconBtn icon={X} label="查看全部问题" onClick={() => within('')} />
              </div>
            )}
            <Outline
              {...props}
              nodes={nodes}
              trail={trace ? { trace, choosing, filtered: !!term || !!group, open } : undefined}
            />
          </>
        )}
        <div className={'tree-status' + (choosing ? ' choosing' : '')}>
          {choosing ? (
            <>
              <div className="map-pick" aria-live="polite">
                <b className="map-pin">{a ? 'B' : 'A'}</b>
                <span>{a ? '再选一问' : '选第一问'}</span>
                {a && (
                  <button className="cut" title="重新选择第一问" onClick={() => pick('')}>
                    A · {a.question}
                  </button>
                )}
              </div>
              <Btn small tone="quiet" onClick={() => pick(null)}>
                取消
              </Btn>
            </>
          ) : (
            <>
              <span className="cut" role="status">
                {term
                  ? nodes.length
                    ? '匹配 ' + nodes.length + ' 个问题'
                    : '没有匹配节点'
                  : group
                    ? nodes.length + ' 条追问'
                    : graph.trees + ' 条主线 · ' + graph.list.length + ' 个问题'}
              </span>
              <div className="row map-compare">
                {!(phone && group) && recentButton}
                {!focus && graph.list.length > 1 && (
                  <Btn icon={Columns2} tone="soft" small onClick={startComparison}>
                    对照两问
                  </Btn>
                )}
              </div>
            </>
          )}
        </div>
        {focus && (
          <TrailFocus
            l={l}
            current={selected}
            parent={up}
            browse={browse}
            follow={follow}
            compare={graph.list.length > 1 ? startComparison : undefined}
          />
        )}
      </section>
      {!phone && (
        <aside className="surface pad branch-panel" key={h.id} aria-label="当前对话详情">
          <div className="between">
            <Badge tone={l.tone} icon={MessageCircle}>
              {place(l, h)}
            </Badge>
            <More onClick={() => showTurn(l, h.id)}>查看详情</More>
          </div>
          <h2>
            <Rich lesson={l} page={h.page} as="span" text={h.question} />
          </h2>
          <span className="sub small-text">{h.mode}</span>
          <div className="map-copy">
            <MapAnswer lesson={l} turn={h} />
          </div>
          {studyMode(h.mode) ? (
            <Citations refs={h.refs} lesson={l.id} turn={h.id} folded />
          ) : (
            !!h.refs.length && (
              <div className="actions">
                {h.refs.map((s, i) => (
                  <SourceRow compact source={s} key={i} />
                ))}
              </div>
            )
          )}
          <div className="actions">
            <Btn
              tone="accent"
              small
              icon={GitFork}
              onClick={() => ask(l, h.page, '', { parentId: h.id, time: h.time, note: h.note })}
            >
              从这里追问
            </Btn>
            <Btn icon={BookOpen} small onClick={() => openLesson(l, { page: h.page, time: h.time })}>
              回课堂
            </Btn>
          </div>
          {(up || children.length > 0) && (
            <div>
              <hr />
              {up && (
                <Row
                  title={<span className="cut">{up.question}</span>}
                  sub="上一问"
                  icon={MessageCircle}
                  onClick={() => select(up)}
                />
              )}
              {children.slice(0, 5).map(({ node: c }) => (
                <Row
                  key={c.id}
                  icon={CornerDownRight}
                  title={<span className="cut">{c.question}</span>}
                  sub="追问"
                  onClick={() => select(c)}
                />
              ))}
              {children.length > 5 && <More onClick={follow}>查看全部 {children.length} 条追问</More>}
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
export default function MapScreen() {
  const w = useData(),
    route = useUI((s) => s.route),
    l = w.lessons.find((l) => l.id === route.id) || current(w);
  function choose() {
    sheet(
      '选择课堂',
      <>
        {w.lessons.map((x) => (
          <Row
            key={x.id}
            lead={<CourseIcon lesson={x} />}
            title={x.title}
            sub={x.course + ' · ' + x.history.length + ' 个问题'}
            active={x.id === l?.id}
            onClick={() => openMap(x.id)}
          />
        ))}
      </>,
    );
  }
  function download() {
    if (!l) return;
    sheet(
      '导出对话地图',
      <div className="stack">
        <p>
          将「{l.title}」里的 {l.history.length} 个问题、讲解、分支关系和课堂位置导出为 AgentAtlas 可读取的
          JSONL。分享前请确认不含私人内容。
        </p>
        <Btn
          icon={Download}
          tone="accent"
          onClick={() =>
            work(() =>
              exportText(
                l.title + '.jsonl',
                tutor.atlas(l.history.map(plainTurn), l.course),
                'application/x-ndjson',
              ),
            )
          }
        >
          导出给 AgentAtlas
        </Btn>
      </div>,
      's',
    );
  }
  return (
    <div className="page map-screen">
      <PageHeader title="对话地图">
        {l && (
          <>
            {l.history.length > 0 && (
              <IconBtn icon={Download} className="square" label="导出对话地图" onClick={download} />
            )}
            <Btn icon={Plus} tone="accent" onClick={() => ask(l, l.page)}>
              新提问
            </Btn>
          </>
        )}
      </PageHeader>
      {l ? (
        <>
          <button type="button" className="lesson-choice" onClick={choose}>
            <CourseIcon lesson={l} size={34} />
            <span className="cut">{titleOf(l)}</span>
            <ChevronDown size={16} />
          </button>
          <Paths key={l.id + '-' + route.key} l={l} start={route.node} />
        </>
      ) : (
        <Empty title="先开始一节课" icon={BookOpen}>
          <Btn onClick={() => go('library')}>课程资料</Btn>
        </Empty>
      )}
    </div>
  );
}
