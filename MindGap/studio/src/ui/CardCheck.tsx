import { useEffect, useState } from 'react';
import { produce } from 'immer';
import { BookOpen, ChevronRight, Pencil } from 'lucide-react';
import {
  adoptCorrection,
  backCorrection,
  backLabel,
  cardSources,
  reviseCard,
  sameBack,
} from '../core/cardBack.ts';
import { revisions } from '../core/corrections.ts';
import { findLesson, type Card, type Lesson, type Note, type Source } from '../core/model.ts';
import { isBusy, usePlayer } from '../core/media.ts';
import { sheet } from '../core/navigation.ts';
import { VoicePlayer } from '../voice/Player.tsx';
import { precise } from '../core/time.ts';
import { originLabel, timeline } from '../core/timeline.ts';
import { change, data, getLesson, originalFile, replaceWorkspace, useData } from '../core/vault.ts';
import { PageView } from '../reader/index.ts';
import { citationList, resolveCitation } from './citation.ts';
import { CitationDetails } from './Citations.tsx';
import { Badge, Btn, confirmAction, Field, Form } from './common.tsx';
import { hasOriginal, OriginalAudio } from './Memory.tsx';
import { Rich } from './Rich.tsx';
import { displayText } from './slideText.ts';
import '../styles/card-correction.css';

export function BackField({ card, l }: { card: Card; l: Lesson }) {
  const [edited, setEdited] = useState(false);
  return (
    <Field
      label={card.voice ? '核对要点（选填）' : edited ? '我的卡背' : backLabel(card, l)}
      hint="修改卡背不会改动课堂资料。"
    >
      <textarea
        rows={5}
        required={!card.voice}
        maxLength={12000}
        name="answer"
        defaultValue={card.answer}
        onChange={(e) => setEdited(!sameBack(card, e.target.value))}
      />
    </Field>
  );
}

// Always re-read the card when a sheet submits: an asynchronous import,
// note edit or another sheet may have finished since the form opened.
export function saveCardEdit(l: Lesson, c: Card, question: string, answer: string, due?: string) {
  const live = getLesson(l.id);
  if (!live.cards.includes(c)) throw Error('这张卡已更新或移除，请重新打开。');
  const card = reviseCard(live, c, question, answer, due);
  change(l.id, (x) => {
    x.cards[x.cards.findIndex((a) => a.id === c.id)] = card;
  });
}

function confirmCorrection(l: Lesson, c: Card, n: Note) {
  confirmAction(
    '用这条订正替换卡背？',
    <div className="stack">
      <div className="box card-back">
        <b className="small-text sub">我的订正</b>
        <Rich lesson={l} page={c.page} text={n.text} clickable={false} />
      </div>
      <p>保留题目和历次记录，换用订正及其引用。今天从头复习，下次作答会注明已查看答案。</p>
    </div>,
    async () => {
      if (isBusy()) throw Error('请先结束录音，再更新复习卡。');
      const w = data();
      const next = adoptCorrection(findLesson(w, l.id), c, n);
      const updated = produce(w, (draft) => {
        const lesson = findLesson(draft, l.id);
        lesson.cards[lesson.cards.findIndex((a) => a.id === c.id)] = next;
        lesson.updated = Date.now();
      });
      await replaceWorkspace(w, updated, new Map(), []);
    },
    '更新并安排重练',
    false,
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
      onSubmit={(form) => saveCardEdit(l, c, c.question, String(form.get('answer')))}
    >
      <h3>{c.question}</h3>
      <BackField card={c} l={l} />
      {backCorrection(l, c) && (
        <small className="sub">改写卡背后，今天从头复习，下次会注明已查看答案。</small>
      )}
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
  compare = false,
}: {
  l: Lesson;
  c: Card;
  reply?: string;
  explanation?: string;
  compare?: boolean;
}) {
  const lessons = useData().lessons;
  const samePage = (s: Source) => Number(s.lesson === l.id && s.page === c.page);
  const refs = citationList(cardSources(l, c)).sort((a, b) => samePage(b.source) - samePage(a.source));
  const edit = reply != null;
  const correction = backCorrection(l, c);
  const checked = correction || (c.note && revisions(l).responses.has(c.note));
  const changed = c.basis?.kind === 'page' && !sameBack(c, l.slides[c.page].text);
  function row({ source: s, preview }: (typeof refs)[number], i: number) {
    const owner = lessons.find((x) => x.id === s.lesson);
    const result = resolveCitation(owner, s);
    const found = result.state === 'found';
    const outdated = owner && s.note && revisions(owner).current.has(s.note);
    return (
      <button
        key={i}
        className="cite cite-passage"
        aria-haspopup="dialog"
        onClick={() => sheet('核对来源', <CitationDetails source={s} previewOnly />)}
      >
        <span className="cite-meta">
          {outdated ? '原笔记 · 已订正' : found && s.kind === '课件' ? '课件原文' : s.kind} · P{s.page + 1}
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
    <div className={'card-check' + (checked ? ' card-checked' : '')}>
      {c.voice && <VoicePlayer l={l} voice={c.voice} />}
      <div className={edit && reply.length < 80 && c.answer.length < 80 ? 'card-compare' : 'stack'}>
        {edit && (
          <div className="box card-reply">
            <b className="small-text sub">我的回答</b>
            <div className="pre">{reply}</div>
          </div>
        )}
        <div className="box card-back">
          <div className="between wrap">
            {correction?.stale ? (
              <Badge tone="peach">旧卡背 · 待核对</Badge>
            ) : (
              <b className="small-text sub">{explanation == null ? backLabel(c, l) : '本题解析'}</b>
            )}
            {(edit || compare) && (
              <button className="link" aria-label="修改卡背" onClick={() => correctBack(l, c)}>
                <Pencil size={14} /> 修改
              </button>
            )}
          </div>
          {c.voice && !c.answer ? (
            <small className="sub">未填写核对要点。{edit && '可以点「修改」补充。'}</small>
          ) : (
            <Rich lesson={l} page={c.page} text={explanation ?? c.answer} clickable={!edit && !compare} />
          )}
          {changed && <small className="bad">本页内容已变动，请查看当前课件。</small>}
        </div>
      </div>
      {correction?.choices.map((n, i, choices) => {
        const citations = citationList(n.refs ?? []);
        return (
          <section key={n.id} className="box card-back card-correction">
            <div className="between wrap">
              <b className="small-text brand-ink">
                我的订正{choices.length > 1 && ' · ' + (i + 1) + '/' + choices.length}
              </b>
              {(edit || compare) && !c.archived && (
                <Btn
                  small
                  tone={correction.stale && choices.length === 1 ? 'accent' : 'soft'}
                  aria-haspopup="dialog"
                  aria-label={choices.length > 1 ? '用第 ' + (i + 1) + ' 条订正更新卡背' : undefined}
                  onClick={() => confirmCorrection(l, c, n)}
                >
                  用这条更新卡背
                </Btn>
              )}
            </div>
            <Rich lesson={l} page={c.page} text={n.text} clickable={false} />
            {citations.length > 0 && (
              <details className="citations card-repeat">
                <summary>我选的原文 · {citations.length} 处</summary>
                {citations.map(row)}
              </details>
            )}
          </section>
        );
      })}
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
