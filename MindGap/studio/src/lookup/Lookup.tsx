import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Files,
  FolderOpen,
  Layers,
  MessageCircle,
  Search,
  Sparkles,
} from 'lucide-react';
import { useData } from '../core/vault.ts';
import { courseLabel, titleOf, type Lesson, type Source, type Turn } from '../core/model.ts';
import { openLesson } from '../core/open.ts';
import { work } from '../core/navigation.ts';
import { dateLabel, excerpt } from '../core/time.ts';
import { findEvidence } from '../intelligence/retrieval.ts';
import { eventInfo } from '../screens/Planner.tsx';
import { cardInfo } from '../screens/Practice.tsx';
import { Btn, Callout, Empty, Row, CourseIcon, Section, More } from '../ui/common.tsx';
import { explore } from '../ui/Rich.tsx';
import { Comparison, Held, SearchHit } from '../compare/Comparison.tsx';
import { include, type Selection } from '../compare/excerpts.ts';
import { showTurn } from '../ui/Chat.tsx';
import { importCourse } from '../ui/Resources.tsx';
import { categories, findAll, pageSize, type Filter, type Hit } from './find.ts';
import { highlight } from './Highlight.tsx';
import { matchText } from '../intelligence/search/passages.ts';
import { originalOnly, searchWords } from './originals.ts';
import './lookup.css';

type Smart = { q: string; lessons: Lesson[]; list: Source[]; warning?: string };

