import { useState, useMemo, useDeferredValue } from 'react';
import { suggestQuestions } from '../questions/index.ts';
import {
  ArrowRight,
  BookCheck,
  BookOpen,
  BookOpenCheck,
  CalendarPlus,
  Check,
  ChevronRight,
  Clock3,
  Download,
  QrCode,
  Eye,
  Headphones,
  Lightbulb,
  Plus,
  RotateCcw,
  Search,
  Target,
  Trash2,
} from 'lucide-react';
import {
  allCards,
  assess,
  challenge,
  deckOf,
  defaultDeck,
  dueCards,
  fromSource,
  isObjective,
  nextVariant,
  pageCard,
  proofLabel,
  sampleCardIds,
  type ReviewDeck,
} from '../core/practice.ts';
import { passed, support } from '../journal/evidence.ts';
import {
  backCorrection,
  draftCard,
  reviewEvidence,
  reviseCard,
  sameBack,
  type CardEntry,
} from '../core/cardBack.ts';
import { BackField, CardCheck, saveCardEdit } from '../ui/CardCheck.tsx';
import { VoicePlayer } from '../voice/Player.tsx';
import { onDemand } from '../ui/onDemand.tsx';
import { clipLength, clipRange, clipTime, sameTrack, spokenPrompt } from '../core/voice.ts';
import { ObjectiveStep, QuestionPanel } from '../ui/Questions.tsx';
import { findLesson, titleOf, type Lesson, type Card, type Note, type Attempt } from '../core/model.ts';
import { clock, relativeDay, today } from '../core/time.ts';
import { timeline } from '../core/timeline.ts';
import { useData, change, getLesson } from '../core/vault.ts';
import { openLesson } from '../core/open.ts';
import {
  Btn,
  Badge,
  IconBtn,
  Field,
  Form,
  Segments,
  Row,
  Empty,
  PageHeader,
  Section,
  CourseIcon,
  Callout,
  confirmAction,
  explain,
  useLayer,
} from '../ui/common.tsx';
import { close, go, dismiss, sheet, toast, work } from '../core/navigation.ts';
import { addReview } from './Planner.tsx';
import { Rich } from '../ui/Rich.tsx';
import { pause } from '../core/media.ts';
import { recordAttempt } from '../core/grade.ts';
import { RecallFigure } from '../ui/Memory.tsx';
import '../styles/list-page.css';
import '../styles/practice.css';

