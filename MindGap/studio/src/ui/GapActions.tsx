import { useState } from 'react';
import { CircleHelp, GitFork, NotebookPen, Search } from 'lucide-react';
import { checkOriginals } from '../lookup/open.tsx';
import { isBusy, pause } from '../core/media.ts';
import { close, requestClose, sheet, toast, work } from '../core/navigation.ts';
import { excerpt, precise } from '../core/time.ts';
import { data, flush, getLesson, replaceWorkspace } from '../core/vault.ts';
import { wasHint } from '../intelligence/reteach.ts';
import { ask } from './Chat.tsx';
import { showNote } from './Notes.tsx';
import { Badge, Btn, Field, Form, Row, useLayer } from './common.tsx';
import { personalAtTurn, prepareGap, questionFor, type Addition, type Target } from './gap.ts';
import '../styles/gaps.css';

async function save(target: Target, addition: Addition) {
  await flush();
  if (isBusy()) throw Error('请先保存正在进行的录音。');
  const w = data();
  const { next, note } = prepareGap(w, target, addition);
  // Publish to the in-memory lesson only after IndexedDB has committed.
  if (next !== w) await replaceWorkspace(w, next, new Map(), []);
  return { note, existing: next === w };
}

function follow({ lesson, turn }: Target, repeat: boolean) {
  const l = getLesson(lesson.id);
  const h = l.history.find((t) => t.id === turn.id);
  if (!h || !l.slides[h.page]) return toast('原问题或课件已移除。', 'info');
  ask(l, h.page, repeat ? h.question : '', {
    parentId: h.id,
    time: h.time,
    note: h.note,
    hint: wasHint(h),
  });
}

export function GapActions(target: Target) {
  const { lesson: l, turn: h } = target;
  const [marking, setMarking] = useState(false);
  const question = questionFor(l, h);
  const compare = h.mode.startsWith('出处对照');
  const readable = !compare && (l.cues.length > 0 || l.slides.some((s) => s.text.trim()));
  const repeat = !compare && l.notes.some((n) => personalAtTurn(l, h, n));
  async function mark() {
    if (question) return showNote(l, question.id);
    setMarking(true);
    try {
      const { existing } = await save(target, { type: 'question' });
      toast(existing ? '这道题已在「疑问追踪」中。' : '已加入「疑问追踪」。');
    } finally {
      setMarking(false);
    }
  }
  return (
    <div className={'actions gap-actions' + (readable ? ' gap-review' : '')}>
      {!compare && (
        <Btn
          icon={NotebookPen}
          tone="accent"
          disabled={marking}
          aria-haspopup="dialog"
          onClick={() => {
            if (isBusy()) return toast('请先保存录音，再补充依据。', 'info');
            pause();
            sheet('补充依据', <GapNote {...target} />);
          }}
        >
          补充依据
        </Btn>
      )}
      {readable && (
        <Btn
          tone="soft"
          icon={Search}
          disabled={marking}
          aria-haspopup="dialog"
          onClick={() => checkOriginals(l.id, h)}
        >
          查本课原文
        </Btn>
      )}
      <Btn tone={compare ? 'accent' : undefined} icon={CircleHelp} spin={marking} onClick={() => work(mark)}>
        {question ? '查看疑问' : '记为疑问'}
      </Btn>
      <Btn tone="quiet" disabled={marking} onClick={() => follow(target, repeat)}>
        {repeat ? '再问原题' : '追问'}
      </Btn>
    </div>
  );
}

function GapNote(target: Target) {
  const { lesson: l, turn: h } = target;
  const [saved, setSaved] = useState<Awaited<ReturnType<typeof save>>>();
  const [busy, setBusy] = useState(false);
  const id = useLayer();
  const place = 'P' + (h.page + 1) + ' · ' + precise(h.time);
  if (saved)
    return (
      <div className="stack gap-note">
        <b role="status" className="good">
          {saved.existing ? '这里已有相同笔记，未重复保存' : '已保存个人课堂笔记'}
        </b>
        <Row
          icon={NotebookPen}
          title={<span className="clamp">{saved.note.text}</span>}
          sub={place + ' · 查看笔记'}
          onClick={() => {
            close(id);
            showNote(l, saved.note.id);
          }}
        />
        <p className="sub">原题会自动填好。发送后，新回答会保存在原问题下。</p>
        <div className="actions">
          <Btn onClick={requestClose}>稍后再问</Btn>
          <Btn
            icon={GitFork}
            tone="accent"
            onClick={() => {
              close(id);
              follow(target, true);
            }}
          >
            再问原题
          </Btn>
        </div>
      </div>
    );
  return (
    <Form
      className="gap-note"
      protect
      label="保存笔记"
      extra={<Btn onClick={requestClose}>取消</Btn>}
      onSubmit={async (fd) => {
        setBusy(true);
        try {
          setSaved(await save(target, { type: 'note', text: String(fd.get('text') ?? '') }));
          return false;
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="source-title">
        <Badge tone={l.tone}>{place}</Badge>
        <span className="cut">{l.slides[h.page].title}</span>
      </div>
      <p className="prompt-box">{excerpt(h.question, 110)}</p>
      <Field label="个人课堂笔记" hint="保存后可作为笔记引用，不会改动课件。">
        <textarea
          data-focus
          rows={4}
          name="text"
          required
          maxLength={32000}
          readOnly={busy}
          placeholder="写下你核对过的原话或数据，带上主题和单位。"
          onKeyDown={(e) => {
            if (!e.nativeEvent.isComposing && (e.ctrlKey || e.metaKey) && e.key === 'Enter')
              e.currentTarget.form?.requestSubmit();
          }}
        />
      </Field>
    </Form>
  );
}
