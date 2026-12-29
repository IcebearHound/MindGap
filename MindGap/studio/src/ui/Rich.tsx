import { lazy, Suspense, useMemo, type ReactNode, type MouseEvent } from 'react';
import { BookOpen, Highlighter, Link2, NotebookPen, Pencil, Sparkles, Volume2 } from 'lucide-react';
import type { Lesson, Source } from '../core/model.ts';
import { useData, change, getLesson } from '../core/vault.ts';
import { openLesson, openSource } from '../core/open.ts';
import { pause } from '../core/media.ts';
import { clock, excerpt } from '../core/time.ts';
import { timeline } from '../core/timeline.ts';
import { Btn, Badge, Row, Field, Form, Section } from './common.tsx';
import { sheet, toast } from '../core/navigation.ts';
import { ask, showTurn } from './Chat.tsx';
import { literalRefs, pageSource } from '../intelligence/retrieval.ts';
import { citation } from '../intelligence/search/passages.ts';
import { definitionFor, termAt, termKey, termsIn } from '../grounding/definitions.ts';
import { resolveCitation } from './citation.ts';
import { returnToCitation } from './citationFocus.ts';
import { makeCard } from '../screens/Practice.tsx';
import { highlight } from '../lookup/Highlight.tsx';
import '../styles/rich.css';

