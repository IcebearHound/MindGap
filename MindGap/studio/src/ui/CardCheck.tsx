import { useEffect, useState } from 'react';
import { BookOpen, ChevronRight, Pencil } from 'lucide-react';
import { backLabel, cardSources, reviseCard, sameBack } from '../core/cardBack.ts';
import type { Card, Lesson, Source } from '../core/model.ts';
import { usePlayer } from '../core/media.ts';
import { sheet } from '../core/navigation.ts';
import { precise } from '../core/time.ts';
import { originLabel, timeline } from '../core/timeline.ts';
import { change, originalFile, useData } from '../core/vault.ts';
import { PageView } from '../reader/index.ts';
import { citationList, resolveCitation } from './citation.ts';
import { CitationDetails } from './Citations.tsx';
import { Field, Form } from './common.tsx';
import { hasOriginal, OriginalAudio } from './Memory.tsx';
import { Rich } from './Rich.tsx';
import { displayText } from './slideText.ts';

export function BackField({ card }: { card: Card }) {
  const [edited, setEdited] = useState(false);
  return (
    <Field label={edited ? '我的卡背' : backLabel(card)} hint="修改卡背不会改动课堂资料。">
      <textarea
        rows={5}
        required
        maxLength={12000}
        name="answer"
        defaultValue={card.answer}
        onChange={(e) => setEdited(!sameBack(card, e.target.value))}
      />
    </Field>
  );
}

// Keep the closed-book attempt and its prompt intact while correcting a bad
// card back. Its content is still a personal reference, not an answer key.
function correctBack(l: Lesson, c: Card) {
  sheet(
    '修改卡背',
    <Form
      protect
      label="保存卡背"
      onSubmit={(form) => {
        const card = reviseCard(l, c, c.question, String(form.get('answer')));
        change(l.id, (x) => {
          x.cards = x.cards.map((a) => (a.id === c.id ? card : a));
        });
      }}
    >
      <h3>{c.question}</h3>
      <BackField card={c} />
    </Form>,
  );
}

// A page is useful context even without a quote. Open it separately and
// read-only, without losing the draft or moving the classroom playhead.
function PageCheck({ l, page }: { l: Lesson; page: number }) {
  const slide = l.slides[page];
  const { body } = displayText(slide);
  const row = timeline(l)[page];
  const recording = usePlayer((p) => p.recording !== 'off');
  const [file, setFile] = useState<File>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!hasOriginal(l)) return;
    let active = true;
    originalFile(l, l.deck!).then(
      (raw) => {
        if (active) setFile(raw);
      },
      (err) => {
        if (active) setError(err.message);
      },
    );
    return () => {
      active = false;
    };
  }, [l]);
  return (
    <div className="stack">
      <small className="sub">
        {l.course}
        {l.title !== l.course && ' · ' + l.title}
      </small>
      <h3>{slide.title}</h3>
      {hasOriginal(l) &&
        (file ? (
          <PageView file={file} page={page} onText={() => {}} />
        ) : (
          <small className="sub">{error || '正在读取课件原页…'}</small>
        ))}
      {body ? (
        <Rich lesson={l} page={page} text={body} clickable={false} />
      ) : (
        !slide.text && <small className="sub">本页暂无文字。</small>
      )}
      {l.audio && !row.unseen && !recording && (
        <>
          <small className="sub">页首时间 · {originLabel(row)}</small>
          <OriginalAudio l={l} time={row.start} />
        </>
      )}
    </div>
  );
}

export function CardCheck({
  l,
  c,
  reply,
  explanation,
}: {
  l: Lesson;
  c: Card;
  reply?: string;
  explanation?: string;
}) {
  const lessons = useData().lessons;
  const samePage = (s: Source) => Number(s.lesson === l.id && s.page === c.page);
  const refs = citationList(cardSources(l, c)).sort((a, b) => samePage(b.source) - samePage(a.source));
  const edit = reply != null;
  const changed = c.basis?.kind === 'page' && !sameBack(c, l.slides[c.page].text);
  function row({ source: s, preview }: (typeof refs)[number], i: number) {
    const owner = lessons.find((x) => x.id === s.lesson);
    const result = resolveCitation(owner, s);
    const found = result.state === 'found';
    return (
      <button
        key={i}
        className="cite cite-passage"
        aria-haspopup="dialog"
        onClick={() => sheet('核对来源', <CitationDetails source={s} previewOnly />)}
      >
        <span className="cite-meta">
          {found && s.kind === '课件' ? '课件原文' : s.kind} · P{s.page + 1}
          {s.kind === '转写' && ' · ' + precise(s.time)}
          {owner !== l && <span className="cut">{owner?.title || '课堂已移除'}</span>}
        </span>
        <span className="cite-quote">
          {found && preview}
          {result.message && <small className="sub">{result.message}</small>}
        </span>
        <ChevronRight className="cite-go" size={17} />
      </button>
    );
  }
  return (
    <div className="card-check">
      <div className={edit && reply.length < 80 && c.answer.length < 80 ? 'card-compare' : 'stack'}>
        {edit && (
          <div className="box card-reply">
            <b className="small-text sub">我的回答</b>
            <div className="pre">{reply}</div>
          </div>
        )}
        <div className="box card-back">
          <div className="between wrap">
            <b className="small-text sub">{explanation == null ? backLabel(c) : '本题解析'}</b>
            {edit && (
              <button className="link" aria-label="修改卡背" onClick={() => correctBack(l, c)}>
                <Pencil size={14} /> 修改
              </button>
            )}
          </div>
          <Rich lesson={l} page={c.page} text={explanation ?? c.answer} clickable={!edit} />
          {changed && <small className="bad">本页内容已变动，请查看当前课件。</small>}
        </div>
      </div>
      <div className="between wrap">
        <b className="small-text">{refs.length ? '核对课堂资料' : '关联页'}</b>
        <button
          className="link"
          aria-haspopup="dialog"
          onClick={() => sheet('当前课件 · P' + (c.page + 1), <PageCheck l={l} page={c.page} />, 'l')}
        >
          <BookOpen size={16} /> 查看 P{c.page + 1} 课件 <ChevronRight size={15} />
        </button>
      </div>
      {refs.length > 0 && (
        <section className="citations" aria-label="核对课堂资料">
          {refs.slice(0, 2).map(row)}
          {refs.length > 2 && (
            <details>
              <summary>另有 {refs.length - 2} 条引用</summary>
              {refs.slice(2).map(row)}
            </details>
          )}
        </section>
      )}
    </div>
  );
}
