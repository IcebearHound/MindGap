import { useRef, useState } from 'react';
import { AudioLines, Check, Headphones, Plus, SquareStack } from 'lucide-react';
import { draftCard, reviseCard } from '../core/cardBack.ts';
import { type Card, type Lesson, type Note, type Cue } from '../core/model.ts';
import { isBusy, pause } from '../core/media.ts';
import { sheet, toast } from '../core/navigation.ts';
import { excerpt, relativeDay, today } from '../core/time.ts';
import { pageOf, segmentAt } from '../core/timeline.ts';
import { change, flush, getLesson } from '../core/vault.ts';
import { clipLength, matchingVoice, matchesRecording, recording, type Selection } from '../core/voice.ts';
import { cardInfo, practice } from '../screens/Practice.tsx';
import { Field, Form } from '../ui/common.tsx';
import { linkedRecall, promptFor, type Cut } from '../rewind/session.ts';
import { ClipView, useClip } from './Player.tsx';
import { cueReference, forCue } from './cue.ts';
import { Words } from './Words.tsx';

type Props = { l: Lesson; clip: Selection } & (
  { n: Note; cue?: never; page?: never } | { n?: never; cue?: Cue; page: number }
);

function Create({ l, n, cue, page: cuePage, clip }: Props) {
  const load = useClip(l, clip);
  const [ready, enable] = useState(false);
  const [question, ask] = useState(() => (n ? excerpt(promptFor(l, n), 1800) : ''));
  const [back, write] = useState('');
  const [date, schedule] = useState(today());
  const pending = useRef<Card | undefined>(undefined);
  const page = n ? pageOf(l, n) : cuePage;
  const trackPage = segmentAt(l, clip.from / 10).page;
  const previous = n && linkedRecall(l, n);
  async function save(form: FormData) {
    if (!load.ready || !ready) throw Error('请等原声载入后再保存。');
    const live = getLesson(l.id);
    if (
      live.audio !== l.audio ||
      live.duration !== l.duration ||
      live.files !== l.files ||
      (n
        ? !live.notes.includes(n) || pageOf(live, n) !== page
        : (cue && !live.cues.includes(cue)) || live.slides[page] !== l.slides[page])
    )
      throw Error('课堂录音、转写或疑问已变化，请重新选段。');
    recording(live, clip);
    if (clip.audio && !matchesRecording(live, clip.audio, load.ready.voice.stamp))
      throw Error('录音内容已改变，请在「课堂文件」核对并补回原件。');
    const match = matchingVoice(live, n?.id, clip);
    if (match && match.id !== pending.current?.id) throw Error('这个选段已经加入复习。');
    const base =
      pending.current ??
      draftCard(live, page, {
        note: n,
        answer: '',
        voice: load.ready.voice,
        basis: { kind: 'note', refs: cue ? [cueReference(live, page, cue)] : [] },
      });
    const card = reviseCard(live, base, String(form.get('question')), String(form.get('answer')), date);
    change(l.id, (x) => {
      const index = x.cards.findIndex((c) => c.id === card.id);
      if (index < 0) x.cards.push(card);
      else x.cards[index] = card;
    });
    pending.current = card;
    await flush();
    toast('已存为原声卡 · ' + relativeDay(date) + '复习', 'ok', {
      label: '练习',
      fn: () => practice(getLesson(l.id), card, true),
    });
  }
  return (
    <Form
      label="加入复习"
      className="voice-create"
      extra={
        <label className="vc-due">
          <span>复习日期</span>
          <input
            type="date"
            required
            name="due"
            value={date}
            onChange={(e) => schedule(e.currentTarget.value)}
          />
        </label>
      }
      protect
      dirty={!!back}
      icon={Plus}
      onSubmit={save}
      disabled={!ready || !load.ready || !question.trim()}
    >
      <div>
        <div className="vc-lesson">
          <Headphones size={16} />
          <span className="cut">{l.title}</span> · P{page + 1}
        </div>
        <ClipView l={l} load={load} clip={clip} onReady={enable} />
        {trackPage !== page && (
          <p className="small-text sub">
            问题固定在 P{page + 1}，选段时间对应 P{trackPage + 1}。
          </p>
        )}
      </div>
      {cue && (
        <Words
          l={l}
          page={page}
          cue={cue}
          question={question}
          answer={back}
          fill={(q, a) => {
            ask(q);
            write(a);
          }}
        />
      )}
      <Field label={n ? '先回答这个问题' : '回忆题目'}>
        <textarea
          rows={2}
          required
          name="question"
          maxLength={1800}
          placeholder={!n ? '听到这句话，你想记住什么？' : undefined}
          value={question}
          onChange={(e) => ask(e.currentTarget.value)}
        />
      </Field>
      <div>
        <Field label="核对要点（选填）" hint="翻开卡背后才能听原声。">
          <textarea
            rows={2}
            placeholder="只想用这段录音核对，可以留空"
            name="answer"
            maxLength={12000}
            value={back}
            onChange={(e) => write(e.currentTarget.value)}
          />
        </Field>
        {previous && !back && (
          <button
            className="link vc-fill"
            type="button"
            onClick={() => {
              write(previous.text.slice(0, 12000));
            }}
          >
            填入上次保存的解释
          </button>
        )}
      </div>
      <small className="sub">与原课堂共用录音，无需再存一份。</small>
    </Form>
  );
}

export function fromPassage(l: Lesson, clip: Selection) {
  if (isBusy()) return toast('请先结束录音，再从选段制卡。', 'info');
  const match = matchingVoice(l, undefined, clip);
  if (match) return cardInfo(l, match);
  pause();
  const page = segmentAt(l, clip.from / 10).page;
  sheet('把这句存为原声卡', <Create l={l} clip={clip} page={page} />, 'm');
}

export function fromCue(l: Lesson, page: number, cue: Cue) {
  if (isBusy()) return toast('请先结束录音，再从转写制卡。', 'info');
  const { clip, reason } = forCue(l, cue);
  if (!clip) return toast(reason ?? '这句转写无法制卡。', 'info');
  const match = matchingVoice(l, undefined, clip);
  if (match) return cardInfo(l, match);
  pause();
  sheet('用这句转写做原声卡', <Create l={l} cue={cue} page={page} clip={clip} />, 'm');
}

export function SaveVoice({ l, n, cut, selected }: { l: Lesson; n: Note; cut: Cut; selected: boolean }) {
  if (!l.audio || cut.to - cut.from < 4) return null;
  const clip: Selection = { audio: l.audio, duration: l.duration, from: cut.from, to: cut.to };
  const match = matchingVoice(l, n.id, clip);
  return (
    <button
      className={'vc-save' + (match ? ' vc-saved' : '')}
      type="button"
      aria-haspopup="dialog"
      onClick={() =>
        match ? cardInfo(l, match) : sheet('存为原声卡', <Create l={l} n={n} clip={clip} />, 'm')
      }
    >
      <span>
        {match ? <Check size={16} /> : <AudioLines size={16} />}
        {selected ? '选段' : '整段'} · {clipLength(clip)}
      </span>
      <strong>
        <SquareStack size={16} />
        {match ? '查看原声卡' : '存为原声卡'}
      </strong>
    </button>
  );
}
