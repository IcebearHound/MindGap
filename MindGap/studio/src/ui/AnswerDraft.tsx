import { useMemo, useState } from 'react';
import { BookOpen, Check, Library, NotebookPen, PencilLine, Plus, Search, X } from 'lucide-react';
import type { Lesson, Source } from '../core/model.ts';
import { isBusy, pause } from '../core/media.ts';
import { close, requestClose, sheet, toast } from '../core/navigation.ts';
import { excerpt, precise } from '../core/time.ts';
import { data, flush, getLesson, replaceWorkspace, useData } from '../core/vault.ts';
import { Badge, Btn, Field, Form, IconBtn, Row, Segments, useLayer } from './common.tsx';
import { CitationDetails } from './Citations.tsx';
import { showNote } from './Notes.tsx';
import { citationList, sourceKey } from './citation.ts';
import {
  maxSources,
  prepareResponse,
  sourceLines,
  suggestedSources,
  type ResponseTarget,
} from './response.ts';
import { checkedSource } from '../core/corrections.ts';
import '../styles/answers.css';

function peek(s: Source) {
  sheet('核对原文', <CitationDetails source={s} previewOnly />);
}

function where(s: Source, l: Lesson) {
  if (s.kind === '转写') return '转写 · P' + (s.page + 1) + ' · ' + precise(s.time);
  const page = 'P' + (s.page + 1);
  return s.kind === '课件' ? page + ' · ' + excerpt(l.slides[s.page].title, 40) : s.kind + ' · ' + page;
}

