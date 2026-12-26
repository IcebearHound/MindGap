import { lazy, Suspense, useMemo, type ReactNode, type MouseEvent } from 'react';
import { BookOpen, Highlighter, Link2, NotebookPen, Pencil, Sparkles, Volume2 } from 'lucide-react';
import type { Lesson, Source } from '../core/model.ts';
import { useData, change } from '../core/vault.ts';
import { openSource } from '../core/open.ts';
import { pause } from '../core/media.ts';
import { clock, excerpt } from '../core/time.ts';
import { timeline } from '../core/timeline.ts';
import { Btn, Badge, Row, Field, Form, Section } from './common.tsx';
import { sheet, toast } from '../core/navigation.ts';
import { ask, showTurn } from './Chat.tsx';
import { literalRefs, pageSource } from '../intelligence/retrieval.ts';
import { makeCard } from '../screens/Practice.tsx';
import '../styles/rich.css';

const escapeReg = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const termKey = (s: string) => s.toLowerCase().trim();
const MathText = lazy(() =>
  import('./MathText.tsx').catch(() => ({
    default: ({ equation }: { equation: string }) => (
      <span className="math" aria-label={equation}>
        {equation}
      </span>
    ),
  })),
);
export function wordAt(e: MouseEvent<HTMLElement>) {
  const host = e.currentTarget;
  const sel = window.getSelection();
  if (sel && sel.toString().trim() && host.contains(sel.anchorNode) && host.contains(sel.focusNode))
    return sel.toString().trim().slice(0, 450);
  const event = e.target as HTMLElement;
  const equation = event.closest('.math')?.getAttribute('aria-label');
  if (equation) return equation;
  const range = document.caretRangeFromPoint?.(e.clientX, e.clientY);
  let text = event.textContent?.trim() || '';
  if (range && host.contains(range.startContainer) && range.startContainer.nodeType === Node.TEXT_NODE) {
    const raw = range.startContainer.textContent ?? '';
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
  return text.slice(0, 450);
}
export function Rich({
  lesson: l,
  page,
  text,
  className = '',
  clickable = true,
  as: Tag = 'div',
}: {
  lesson: Lesson;
  page: number;
  text: string;
  className?: string;
  clickable?: boolean;
  as?: 'div' | 'span';
}) {
  const chunks = useMemo(() => {
    const lower = text.toLowerCase();
    const names = l.terms
      .map((t) => t.term.trim())
      .filter((t) => t && t.length <= 180 && lower.includes(t.toLowerCase()))
      .sort((a, b) => b.length - a.length)
      .slice(0, 72);
    const source =
      String.raw`\$\$[^$]+?\$\$|\$[^$\n]+?\$|\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60` +
      (names.length ? '|' + names.map(escapeReg).join('|') : '');
    const re = new RegExp(source, 'gi');
    const bits: ReactNode[] = [];
    let previous = 0;
    for (const m of text.matchAll(re)) {
      if (previous < m.index) bits.push(text.slice(previous, m.index));
      const v = m[0];
      if (v.startsWith('$'))
        bits.push(
          <Suspense
            key={m.index}
            fallback={
              <span className="math" aria-label={v}>
                {v}
              </span>
            }
          >
            <MathText equation={v} />
          </Suspense>,
        );
      else if (v.startsWith('**')) bits.push(<strong key={m.index}>{v.slice(2, -2)}</strong>);
      else if (v.charCodeAt(0) === 96) bits.push(<code key={m.index}>{v.slice(1, -1)}</code>);
      else
        bits.push(
          clickable ? (
            <button
              className="inline-term"
              type="button"
              key={m.index}
              onClick={(event) => {
                event.stopPropagation();
                explore(l, page, v);
              }}
            >
              {v}
            </button>
          ) : (
            v
          ),
        );
      previous = m.index + v.length;
    }
    bits.push(text.slice(previous));
    return bits;
  }, [l.terms, page, text, clickable, l.id]);
  return (
    <Tag
      className={'rich ' + (clickable ? 'live ' : '') + className}
      onClick={
        clickable
          ? (e) => {
              if (
                e.currentTarget.parentElement?.classList.contains('note-copy') &&
                !window.getSelection()?.toString()
              )
                return;
              e.stopPropagation();
              const v = wordAt(e);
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
      title={<span className="clamp">{s.quote || s.label}</span>}
      sub={l.course + ' · P' + (s.page + 1) + ' · ' + s.kind + (timed ? ' ' + clock(s.time) : '')}
      onClick={() => openSource(s)}
    />
  );
}
export function editTerm(l: Lesson, initial = '') {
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
        change(l.id, (x) => {
          const i = x.terms.findIndex((t) => termKey(t.term) === termKey(term));
          if (i >= 0) x.terms[i] = { term, definition };
          else x.terms.unshift({ term, definition });
        });
        toast('课件和笔记中的这个词现在可以点开了。');
      }}
    >
      <Field label="术语">
        <input name="term" maxLength={120} required defaultValue={initial.slice(0, 120)} />
      </Field>
      <Field label="我的解释">
        <textarea
          name="definition"
          data-focus
          rows={4}
          defaultValue={orig?.definition || ''}
          maxLength={4800}
          required
        />
      </Field>
    </Form>,
  );
}
export function explore(l: Lesson, page: number, word: string) {
  const text = word.trim().slice(0, 450);
  if (!text) return;
  pause();
  sheet(text.length > 24 ? '原文与关联' : '释义与关联', <Concept id={l.id} page={page} text={text} />);
}
function Concept({ id, page, text }: { id: string; page: number; text: string }) {
  const w = useData(),
    l = w.lessons.find((x) => x.id === id)!;
  const term =
    l.terms.find((t) => termKey(t.term) === termKey(text)) ??
    w.lessons
      .filter((x) => x.course === l.course)
      .flatMap((x) => x.terms)
      .find((t) => termKey(t.term) === termKey(text));
  const refs = literalRefs([l, ...w.lessons.filter((x) => x.id !== l.id)], text, 6);
  const branches = l.history
    .filter((h) => termKey(h.question + h.answer).includes(termKey(text)))
    .slice(0, 4);
  const origin = pageSource(l, page);
  return (
    <div className="stack">
      <div className="between wrap">
        <Badge tone={l.tone}>{l.course}</Badge>
        <Btn tone="quiet" icon={Pencil} small onClick={() => editTerm(l, text)}>
          {term ? '编辑释义' : '加入词库'}
        </Btn>
      </div>
      <div className="concept">
        <h2>{text}</h2>
        <p>{term?.definition || '本课词库还没有单独释义。可以在下面查原文，或结合本页提问。'}</p>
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
          onClick={() =>
            makeCard(l, page, {
              question: '什么是「' + excerpt(text, 100) + '」？',
              answer: term?.definition || origin.quote,
            })
          }
        >
          做成复习卡
        </Btn>
      </div>
      <div>
        <Section title="课件与记录" count={refs.length || 1} />
        {(refs.length ? refs : [origin]).map((r, i) => (
          <SourceRow source={r} key={i} />
        ))}
      </div>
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