const MathText = lazy(() =>
  import('./MathText.tsx').catch(() => ({
    default: ({ equation }: { equation: string }) => (
      <span className="math" aria-label={equation}>
        {equation}
      </span>
    ),
  })),
);
export function wordAt(e: MouseEvent<HTMLElement>, l?: Lesson, fallback?: string) {
  const host = e.currentTarget;
  const sel = window.getSelection();
  if (sel && sel.toString().trim() && host.contains(sel.anchorNode) && host.contains(sel.focusNode))
    return sel.toString().trim().slice(0, 450);
  const event = e.target as HTMLElement;
  const term = event.closest('.inline-term')?.textContent;
  if (term) return term;
  const equation = event.closest('.math')?.getAttribute('aria-label');
  if (equation) return equation;
  const range = document.caretRangeFromPoint?.(e.clientX, e.clientY);
  let text = event.textContent?.trim() || '';
  if (range && host.contains(range.startContainer) && range.startContainer.nodeType === Node.TEXT_NODE) {
    const raw = range.startContainer.textContent ?? '';
    const whole = l && termAt(l, raw, range.startOffset);
    if (whole) return whole;
    if (fallback) return fallback;
    const position = Math.min(Math.max(0, range.startOffset), raw.length - 1);
    const part = Intl.Segmenter
      ? new Intl.Segmenter('zh-CN', { granularity: 'word' }).segment(raw).containing(position)
      : null;
    if (part?.isWordLike && part.segment.length > 1) return part.segment;
    const before = Math.max(...['。', '\n', '？', '！'].map((t) => raw.lastIndexOf(t, position - 1))) + 1;
    text =
      raw
        .slice(before)
        .split(/[。？！\n]/)[0]
        .trim() || text;
  }
  return fallback || text.slice(0, 450);
}
export function Rich({
  lesson: l,
  page,
  text,
  className = '',
  clickable = true,
  slideText = false,
  query = '',
  as: Tag = 'div',
}: {
  lesson: Lesson;
  page: number;
  text: string;
  className?: string;
  clickable?: boolean;
  slideText?: boolean;
  query?: string;
  as?: 'div' | 'span';
}) {
  const chunks = useMemo(() => {
    const re = /\$\$[^$]+?\$\$|\$[^$\n]+?\$|\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60/g;
    let links = 0;
    function prose(value: string) {
      if (query) return highlight(value, query);
      if (!clickable || !value || links >= 320) return value;
      const parts: ReactNode[] = [];
      let end = 0;
      for (const { at, term } of termsIn(l, value, slideText)) {
        if (end < at) parts.push(value.slice(end, at));
        parts.push(
          <button
            type="button"
            className="inline-term"
            key={at}
            aria-haspopup="dialog"
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.stopPropagation();
            }}
          >
            {term}
          </button>,
        );
        end = at + term.length;
        if (++links >= 320) break;
      }
      parts.push(value.slice(end));
      return parts;
    }
    const bits: ReactNode[] = [];
    let previous = 0;
    for (const m of text.matchAll(re)) {
      if (previous < m.index) bits.push(prose(text.slice(previous, m.index)));
      const v = m[0];
      if (query && v.startsWith('$') && v.toLowerCase().includes(query)) {
        bits.push(<code key={m.index}>{highlight(v, query)}</code>);
      } else if (v.startsWith('$'))
        bits.push(
          <span key={m.index} className="rich-equation">
            <Suspense
              fallback={
                <span className="math" aria-label={v}>
                  {v}
                </span>
              }
            >
              <MathText equation={v} />
            </Suspense>
          </span>,
        );
      else if (v.startsWith('**')) bits.push(<strong key={m.index}>{prose(v.slice(2, -2))}</strong>);
      else bits.push(<code key={m.index}>{highlight(v.slice(1, -1), query)}</code>);
      previous = m.index + v.length;
    }
    bits.push(prose(text.slice(previous)));
    return bits;
  }, [l.terms, l.slides, l.sample, text, clickable, slideText, query]);
  return (
    <Tag
      className={'rich ' + (clickable ? 'live ' : '') + className}
      onClick={
        clickable
          ? (e) => {
              if (
                e.currentTarget.closest('.note-copy') &&
                !(e.target as Element).closest('.inline-term') &&
                !window.getSelection()?.toString()
              )
                return;
              e.stopPropagation();
              const v = wordAt(e, l);
              if (v) explore(l, page, v);
            }
          : undefined
      }
    >
      {chunks}
    </Tag>
  );
}
export function SourceRow({ source: s, compact = false }: { source: Source; compact?: boolean }) {
  const l = useData().lessons.find((x) => x.id === s.lesson);
  if (!l) return null;
  const Icon =
    s.kind === '课件'
      ? BookOpen
      : s.kind === '转写'
        ? Volume2
        : s.kind === '笔记'
          ? NotebookPen
          : Highlighter;
  if (compact)
    return (
      <button type="button" className="cite" title={s.quote} onClick={() => openSource(s)}>
        <Icon size={14} />
        {s.kind} · {s.kind === '课件' ? 'P' + (s.page + 1) : clock(s.time)}
      </button>
    );
  const timed = (l.audio || l.cues.length) && !timeline(l)[s.page]?.unseen;
  return (
    <Row
      className="source-row"
      icon={Icon}
      title={
        <Rich
          as="span"
          className="clamp"
          lesson={l}
          page={s.page}
          text={s.quote || s.label}
          clickable={false}
        />
      }
      sub={l.course + ' · P' + (s.page + 1) + ' · ' + s.kind + (timed ? ' ' + clock(s.time) : '')}
      onClick={() => openSource(s)}
    />
  );
}
export function editTerm(l: Lesson, initial = '', suggestion = '', origin?: Source) {
  const orig = l.terms.find((t) => termKey(t.term) === termKey(initial));
  sheet(
    '本课词库',
    <Form
      protect
      label="保存释义"
      onSubmit={(fd) => {
        const term = String(fd.get('term')).trim(),
          definition = String(fd.get('definition')).trim();
        if (!term || !definition) throw Error('请填写术语和解释。');
        const current = getLesson(l.id);
        if (origin && !currentDefinition(current, initial, origin))
          throw Error('课件释义已变化，请返回核对原文后再添加。');
        const i = current.terms.findIndex((t) => termKey(t.term) === termKey(term));
        if (i >= 0 && current.terms[i] !== orig) throw Error('词库里已有这个词，请从原词条编辑释义。');
        if (i < 0 && current.terms.length >= 30000) throw Error('本课词库已满。');
        if (orig && term === orig.term && definition === orig.definition) return;
        const saved = { term, definition };
        change(l.id, (x) => {
          if (i >= 0) x.terms[i] = saved;
          else x.terms.unshift(saved);
        });
        toast(i >= 0 ? '已更新释义。' : '已加入本课词库。', 'ok', {
          label: '撤销',
          fn: () => {
            const at = getLesson(l.id).terms.indexOf(saved);
            if (at < 0) return toast('词条已变化，不能直接撤销。', 'info');
            change(l.id, (x) => {
              if (i >= 0 && orig) x.terms[at] = orig;
              else x.terms.splice(at, 1);
            });
            toast('已撤销词库更改。');
          },
        });
      }}
    >
      {origin && <Badge icon={BookOpen}>摘自课件 · P{origin.page + 1}，可修改后保存</Badge>}
      <Field label="术语">
        <input name="term" maxLength={120} required defaultValue={initial.slice(0, 120)} />
      </Field>
      <Field label="我的解释">
        <textarea
          name="definition"
          data-focus
          rows={4}
          defaultValue={orig?.definition || suggestion}
          maxLength={4800}
          required
        />
      </Field>
    </Form>,
  );
}
function currentDefinition(l: Lesson, text: string, source: Source) {
  const now = definitionFor(l, text);
  return now?.length === 1 && now[0].page === source.page && now[0].quote === source.quote;
}
export function explore(l: Lesson, page: number, word: string) {
  const text = word.trim().slice(0, 450);
  if (!text) return;
  pause();
  sheet(text.length > 24 ? '原文与关联' : '释义与关联', <Concept id={l.id} page={page} text={text} />);
}
function Concept({ id, page, text }: { id: string; page: number; text: string }) {
  const w = useData(),
    l = w.lessons.find((x) => x.id === id);
  if (!l?.slides[page]) return <p className="sub">原课件页已移除。</p>;
  const local = l.terms.find((t) => termKey(t.term) === termKey(text));
  const term =
    local ??
    w.lessons
      .filter((x) => x.course === l.course)
      .flatMap((x) => x.terms)
      .find((t) => termKey(t.term) === termKey(text));
  const found = definitionFor(l, text)?.map(({ page, quote }) =>
    citation({ lesson: l, page, text: l.slides[page].text, title: l.slides[page].title }, quote),
  );
  const source = found?.length === 1 && (!term || term.definition === found[0].quote) ? found[0] : undefined;
  const conflict = !term && found && found.length > 1;
  const definition = term?.definition || source?.quote;
  const displayed = conflict ? found : source ? [source] : [];
  const refs = literalRefs([l, ...w.lessons.filter((x) => x.id !== l.id)], text, 6).filter(
    (r) => r.kind !== '课件' || r.lesson !== l.id || !displayed.some((s) => r.page === s.page),
  );
  const branches = l.history
    .filter((h) => termKey(h.question + h.answer).includes(termKey(text)))
    .slice(0, 4);
  if (!refs.length && !displayed.length) refs.push(pageSource(l, page));
  function visit(s: Source) {
    const current = getLesson(id);
    if (!definitionFor(current, text)?.some((q) => q.page === s.page && q.quote === s.quote))
      return toast('原句已变化，请重新查看课件。', 'info');
    const result = resolveCitation(current, s);
    if (result.state === 'found') returnToCitation(current, s, result);
    // A repeated sentence can establish the meaning and page, not a unique offset.
    else openLesson(current, { page: s.page });
  }
  return (
    <div className="stack">
      <div className="between wrap">
        <Badge tone={l.tone}>{l.course}</Badge>
        <Btn
          tone="quiet"
          icon={Pencil}
          small
          onClick={() => editTerm(l, text, definition, term ? undefined : source)}
        >
          {local ? '编辑释义' : '加入词库'}
        </Btn>
      </div>
      <div className="concept">
        <h2>{text}</h2>
        {term && <div className="term-owner">{local ? '本课词库' : '同课程词库'}</div>}
        {definition ? (
          <Rich text={definition} lesson={l} page={source?.page ?? page} clickable={false} />
        ) : conflict ? (
          <>
            <p>课件里的说法不同，请先对照原文。</p>
            {found.map((s, i) => (
              <Row key={i} title={s.quote} sub={'课件 · P' + (s.page + 1)} onClick={() => visit(s)} />
            ))}
          </>
        ) : (
          <p>没有找到明确释义。可以对照相关记录，或结合本页提问。</p>
        )}
        {source && (
          <button type="button" className="term-source" onClick={() => visit(source)}>
            <BookOpen size={16} />
            <span>课件原文 · P{source.page + 1}</span>
            <span>回到原页</span>
          </button>
        )}
      </div>
      <div className="actions">
        <Btn
          icon={Sparkles}
          tone="accent"
          onClick={() => ask(l, page, '这里的“' + text + '”怎么理解？', { material: text })}
        >
          结合课堂解释
        </Btn>
        <Btn
          icon={BookOpen}
          onClick={() => {
            const current = getLesson(id);
            if (source && !currentDefinition(current, text, source))
              return toast('原句已变化，请重新核对课件。', 'info');
            makeCard(current, source?.page ?? page, {
              question: '什么是「' + excerpt(text, 100) + '」？',
              answer:
                definition ||
                (!conflict && text.length > 24 && current.slides[page].text.includes(text) ? text : ''),
            });
          }}
        >
          做成复习卡
        </Btn>
      </div>
      {!!refs.length && (
        <div>
          <Section title="课件与记录" count={refs.length} />
          {refs.map((r, i) => (
            <SourceRow source={r} key={i} />
          ))}
        </div>
      )}
      {!!branches.length && (
        <div>
          <Section title="相关提问" />
          {branches.map((h) => (
            <Row icon={Link2} key={h.id} title={h.question} onClick={() => showTurn(l, h.id)} />
          ))}
        </div>
      )}
    </div>
  );
}