export default function Lookup({
  initial,
  check,
}: {
  initial: string;
  check?: { lesson: string; turn: Turn };
}) {
  const { lessons, events } = useData();
  const owner = check ? lessons.find((l) => l.id === check.lesson) : undefined;
  const words = useMemo(
    () => (check && owner ? searchWords(owner, check.turn.question) : []),
    [check, owner],
  );
  const [text, setText] = useState(() => words[0] ?? initial);
  const query = useDeferredValue(text).trim().toLowerCase();
  const [smart, setSmart] = useState<Smart>();
  const [busy, setBusy] = useState(false);
  const [selected, choose] = useState<Selection>([]);
  const [scope, setScope] = useState(check?.lesson ?? '');
  const [filter, setFilter] = useState<Filter>('全部');
  const [page, flip] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const group = useMemo(() => {
    if (check) return owner ? [owner] : [];
    return scope ? lessons.filter((l) => l.id === scope) : lessons;
  }, [lessons, scope, check, owner]);
  const recent = useMemo(() => [...group].sort((a, b) => b.updated - a.updated).slice(0, 4), [group]);
  const { counts, total } = useMemo(
    () =>
      findAll(
        group,
        !check && scope ? events.filter((e) => e.lesson === scope) : events,
        query,
        filter,
        page,
        !!check,
      ),
    [group, events, scope, query, filter, page, check],
  );
  const [left, right] = selected;
  const held = left ?? right;
  const enabled = smart?.q === query && smart.lessons === group;
  const pairing = !!(left && right);
  const found = filter === '全部' ? total : (counts.get(filter)?.count ?? 0);
  useLayoutEffect(() => {
    root.current?.closest('.sheet-content')?.scrollTo(0, 0);
    const tab = root.current?.querySelector<HTMLElement>('.lookup-types [aria-pressed=true]');
    if (tab && tab.parentElement) {
      const bar = tab.parentElement;
      if (
        tab.offsetLeft < bar.scrollLeft ||
        tab.offsetLeft + tab.offsetWidth > bar.scrollLeft + bar.clientWidth
      )
        bar.scrollLeft = tab.offsetLeft - Math.max(0, (bar.clientWidth - tab.offsetWidth) / 2);
    }
  }, [scope, query, filter, page, pairing, enabled]);

  if (check && !owner?.history.includes(check.turn)) return <Empty title="原问题已变动，请重新打开" />;
  const origin = check && { lesson: check.lesson, turn: check.turn.id, lookup: check.turn };

  if (left && right)
    return (
      <Comparison
        origin={origin}
        pair={[left, right]}
        clear={() => choose([])}
        replace={(index) => choose(index ? [left] : [undefined, right])}
      />
    );

  function focus(kind: Filter) {
    flip(0);
    setFilter(kind);
    setSmart(undefined);
  }
  function result(s: Source, key: number) {
    return (
      <SearchHit
        key={key}
        origin={origin}
        query={query}
        source={s}
        held={held}
        choose={(next) => choose((pair) => include(pair, next))}
      />
    );
  }
  function row(hit: Hit, i: number) {
    const marked = (s: string) => (
      <span className="clamp">
        {highlight(s.length > 220 ? (matchText(s, query) ?? excerpt(s, 220)) : s, query)}
      </span>
    );
    if (hit.kind === 'passage') return result(hit.source, i);
    if (hit.kind === 'event') {
      const { event, extra } = hit;
      return (
        <Row
          key={event.id}
          icon={CalendarDays}
          title={marked(extra || event.title)}
          sub={[dateLabel(event.date) + ' ' + event.time, extra ? event.title : event.location]
            .filter(Boolean)
            .join(' · ')}
          onClick={() => eventInfo(event.id)}
        />
      );
    }
    const { l } = hit;
    switch (hit.kind) {
      case 'lesson':
        return (
          <Row
            key={l.id}
            lead={<CourseIcon lesson={l} />}
            title={marked(hit.name)}
            sub={[hit.name !== titleOf(l) ? l.title : '', dateLabel(l.date), l.slides.length + ' 页']
              .filter(Boolean)
              .join(' · ')}
            onClick={() => openLesson(l)}
          />
        );
      case 'card':
        return (
          <Row
            key={hit.card.id}
            icon={Layers}
            title={marked(hit.back || hit.card.question)}
            sub={
              (hit.card.archived ? '已移出 · ' : '') +
              (hit.card.sample ? '示例卡' : '复习卡') +
              (hit.back ? ' · 卡背' : '') +
              ' · P' +
              (hit.card.page + 1) +
              ' · ' +
              l.title
            }
            onClick={() => cardInfo(l, hit.card)}
          />
        );
      case 'chat':
        return (
          <Row
            key={hit.turn.id}
            icon={MessageCircle}
            title={marked(hit.answer || hit.turn.question)}
            sub={l.title + ' · ' + excerpt(hit.answer ? hit.turn.question : hit.turn.answer, 65)}
            onClick={() => showTurn(l, hit.turn.id)}
          />
        );
      case 'term':
        return (
          <Row
            key={i}
            icon={BookOpen}
            title={marked(hit.definition || hit.term.term)}
            sub={l.title + ' · ' + excerpt(hit.definition ? hit.term.term : hit.term.definition, 85)}
            onClick={() =>
              explore(
                l,
                Math.max(
                  0,
                  l.slides.findIndex((s) => s.text.includes(hit.term.term)),
                ),
                hit.term.term,
              )
            }
          />
        );
    }
  }
  async function lookup() {
    const q = text.trim().toLowerCase();
    if (!q || busy || !group.length) return;
    setBusy(true);
    try {
      const answer = await findEvidence(group, q, undefined, 8, check ? originalOnly : undefined);
      setSmart({ q, lessons: group, list: answer.matched ? answer.choices : [], warning: answer.warning });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="stack lookup"
      ref={root}
      onKeyDown={(e) => {
        if (
          e.nativeEvent.isComposing ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')
        )
          return;
        const els = Array.from(root.current!.querySelectorAll<HTMLElement>('input[type=search],.item-row'));
        const at = els.indexOf(e.target as HTMLElement);
        if (at < 0 || !els[1]) return;
        e.preventDefault();
        const next = els[Math.max(0, Math.min(els.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
        next.focus({ preventScroll: true });
        if (next !== els[0]) next.scrollIntoView({ block: 'nearest' });
      }}
    >
      <div className="lookup-query">
        {check && (
          <div className="original-prompt">
            <b>{excerpt(check.turn.question, 110)}</b>
            <p>
              {owner?.cues.length
                ? owner.audio
                  ? '只查本课课件和转写。请回听确认自动转写。'
                  : '只查本课课件和转写。请核对上下文。'
                : '只查本课课件，点开核对上下文。'}
            </p>
          </div>
        )}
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
              data-focus={check ? undefined : true}
              autoFocus={!check}
              maxLength={500}
              value={text}
              aria-label={
                check ? (owner?.cues.length ? '搜索本课课件和转写' : '搜索本课课件') : '搜索全部资料'
              }
              placeholder={check ? '输入原文关键词' : '搜课件、转写、笔记、问答、复习卡…'}
              onChange={(e) => {
                setText(e.target.value);
                setSmart(undefined);
                flip(0);
                if (!e.target.value.trim()) setFilter('全部');
              }}
            />
          </div>
          <Btn
            icon={Sparkles}
            tone="accent"
            type="submit"
            disabled={!text.trim() || !group.length}
            spin={busy}
          >
            语义搜索
          </Btn>
        </form>
        {words.length > 0 && (
          <div className="original-words" role="group" aria-label="换个关键词">
            {words.map((word) => (
              <button
                type="button"
                key={word}
                aria-pressed={query === word.toLowerCase() && !enabled}
                onClick={() => {
                  setText(word);
                  focus('全部');
                }}
              >
                {word}
              </button>
            ))}
          </div>
        )}
        {held && <Held pick={held} clear={() => choose([])} />}
        {lessons.length > 0 && (
          <div className="lookup-scope">
            {check && owner ? (
              <b className="cut original-title">{titleOf(owner)}</b>
            ) : (
              <label>
                <Files size={16} />
                <select
                  aria-label="限定课堂"
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value);
                    focus('全部');
                  }}
                >
                  <option value="">全部课堂</option>
                  {lessons.map((l) => (
                    <option key={l.id} value={l.id}>
                      {titleOf(l)} · {dateLabel(l.date)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span role="status" aria-live="polite">
              {enabled
                ? smart.list.length + ' 条相近片段'
                : query
                  ? found
                    ? found + ' 条匹配'
                    : '没有匹配'
                  : '本机查找'}
            </span>
          </div>
        )}
        {query && !enabled && (counts.size > 1 || filter !== '全部') && (
          <div className="lookup-types" role="group" aria-label="按来源筛选">
            <button type="button" aria-pressed={filter === '全部'} onClick={() => focus('全部')}>
              全部 <small>{total}</small>
            </button>
            {categories.map((kind) => {
              const count = counts.get(kind)?.count || 0;
              return count || filter === kind ? (
                <button type="button" key={kind} aria-pressed={filter === kind} onClick={() => focus(kind)}>
                  {kind} <small>{count}</small>
                </button>
              ) : null;
            })}
          </div>
        )}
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
      {!query && check && (
        <p className="sub">输入关键词查原话，或用语义搜索找意思相近的片段。选两处「对照」可以核对上下文。</p>
      )}
      {!query && !check && recent.length > 0 && (
        <div>
          <Section title={scope ? '当前课堂' : '最近的课堂'} />
          {recent.map((l) => (
            <Row
              lead={<CourseIcon lesson={l} />}
              key={l.id}
              title={l.title}
              sub={(courseLabel(l) || dateLabel(l.date)) + ' · ' + l.slides.length + ' 页'}
              onClick={() => openLesson(l)}
            />
          ))}
          <div className="lookup-tip">
            <Sparkles size={17} />
            <span>输入关键词可定位原文，选两处「对照」可跨课堂核对。只记得大意时，试试语义搜索。</span>
          </div>
        </div>
      )}
      {query &&
        !enabled &&
        categories.map((kind) => {
          const bucket = counts.get(kind);
          if (!bucket || (filter !== '全部' && filter !== kind)) return null;
          const pages = Math.ceil(bucket.count / pageSize);
          return (
            <section className="lookup-block" key={kind} aria-label={kind + '匹配'}>
              <Section title={kind} count={bucket.count}>
                {filter === '全部' && bucket.list.length < bucket.count && (
                  <More onClick={() => focus(kind)}>全部{kind}</More>
                )}
              </Section>
              {bucket.list.map(row)}
              {filter !== '全部' && pages > 1 && (
                <div className="lookup-pages">
                  <Btn icon={ChevronLeft} tone="soft" disabled={!page} onClick={() => flip(page - 1)}>
                    上一页
                  </Btn>
                  <span aria-live="polite">
                    {page + 1} / {pages}
                  </span>
                  <Btn tone="soft" disabled={page + 1 >= pages} onClick={() => flip(page + 1)}>
                    下一页
                    <ChevronRight size={16} />
                  </Btn>
                </div>
              )}
            </section>
          );
        })}
      {!enabled && query && !found && (
        <Empty
          title={filter === '全部' ? '没有完全匹配的结果' : '「' + filter + '」没有匹配'}
          icon={Search}
          detail={total ? '其他来源里找到了相关内容。' : '试试上方的语义搜索，或减少关键词。'}
        >
          {!!total && <Btn onClick={() => focus('全部')}>查看全部 {total} 条匹配</Btn>}
          {!total && scope && !check && (
            <Btn
              onClick={() => {
                setScope('');
                focus('全部');
              }}
            >
              查找全部课堂
            </Btn>
          )}
        </Empty>
      )}
      {!lessons.length && !events.length && (
        <Empty icon={FolderOpen} title="暂无资料">
          <Btn onClick={() => importCourse()}>导入课件</Btn>
        </Empty>
      )}
      {!query && !!recent.length && (
        <div className="lookup-keys">
          <ArrowDown size={14} />
          上下键选结果，回车打开
        </div>
      )}
    </div>
  );
}