export function proposals(l: Lesson, page?: number, note?: Note, objectiveOnly = false) {
  pause();
  sheet(
    objectiveOnly ? '从本页出客观题' : '从课件出题',
    <Proposals id={l.id} page={page} note={note} objectiveOnly={objectiveOnly} />,
    'l',
  );
}
function Proposals({
  id,
  page,
  note,
  objectiveOnly,
}: {
  id: string;
  page?: number;
  note?: Note;
  objectiveOnly: boolean;
}) {
  const l = findLesson(useData(), id);
  const [scope, setScope] = useState<'本页' | '整节课'>(page == null ? '整节课' : '本页');
  const [picked, choose] = useState<Set<string>>(new Set());
  const [revealed] = useState(() => new Set<string>());
  const items = useMemo(
    () =>
      suggestQuestions(l, scope === '本页' ? page : undefined, 12, timeline(l)).filter(
        (q) => !objectiveOnly || q.options,
      ),
    [scope, l, page, objectiveOnly],
  );
  const selected = items.filter((i) => picked.has(i.question));
  return (
    <Form
      className="card-form"
      label={'加入复习 · ' + selected.length}
      disabled={!selected.length}
      extra={
        !objectiveOnly && (
          <Btn small tone="quiet" onClick={() => makeCard(l, page ?? l.page, { note })}>
            自己写题 · 自评
          </Btn>
        )
      }
      onSubmit={() => {
        const cards: Card[] = selected.map(({ question, answer, page, time, ...derived }) => ({
          ...fromSource(page, time, question, answer, note),
          question,
          derived,
          support: revealed.has(question) ? 'solution' : undefined,
        }));
        change(id, (x) => {
          for (const c of cards)
            if (!x.cards.some((a) => a.question === c.question && !a.archived)) x.cards.push(c);
        });
        dismiss();
        toast('已加入 ' + cards.length + ' 张复习卡', 'ok', {
          label: '开始练习',
          fn: () => practice(getLesson(id), cards[0]),
        });
      }}
    >
      <div className="between wrap">
        <Badge tone={l.tone}>{l.title}</Badge>
        {page != null && !note && (
          <Segments
            options={['本页', '整节课']}
            label="出题范围"
            value={scope}
            onChange={(s) => {
              setScope(s);
              choose(new Set());
            }}
          />
        )}
      </div>
      {note && (
        <div className="box">
          <b>关联疑问</b>
          <p>{note.text}</p>
        </div>
      )}
      <Callout icon={BookOpenCheck}>
        {objectiveOnly
          ? '这里只列出可判定的客观题。请选能检验这条疑问的题目。'
          : '有选项的题会自动判定，其他题由你自评。只加入你选中的题。'}
      </Callout>
      {items.length === 0 &&
        (objectiveOnly ? (
          <Empty title="本页暂无新的客观题" detail="可以先回忆，等课件补充了可出题的规则再试。" />
        ) : (
          <Empty title="可用的题目依据不足" detail="补充一段定义、推导或条件，再试一次。也可以自己写题。" />
        ))}
      {items.map((item) => {
        const exists = l.cards.some((x) => x.question === item.question && !x.archived);
        return (
          <div className="box suggested" key={item.question}>
            <label className="row">
              <input
                type="checkbox"
                disabled={exists}
                checked={exists || picked.has(item.question)}
                onChange={() => {
                  const next = new Set(picked);
                  if (!next.delete(item.question)) next.add(item.question);
                  choose(next);
                }}
              />
              <b>{item.question}</b>
            </label>
            <div className="between wrap">
              <span className="sub small-text">
                {item.kind} · {item.options ? '客观题' : '自评'}
                {exists ? ' · 已加入' : ''}
              </span>
              <button
                type="button"
                className="link"
                onClick={() => openLesson(l, { page: item.page, time: item.time })}
              >
                {item.source} · P{item.page + 1}
                <ChevronRight size={14} />
              </button>
            </div>
            {item.options && (
              <div className="actions">
                {item.options.map((s, i) => (
                  <Badge tone="gray" key={i}>
                    {'ABCD'[i]}　{s}
                  </Badge>
                ))}
              </div>
            )}
            <details
              onToggle={(e) => {
                if (e.currentTarget.open) revealed.add(item.question);
              }}
            >
              <summary>查看依据与参考答案</summary>
              <p>{item.quote}</p>
              <div className="brand-ink">
                {item.key != null ? 'ABCDEF'[item.key] + ' · ' : ''}
                {item.answer}
              </div>
              <p>已查看答案，首次练习不计为独立答对。</p>
            </details>
          </div>
        );
      })}
    </Form>
  );
}
export function makeCard(l: Lesson, page: number, entry?: CardEntry) {
  return editCard(l, draftCard(l, page, entry), true);
}
function editCard(l: Lesson, c: Card, fresh = false) {
  if (c.voice) pause();
  if (!fresh && (c.voice || (c.derived?.options && challenge(l, c).question === c.question))) {
    change(l.id, (x) => {
      x.cards.find((card) => card.id === c.id)!.support = 'solution';
    });
    c = getLesson(l.id).cards.find((card) => card.id === c.id)!;
  }
  sheet(
    fresh ? '新建复习卡' : c.sample ? '编辑示例卡' : '编辑复习卡',
    <Form
      className="card-form"
      protect
      label={fresh ? '加入复习' : '保存更改'}
      onSubmit={(form) => {
        const question = String(form.get('question')).trim(),
          answer = String(form.get('answer')).trim(),
          due = String(form.get('due'));
        if (fresh) {
          const card = reviseCard(l, c, question, answer, due);
          change(l.id, (x) => {
            if (!x.cards.some((old) => old.id === card.id)) x.cards.push(card);
          });
        } else saveCardEdit(l, c, question, answer, due);
        toast((fresh ? '已加入' : '已更新') + ' · ' + relativeDay(due) + '复习', 'ok', {
          label: '查看',
          fn: () => go('review'),
        });
      }}
    >
      <Badge tone={l.tone}>
        {l.course} · P{c.page + 1}
        {l.audio && !c.voice && ' · ' + clock(c.time)}
      </Badge>
      {c.voice && (
        <>
          <VoicePlayer l={l} voice={c.voice} />
          <small className="sub">已打开卡背，下次练习会注明已查看答案。</small>
        </>
      )}
      {c.figure && <Callout>练习时将先遮住选区，写下回忆后即可核对原图。区域会随本张卡保存。</Callout>}
      {isObjective(c) && (
        <Callout>
          更改题目或卡背后，本卡会改为自评回忆，避免选项与题目不一致。
          {c.support === 'solution' ? '下次作答会注明已查看答案。' : ''}
        </Callout>
      )}
      <Field label={c.topic ? '知识点' : '合上原文时看到的问题'}>
        <textarea rows={2} data-focus required maxLength={1800} name="question" defaultValue={c.question} />
      </Field>
      <BackField card={c} l={l} />
      {!fresh && backCorrection(l, c) && (
        <small className="sub">关联笔记有订正。改写卡背后，会从所选日期重新复习，下次注明已查看答案。</small>
      )}
      <Field label="复习日期">
        <input type="date" name="due" required defaultValue={c.due} />
      </Field>
    </Form>,
  );
}
export function practice(lesson: Lesson, card?: Card, returnToReview = false) {
  pause();
  const l = getLesson(lesson.id);
  const c = card ? l.cards.find((x) => x.id === card.id) : pageCard(l, l.page);
  if (!c) {
    const text = l.slides[l.page].text;
    if (!text) return makeCard(l, l.page);
    const tmp = draftCard(l, l.page, {
      time: l.pos,
      question: '复述「' + l.slides[l.page].title + '」的前提、结论，再举一个例子。',
    });
    change(l.id, (x) => {
      x.cards.push(tmp);
    });
    return practice(l, tmp);
  }
  const title = c.voice ? '原声卡 · 自评' : isObjective(c) ? '客观题练习' : '闭卷回忆 · 自评';
  sheet(
    (c.sample ? '示例卡 · ' : '') + title,
    <Challenge id={l.id} card={c.id} returnToReview={returnToReview} />,
    'm',
  );
}
function Challenge({ id, card, returnToReview }: { id: string; card: string; returnToReview: boolean }) {
  const key = useLayer(),
    w = useData(),
    l = findLesson(w, id),
    c = l.cards.find((x) => x.id === card)!;
  // Keep the actual variant after grading; the self-review editor may only
  // change the back of the current card.
  const [{ initial, pending, prior }] = useState(() => ({
    initial: challenge(l, c),
    pending: !!backCorrection(l, c),
    prior: c.support,
  }));
  const task = initial.options ? initial : challenge(l, c);
  const cloze = c.voice && spokenPrompt(task.question);
  const stale = backCorrection(l, c)?.stale;
  const revised = pending && !sameBack(c, initial.explanation) && c.support === 'solution';
  const [selected, select] = useState(-1),
    [draft, setDraft] = useState(''),
    [hint, showHint] = useState(c.support === 'hint'),
    [reveal, setReveal] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof assess>>();
  const [revisit, expand] = useState(false);
  // Peeking and exiting before grading must not count as unaided on a
  // retry. For this one attempt use the help received before the flip.
  const supportAtAnswer = reveal && c.voice ? (prior ?? (hint ? 'hint' : undefined)) : c.support;
  function flip() {
    if (c.voice && c.support !== 'solution')
      change(id, (x) => {
        x.cards.find((a) => a.id === card)!.support = 'solution';
      });
    setReveal(true);
  }
  function grade(correct: boolean) {
    const live = getLesson(id);
    if (
      result ||
      revised ||
      live.attempts !== l.attempts ||
      !live.cards.includes(c) ||
      backCorrection(live, c)?.stale
    )
      return;
    const record = assess(
      { ...c, support: supportAtAnswer },
      task,
      task.options?.[selected] ?? draft,
      correct,
      hint,
    );
    recordAttempt(id, card, record);
    setResult(record);
  }
  const next = result && dueCards(w.lessons, today(), deckOf(c)).find((x) => x.c.id !== card);
  const ok = result?.passed;
  const linked = c.note ? l.notes.find((n) => n.id === c.note && n.type === 'question') : undefined;
  const different = !!result && nextVariant(l, c, task);
  const tryAgain = !ok && different;
  function help() {
    if (!c.support)
      change(id, (x) => {
        x.cards.find((a) => a.id === card)!.support = 'hint';
      });
    showHint(true);
  }
  const origin = () => openLesson(l, { time: sameTrack(l, c) ? c.time : undefined, page: c.page });
  if (result)
    return (
      <div className="stack">
        <div className={'grade-result ' + (result.attempt.self ? 'self' : ok ? 'pass' : '')}>
          <span>{ok ? <Check /> : <RotateCcw />}</span>
          <div>
            <h2>
              {result.attempt.self
                ? result.attempt.correct
                  ? '已记录你的自评'
                  : '自评有遗漏'
                : ok
                  ? proofLabel(l.attempts, result.attempt)
                  : result.attempt.correct
                    ? result.attempt.support === 'solution'
                      ? '对照答案完成'
                      : '在提示下完成'
                    : '再看看这个条件'}
            </h2>
            <p>
              {ok
                ? result.early
                  ? '本次加练不改期，仍在' + relativeDay(result.due) + '复习。'
                  : '下次复习 · ' + relativeDay(result.due)
                : tryAgain
                  ? '换个情境，不看提示再试一次。'
                  : result.attempt.correct
                    ? '明天再试一次，先不借助提示。'
                    : '已经留在复习队列，可以回到当时的课堂。'}
            </p>
          </div>
        </div>
        {task.options && (
          <div className="small-text stack">
            <p className="sub">你的选择：{task.options[selected]}</p>
            <b className="good">正确答案：{task.options[task.key!]}</b>
          </div>
        )}
        {task.options ? (
          <CardCheck l={l} c={c} explanation={task.explanation} />
        ) : (
          <details className="card-repeat" onToggle={(e) => expand(e.currentTarget.open)}>
            <summary>再看卡背和课堂资料</summary>
            {(!c.voice || revisit) && <CardCheck l={l} c={c} />}
          </details>
        )}
        <Row
          icon={BookOpen}
          title={l.slides[c.page].title}
          sub={
            (l.sample ? '回到示例课 · P' : '回到课堂 · P') +
            (c.page + 1) +
            (l.audio && sameTrack(l, c) ? ' · ' + (c.voice ? clipTime(c.voice.from) : clock(c.time)) : '')
          }
          onClick={origin}
        />
        {linked && (
          <div className="box stack">
            <small className="sub">回到当时的疑问</small>
            <p>{linked.text}</p>
            {result.attempt.self && (
              <div className="between wrap">
                <small className="sub">自评不计入客观题验证</small>
                <ObjectiveStep l={l} n={linked} />
              </div>
            )}
            {ok && !linked.solved && (
              <Btn
                tone="soft"
                icon={Check}
                onClick={() =>
                  change(l.id, (x) => {
                    const n = x.notes.find((v) => v.id === linked.id)!;
                    n.solved = true;
                    n.updated = Date.now();
                  })
                }
              >
                手动标为已解决
              </Btn>
            )}
            {linked.solved && <small className="good">已标记为解决</small>}
          </div>
        )}
        <div className="between wrap">
          <Btn onClick={() => addReview(l, c)} icon={CalendarPlus}>
            {result.due <= today(1) ? '明天复测' : '安排复测'}
          </Btn>
          <Btn
            tone="accent"
            icon={ArrowRight}
            onClick={() => {
              close(key);
              if (tryAgain) practice(l, c, returnToReview);
              else if (next && !returnToReview) practice(next.l, next.c);
            }}
          >
            {tryAgain ? '换道题试试' : returnToReview ? '回到复盘' : next ? '练下一张' : '完成'}
          </Btn>
        </div>
      </div>
    );
  return (
    <div className={'stack challenge' + (reveal ? ' revealed' : '')}>
      {(!reveal || supportAtAnswer) && (
        <div className="between wrap">
          <Badge tone={l.tone}>{l.course}</Badge>
          <small className="sub">
            {task.label} · {supportAtAnswer === 'solution' ? '已查看答案' : hint ? '已使用提示' : '无提示'}
          </small>
        </div>
      )}
      <h3 aria-label={cloze}>{task.question}</h3>
      {c.voice && !reveal && (
        <div className="vc-prompt">
          <Headphones size={19} />
          <span>
            {c.voice.audio
              ? (cloze ? '先补全原句，再听 ' : '先写下你的解释，再听 ') + clipLength(c.voice) + '原声核对。'
              : '原录音已移除，仍可对照卡背和课件。'}
          </span>
        </div>
      )}
      {c.figure && <RecallFigure lesson={l} card={c} reveal={reveal} />}
      {task.options ? (
        <div role="group" aria-label="选项" className="answers">
          {task.options.map((o, i) => (
            <button key={i} type="button" onClick={() => select(i)} aria-pressed={selected === i}>
              <b>{'ABCDEF'[i]}</b>
              {o}
            </button>
          ))}
        </div>
      ) : (
        !reveal && (
          <Field label={cloze ? '填入的词' : '你的解释'}>
            <textarea
              data-focus
              rows={4}
              maxLength={1850}
              placeholder={cloze ? '写下空缺的词，也可以补上你的理解。' : '先写下记得的内容，不用追求完整。'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </Field>
        )
      )}
      {hint && (
        <Callout icon={Lightbulb} tone="peach">
          {task.hint}
        </Callout>
      )}
      {reveal ? (
        <>
          <CardCheck l={l} c={c} reply={draft} />
          {revised ? (
            <>
              <small role="status" className="sub">
                已更新卡背，今天重练。本次回答不计自评。
              </small>
              <div className="between wrap">
                <Btn onClick={() => close(key)}>完成</Btn>
                <Btn
                  tone="accent"
                  icon={RotateCcw}
                  onClick={() => {
                    close(key);
                    practice(l, c);
                  }}
                >
                  重新练习
                </Btn>
              </div>
            </>
          ) : stale ? (
            <small className="sub">
              {c.archived ? '请先恢复复习卡，再采用订正。' : '旧卡背暂不自评。请先采用订正或手动修改。'}
            </small>
          ) : (
            <>
              <small className="sub">按翻开前的回答自评，不计入客观题答对数。</small>
              <div className="between wrap">
                <Btn onClick={() => grade(false)} icon={RotateCcw}>
                  有遗漏
                </Btn>
                <Btn tone="accent" onClick={() => grade(true)} icon={Check}>
                  {supportAtAnswer === 'solution' ? '看过答案后能解释' : hint ? '提示后能解释' : '能独立解释'}
                </Btn>
              </div>
            </>
          )}
        </>
      ) : (
        <div className="between wrap">
          <Btn tone="quiet" icon={Lightbulb} disabled={hint} onClick={help}>
            {hint ? '已使用提示' : '给我提示'}
          </Btn>
          <Btn
            tone="accent"
            icon={task.options ? Check : Eye}
            disabled={task.options ? selected < 0 : !draft.trim()}
            onClick={() => (task.options ? grade(selected === task.key) : flip())}
          >
            {task.options ? '提交答案' : c.figure ? '对照原文' : c.voice?.audio ? '翻开听原声' : '翻开卡背'}
          </Btn>
        </div>
      )}
    </div>
  );
}

const CardBookmark = onDemand(() => import('../listen/Bookmarks.tsx'));
export function cardInfo(l: Lesson, c: Card) {
  if (c.voice) pause();
  sheet(c.voice ? '原声卡详情' : c.sample ? '示例卡详情' : '复习卡详情', <CardInfo id={l.id} card={c.id} />);
}
function CardInfo({ id, card }: { id: string; card: string }) {
  const w = useData(),
    l = findLesson(w, id),
    c = l.cards.find((c) => c.id === card)!;
  const log = l.attempts.filter((a) => a.card === card).reverse();
  const [compare, setCompare] = useState(false);
  const [listen, showAudio] = useState(false);
  const correction = backCorrection(l, c);
  return (
    <div className="stack card-info">
      <div className="row wrap">
        <Badge tone={l.tone}>{l.course}</Badge>
        <Badge tone={correction ? 'peach' : 'gray'}>{reviewEvidence(l, c)}</Badge>
        <span className="grow" />
        <IconBtn
          label={c.archived ? '恢复复习卡' : '移出队列'}
          icon={c.archived ? RotateCcw : Trash2}
          onClick={() =>
            confirmAction(
              c.archived ? '恢复复习卡？' : '移出复习队列？',
              '会保留已有练习记录。',
              () => {
                change(id, (x) => {
                  x.cards.find((a) => a.id === card)!.archived = !c.archived;
                });
                dismiss();
              },
              c.archived ? '恢复' : '移出',
              !c.archived,
            )
          }
        />
      </div>
      <h2 aria-label={c.voice && spokenPrompt(c.question)}>{c.question}</h2>
      {c.voice &&
        (listen || !c.voice.audio ? (
          <VoicePlayer l={l} voice={c.voice} />
        ) : (
          <div className="vc-overview">
            <div className="between wrap">
              <b>
                {clipRange(c.voice)} · {clipLength(c.voice)}
              </b>
              <Btn
                tone="soft"
                small
                icon={Headphones}
                onClick={() => {
                  change(id, (x) => {
                    x.cards.find((a) => a.id === card)!.support = 'solution';
                  });
                  showAudio(true);
                }}
              >
                先听原声
              </Btn>
            </div>
            <small className="sub">提前试听或编辑卡背，下次练习会注明已查看答案。</small>
          </div>
        ))}
      {correction && (
        <>
          <Btn tone="soft" aria-expanded={compare} onClick={() => setCompare(!compare)}>
            {compare ? '收起对照' : '对照卡背和我的订正'}
          </Btn>
          {compare && <CardCheck l={l} c={c} compare />}
        </>
      )}
      <Row
        icon={BookOpen}
        title={l.slides[c.page].title}
        sub={
          'P' +
          (c.page + 1) +
          (l.audio && sameTrack(l, c) ? ' · ' + (c.voice ? clipTime(c.voice.from) : clock(c.time)) : '') +
          ' · 回看课堂'
        }
        onClick={() => openLesson(l, { page: c.page, time: sameTrack(l, c) ? c.time : undefined })}
      />
      <div className="actions">
        <Btn
          icon={BookOpenCheck}
          tone="accent"
          onClick={() => {
            setCompare(false);
            practice(l, c);
          }}
        >
          开始练习
        </Btn>
        <Btn icon={CalendarPlus} onClick={() => addReview(l, c)}>
          安排日程
        </Btn>
        <Btn tone="quiet" onClick={() => editCard(l, c)}>
          编辑
        </Btn>
      </div>
      {c.voice?.audio && (
        <div className="vc-share-options">
          <button
            className="vc-export-link"
            type="button"
            aria-haspopup="dialog"
            onClick={() => work(async () => (await import('../voice/Export.tsx')).exportVoice(l, c))}
          >
            <Download size={16} />
            导出单张原声卡
            <small>离线 HTML</small>
          </button>
          {c.voice.to - c.voice.from >= 30 && (
            <button
              className="vc-export-link"
              type="button"
              aria-haspopup="dialog"
              onClick={() => c.voice && sheet('声音书签', <CardBookmark l={l} voice={c.voice} />)}
            >
              <QrCode size={16} />
              生成声音书签
              <small>二维码 · 不含原音</small>
            </button>
          )}
        </div>
      )}
      {log.length > 0 && (
        <div>
          <Section title="练习记录" count={log.length} />
          {log.map((a) => (
            <AttemptRow key={a.id} l={l} a={a} sample={c.sample} />
          ))}
        </div>
      )}
    </div>
  );
}
function AttemptRow({ l, a, sample }: { l: Lesson; a: Attempt; sample?: boolean }) {
  return (
    <Row
      title={<span className="clamp">{a.question}</span>}
      sub={
        (sample ? '示例卡 · ' : '') +
        relativeDay(a.day) +
        ' · ' +
        (a.self ? '自评' : '客观题') +
        (a.support === 'solution' ? ' · 已阅答案' : a.hint ? ' · 看过提示' : ' · 无提示')
      }
      lead={
        <Badge tone={a.correct && !a.hint ? 'jade' : 'peach'}>
          {a.correct
            ? a.support === 'solution'
              ? '对照答案'
              : a.hint
                ? '借助提示'
                : a.self
                  ? '自评通过'
                  : '答对'
            : '待回看'}
        </Badge>
      }
      onClick={() =>
        sheet(
          sample ? '示例卡 · 练习记录' : '练习记录',
          <div className="stack">
            <Badge tone={a.correct && !a.hint ? 'jade' : 'peach'}>{proofLabel(l.attempts, a)}</Badge>
            <h3 aria-label={spokenPrompt(a.question)}>{a.question}</h3>
            <small className="sub">你的回答</small>
            <p className="pre">{a.prompt}</p>
            {a.correctChoice && <b className="good">正确选项：{a.correctChoice}</b>}
            <small className="sub">{a.self ? '作答时的卡背' : '本题解析'}</small>
            {a.answer ? (
              <Rich lesson={l} page={a.page} text={a.answer} />
            ) : (
              <p className="sub">本次没有文字卡背。</p>
            )}
            <Btn onClick={() => openLesson(l, { page: a.page })}>回到 P{a.page + 1}</Btn>
          </div>,
        )
      }
    />
  );
}
export function ReviewList({
  limit,
  day = today(),
  deck: selected,
  all = false,
  archived = false,
}: {
  limit?: number;
  day?: string;
  deck?: ReviewDeck;
  all?: boolean;
  archived?: boolean;
}) {
  const w = useData();
  const deck = selected ?? defaultDeck(w.lessons);
  const list = archived
    ? w.lessons.flatMap((l) => l.cards.filter((c) => c.archived && deckOf(c) === deck).map((c) => ({ c, l })))
    : all
      ? allCards(w.lessons).filter(({ c }) => deckOf(c) === deck)
      : dueCards(w.lessons, day, deck);
  if (!list.length) {
    const later = !all && w.lessons.some((l) => l.cards.some((c) => !c.archived && deckOf(c) === deck));
    return (
      <Empty
        icon={BookCheck}
        title={archived ? '还没有移出的复习卡' : later ? '今天没有到期的卡片' : '当前队列是空的'}
        detail={
          archived
            ? '移出后可以在这里恢复。'
            : later
              ? '想提前练习？可以在「全部」里选卡。'
              : deck === '示例卡'
                ? '可在「已移出」里恢复示例卡。'
                : '点「从课件出题」，或从笔记、答疑里创建复习卡。'
        }
      />
    );
  }
  return (
    <div className="review-list">
      {list.slice(0, limit).map(({ c, l }) => (
        <div className="review-row" key={c.id}>
          <button className="review-source" onClick={() => cardInfo(l, c)}>
            {c.voice ? (
              <span className="vc-kind" title={'原声卡 · ' + clipLength(c.voice)}>
                <Headphones size={18} />
                <span>原声卡</span>
                <span className="vc-sr">{clipLength(c.voice)}</span>
              </span>
            ) : (
              <CourseIcon lesson={l} size={42} />
            )}
            <div className="item-text">
              <b className="clamp">{c.question}</b>
              <small className="cut">
                <span className="card-origin">
                  {c.sample ? '示例卡 · ' : l.sample ? '示例课 · ' : ''}
                  {l.course}
                </span>
                <span>
                  <span className="meta-separator"> · </span>P{c.page + 1} · {reviewEvidence(l, c)}
                </span>
              </small>
            </div>
          </button>
          {all && (
            <small className={'due-tag ' + (c.due < today() ? 'bad' : 'sub')}>{relativeDay(c.due)}</small>
          )}
          {archived ? (
            <Btn tone="quiet" small onClick={() => cardInfo(l, c)}>
              查看
            </Btn>
          ) : (
            <Btn tone="soft" small onClick={() => practice(l, c)}>
              练习
              <ChevronRight size={13} />
            </Btn>
          )}
        </div>
      ))}
    </div>
  );
}
function ReviewMaterials({ onPick }: { onPick: (l: Lesson) => void }) {
  const { lessons } = useData();
  const [query, type] = useState('');
  const terms = useDeferredValue(query).toLowerCase().trim();
  const matches = terms ? lessons.filter((l) => titleOf(l).toLowerCase().includes(terms)) : lessons;
  return (
    <div className="review-materials">
      {lessons.length > 6 && (
        <div className="input-search">
          <Search size={17} />
          <input
            type="search"
            placeholder="查找课程或课堂"
            aria-label="查找课程或课堂"
            value={query}
            onChange={(e) => type(e.target.value)}
          />
        </div>
      )}
      {matches.map((l) => (
        <Row
          key={l.id}
          title={l.title}
          sub={l.course + ' · ' + l.slides.length + ' 页' + (l.sample ? ' · 示例课' : '')}
          lead={<CourseIcon lesson={l} />}
          onClick={() => onPick(l)}
        />
      ))}
      {!matches.length && <p className="sub">没有匹配的课堂</p>}
    </div>
  );
}
export default function Review() {
  const w = useData();
  const [selected, choose] = useState<ReviewDeck>('我的卡');
  const samples = sampleCardIds(w.lessons);
  const initial = defaultDeck(w.lessons);
  const mixed = initial === '我的卡' && samples.size > 0;
  const deck = mixed ? selected : initial;
  const cards = dueCards(w.lessons, today(), deck);
  const attempts = w.lessons
    .flatMap((l) =>
      l.attempts.filter((a) => samples.has(a.card) === (deck === '示例卡')).map((a) => ({ l, a })),
    )
    .sort((x, y) => y.a.answerAt - x.a.answerAt);
  const independent = attempts.filter(({ a }) => passed(a));
  const [mode, setMode] = useState<'待复习' | '全部' | '记录' | '已移出'>('待复习');
  const first = cards[0];
  function fromSlides() {
    sheet(
      '选择出题课堂',
      <ReviewMaterials
        onPick={(l) => {
          choose('我的卡');
          proposals(l);
        }}
      />,
    );
  }
  function choosePage(l: Lesson) {
    sheet(
      '选择课件页',
      <>
        {l.slides.map((s, i) => (
          <Row
            key={i}
            lead={<Badge>P{i + 1}</Badge>}
            title={s.title}
            onClick={() => {
              choose('我的卡');
              dismiss();
              makeCard(l, i);
            }}
          />
        ))}
      </>,
    );
  }
  if (!w.lessons.length)
    return (
      <div className="page list-page review-page">
        <PageHeader title="复习" />
        <section className="surface pad">
          <Empty icon={BookOpen} title="还没有课件" detail="导入课件或新建课堂后就能制作复习卡。">
            <Btn tone="accent" icon={ArrowRight} onClick={() => go('library')}>
              前往课程
            </Btn>
          </Empty>
        </section>
      </div>
    );
  return (
    <div className="page list-page review-page">
      <PageHeader title="复习">
        <Btn icon={BookOpenCheck} tone="accent" onClick={fromSlides}>
          从课件出题
        </Btn>
        <Btn icon={Plus} onClick={() => sheet('从课件创建复习卡', <ReviewMaterials onPick={choosePage} />)}>
          复习卡
        </Btn>
      </PageHeader>
      {mixed && (
        <Segments
          className="review-decks"
          label="复习卡来源"
          options={['我的卡', '示例卡']}
          value={deck}
          onChange={choose}
        />
      )}
      <section className={'surface review-hero' + (attempts.length ? '' : ' untried')}>
        <div>
          <div className="row sub">
            <BookOpenCheck size={19} />
            今日可练
          </div>
          <div className="review-big">
            {cards.length}
            <span> 张{deck === '示例卡' ? '示例卡' : '复习卡'}</span>
          </div>
          {first ? (
            <Btn tone="accent" onClick={() => practice(first.l, first.c)}>
              开始练习
              <ArrowRight size={16} />
            </Btn>
          ) : (
            <Btn tone="soft" onClick={() => go('library')}>
              回到课程
            </Btn>
          )}
        </div>
        <div className="stat-block">
          <span>独立答对</span>
          <b>{independent.length}</b>
          <small>客观题 · 无提示</small>
        </div>
        <div className="stat-block">
          <span>辅助作答</span>
          <b>{attempts.filter((x) => support(x.a)).length}</b>
          <small>提示或答案</small>
        </div>
        <div className="stat-block">
          <span>自评记录</span>
          <b>{attempts.filter((x) => x.a.self).length}</b>
          <small>闭卷回忆</small>
        </div>
      </section>
      <div className="equal-side">
        <section className="surface pad">
          <Segments
            className="list-tabs"
            label="复习队列"
            value={mode}
            options={['待复习', '全部', '记录', '已移出']}
            onChange={setMode}
          />
          {mode === '记录' ? (
            <div className="attempts">
              {attempts.length ? (
                attempts.map(({ a, l }) => <AttemptRow a={a} l={l} sample={deck === '示例卡'} key={a.id} />)
              ) : (
                <Empty title="尚未练习" icon={Target} />
              )}
            </div>
          ) : (
            <ReviewList deck={deck} all={mode === '全部'} archived={mode === '已移出'} />
          )}
        </section>
        <div className="stack">
          <QuestionPanel deck={mixed ? deck : undefined} />
          <section className="surface pad">
            <Section title="课件回忆" icon={BookOpen} />
            <ReviewMaterials onPick={(l) => openLesson(l, { study: true })} />
          </section>
          <button
            className="callout tone-iris how-spaced"
            onClick={() =>
              explain(
                '复习日期的安排',
                <>
                  <p>
                    到期后无提示答对或自评通过，下一次间隔依次变为 1、3、7、14、30、60
                    天。提前加练通过会保留原日期和间隔。
                  </p>
                  <p>答错或自评有遗漏，今天再练。借助提示或答案完成，明天再练。这两种情况都会重置间隔。</p>
                  <p>只有无提示答对客观题才计入「独立答对」。日程提醒按你手动安排的时间触发。</p>
                </>,
              )
            }
          >
            <Clock3 size={18} />
            复习日期是怎么算的？
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