// Search only on a deliberate query, not on every IME composition event.
function SourcePicker({
  target,
  initial,
  apply,
}: {
  target: ResponseTarget;
  initial: Source[];
  apply: (next: Source[]) => void;
}) {
  const { lesson: l, turn: h } = target;
  const checking = !!checkedSource(h);
  const suggested = useMemo(() => suggestedSources(target), [target]);
  type View = 'references' | 'page' | 'search';
  const [view, setView] = useState<View>(suggested.length ? 'references' : 'page');
  const [page, setPage] = useState(h.page);
  const [value, setValue] = useState('');
  const [term, setTerm] = useState('');
  const [limit, setLimit] = useState(16);
  const [chosen, setChosen] = useState(initial);
  const [warning, setWarning] = useState('');
  const results = useMemo(
    () =>
      view === 'references'
        ? { refs: suggested, omitted: false, more: false }
        : sourceLines(l, view === 'page' ? page : undefined, view === 'page' ? '' : term, limit, checking),
    [view, suggested, l, page, term, limit, checking],
  );
  const id = useLayer();
  const ordered = chosen.map(sourceKey);
  const pending = view === 'search' && (!term || term !== value.trim());
  function toggle(s: Source, index: number) {
    if (index < 0 && chosen.length >= maxSources) {
      setWarning('一次最多选 ' + maxSources + ' 处原文。取消一处后可以再选。');
      return;
    }
    setWarning('');
    setChosen(index < 0 ? [...chosen, s] : chosen.filter((_, i) => i !== index));
  }
  return (
    <div className="pick-passages">
      <Segments<View>
        value={view}
        onChange={(v) => {
          setView(v);
          setLimit(16);
        }}
        label="查找范围"
        options={[
          ...(suggested.length ? [{ id: 'references' as const, label: '本次引用' }] : []),
          { id: 'page', label: '按页找' },
          { id: 'search', label: '搜整节课' },
        ]}
      />
      {view === 'page' && (
        <select
          aria-label="选择课件页"
          value={page}
          onChange={(e) => {
            setPage(+e.target.value);
            setLimit(16);
          }}
        >
          {l.slides.map((s, index) => (
            <option key={index} value={index}>
              P{index + 1} · {excerpt(s.title, 40)}
            </option>
          ))}
        </select>
      )}
      {view === 'search' && (
        <form
          className="passage-query"
          onSubmit={(e) => {
            e.preventDefault();
            setTerm(value.trim());
            setLimit(16);
          }}
        >
          <input
            type="search"
            aria-label="查找课堂原文"
            value={value}
            maxLength={120}
            onChange={(e) => setValue(e.target.value)}
            placeholder={checking ? '输入课件或转写里的原词' : '输入课件、转写或笔记里的原词'}
          />
          <Btn type="submit" icon={Search} disabled={!value.trim()}>
            查找
          </Btn>
        </form>
      )}
      <div className="pick-lines" key={view + ':' + page + ':' + term}>
        {pending ? (
          <div className="pick-state">按原词查找，例如「{excerpt(l.slides[h.page].title, 14)}」。</div>
        ) : (
          <>
            {!results.refs.length && (
              <div className="pick-state">
                {view === 'page'
                  ? '本页没有可选的原句，可以换一页。'
                  : '没有找到可核对的原句。试试更短的关键词。'}
              </div>
            )}
            {results.refs.map((s) => {
              const key = sourceKey(s),
                i = ordered.indexOf(key);
              return (
                <div key={key} className={'pick-row' + (i >= 0 ? ' chosen' : '')}>
                  <button
                    aria-pressed={i >= 0}
                    type="button"
                    className="pick-quote"
                    onClick={() => toggle(s, i)}
                  >
                    <span className="pick-tick" aria-hidden="true">
                      {i >= 0 ? <Check size={16} /> : <Plus size={15} />}
                    </span>
                    <span>
                      <small>{where(s, l)}</small>
                      <span className="pre">{s.quote}</span>
                    </span>
                  </button>
                  <IconBtn label={'核对原文 · ' + where(s, l)} icon={BookOpen} onClick={() => peek(s)} />
                </div>
              );
            })}
            {results.more &&
              (limit < 128 ? (
                <Btn small tone="quiet" onClick={() => setLimit(limit + 24)}>
                  更多原句
                </Btn>
              ) : (
                <p className="sub">原句较多，请用更具体的关键词查找。</p>
              ))}
            {results.omitted && <p className="sub">已跳过无法唯一定位的文字。</p>}
          </>
        )}
      </div>
      {warning && (
        <small className="sub" role="status">
          {warning}
        </small>
      )}
      <div className="between">
        <Btn onClick={requestClose} tone="quiet">
          取消
        </Btn>
        <Btn
          tone="accent"
          icon={Check}
          onClick={() => {
            apply(chosen);
            close(id);
          }}
        >
          选好了 · {chosen.length}
        </Btn>
      </div>
    </div>
  );
}

function Draft(target: ResponseTarget) {
  const { lesson: l, turn } = target;
  const audit = checkedSource(turn);
  const [initial] = useState(() => (audit ? suggestedSources(target).slice(0, maxSources) : []));
  const [refs, setRefs] = useState<Source[]>(initial);
  const [busy, setBusy] = useState(false);
  return (
    <Form
      label={audit ? '保存订正' : '保存作答'}
      protect
      dirty={refs.length !== initial.length || refs.some((s, i) => sourceKey(s) !== sourceKey(initial[i]))}
      className="answer-draft"
      extra={
        <Btn onClick={requestClose} tone="quiet">
          取消
        </Btn>
      }
      onSubmit={async (form) => {
        setBusy(true);
        try {
          await flush();
          if (isBusy()) throw Error('请先结束录音，再保存作答。');
          const w = data();
          const { next, note } = prepareResponse(w, target, String(form.get('answer') ?? ''), refs);
          if (next !== w) await replaceWorkspace(w, next, new Map(), []);
          showNote(getLesson(l.id), note.id);
          toast(
            next === w
              ? '已找到相同作答，没有重复保存。'
              : audit
                ? '订正已保存，原笔记仍可查看。'
                : '已记在 P' + (turn.page + 1) + ' 的课堂笔记。',
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="draft-question">
        <Badge tone={l.tone}>P{turn.page + 1}</Badge>
        <b>{turn.question}</b>
      </div>
      {audit && (
        <div className="audit-excerpt">
          <small>原笔记会保留</small>
          {audit.quote}
        </div>
      )}
      <Field label={audit ? '我现在的理解' : '我的解释'}>
        <textarea
          name="answer"
          required
          maxLength={32000}
          rows={5}
          readOnly={busy}
          placeholder={audit ? '哪里记偏了？用自己的话写下准确的说法。' : '先说结论，再用自己的话解释理由。'}
          data-focus
        />
      </Field>
      <div className="draft-links">
        <div className="between">
          <b>课堂原文{refs.length ? ' · ' + refs.length : ''}</b>
          <Btn
            small
            icon={refs.length ? Library : Plus}
            disabled={busy}
            aria-haspopup="dialog"
            tone="soft"
            onClick={() => sheet('选择原文', <SourcePicker target={target} initial={refs} apply={setRefs} />)}
          >
            {refs.length ? '重新选择' : '添加原文'}
          </Btn>
        </div>
        {refs.length === 0 ? (
          <small className="sub">
            {audit
              ? '可从课件和转写中选取依据。订正将另存为笔记。'
              : '可从不同页挑出支持或反驳你判断的句子。作答存为笔记，不自动判分。'}
          </small>
        ) : (
          citationList(refs).map(({ source: s, preview }, i) => (
            <div className="draft-source" key={sourceKey(s)}>
              <button type="button" onClick={() => peek(s)} disabled={busy} aria-haspopup="dialog">
                <small>{where(s, l)}</small>
                <span>{preview}</span>
              </button>
              <IconBtn
                label={'移除第' + (i + 1) + '条原文'}
                icon={X}
                disabled={busy}
                onClick={() => setRefs(refs.filter((_, j) => j !== i))}
              />
            </div>
          ))
        )}
      </div>
    </Form>
  );
}

function start(target: ResponseTarget) {
  if (isBusy()) return toast('请先保存录音。', 'info');
  pause();
  sheet(checkedSource(target.turn) ? '写订正' : '我来答', <Draft {...target} />);
}

function Previous({ lesson, turn }: { lesson: string; turn: string }) {
  const l = useData().lessons.find((l) => l.id === lesson);
  const h = l?.history.find((h) => h.id === turn);
  if (!l || !h) return <p>原问题已移除，笔记中的作答仍保留。</p>;
  const attempts = l.notes.filter((n) => n.response?.turn === turn).reverse();
  return (
    <div className="stack">
      <p className="prompt-box">{h.question}</p>
      <Btn tone="accent" icon={PencilLine} onClick={() => start({ lesson: l, turn: h })}>
        {checkedSource(h) ? '再写一次订正' : '再答一次'}
      </Btn>
      <div>
        {attempts.map((n) => (
          <Row
            key={n.id}
            icon={NotebookPen}
            title={<span className="clamp">{excerpt(n.text, 100)}</span>}
            sub={n.created + ' · ' + (n.refs?.length ? n.refs.length + ' 处原文' : '未附原文')}
            onClick={() => showNote(l, n.id)}
          />
        ))}
      </div>
    </div>
  );
}

export function ResponseAction({ lesson: l, turn: h }: ResponseTarget) {
  const audit = checkedSource(h);
  const title = audit ? '我的订正' : '我的作答';
  const wrote = l.notes.some((n) => n.response?.turn === h.id);
  return (
    <Btn
      icon={wrote ? NotebookPen : PencilLine}
      small
      tone={audit ? 'soft' : 'quiet'}
      aria-haspopup="dialog"
      onClick={() =>
        wrote ? sheet(title, <Previous lesson={l.id} turn={h.id} />) : start({ lesson: l, turn: h })
      }
    >
      {wrote ? title : audit ? '写订正' : '我来答'}
    </Btn>
  );
}
