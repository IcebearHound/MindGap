import { useEffect, useState } from 'react';
import { BookOpen, Check, MapPin, NotebookPen, Send } from 'lucide-react';
import { currentPlace, isBusy, usePlayer } from '../core/media.ts';
import { type Lesson, uid } from '../core/model.ts';
import { close, sheet, toast, work } from '../core/navigation.ts';
import { openLesson } from '../core/open.ts';
import { clock, today } from '../core/time.ts';
import { change, data, flush, useData, useSpace } from '../core/vault.ts';
import { Btn, Field, Form, Row, Toggle } from '../ui/common.tsx';
import { noteEditor } from '../ui/Notes.tsx';
import { currentClass } from './classroom.ts';
import {
  alreadySaved,
  capturePosition,
  locateMemo,
  makeMemo,
  memoLimit,
  reference,
  unchanged,
  type Place,
  type PositionMemo,
} from './position.ts';
import './memo.css';

function Position({ at }: { at: Place }) {
  return (
    <div className="memo-position">
      <span>
        <MapPin size={16} />
        {reference(at)}
      </span>
      <div>
        <b>{at.title}</b>
        <small>{at.course}</small>
      </div>
    </div>
  );
}

const recording = '请先结束并保存录音，再使用课堂位置。';
function checkRecording() {
  if (isBusy() || data().pending) throw Error(recording);
}

export function MemoEditor({ send }: { send: (file: File) => Promise<string> }) {
  const [attached, attach] = useState<{ lesson: Lesson; at: Place }>();
  const busy = usePlayer((s) => s.recording !== 'off');
  const w = useData();
  const blocked = busy || !!w.pending;
  const available = !!currentClass();
  function select(yes: boolean) {
    if (!yes) return attach(undefined);
    checkRecording();
    const lesson = currentClass();
    if (!lesson) throw Error('请先打开一节课。');
    attach({ lesson, at: capturePosition(lesson, currentPlace(lesson)) });
  }
  return (
    <Form
      className="peer-memo"
      icon={Send}
      label="发给对方"
      protect
      onSubmit={async (fd) => {
        const file = await makeMemo(String(fd.get('text') || ''), attached);
        if (attached) {
          checkRecording();
          if (!unchanged(attached.lesson, currentClass(), attached.at))
            throw Error('课堂已变化，请重新附上位置。');
        }
        await send(file);
      }}
    >
      <Field label="文字内容">
        <textarea name="text" required data-focus rows={5} maxLength={memoLimit} />
      </Field>
      <Toggle
        title="附上课堂位置"
        checked={!!attached}
        disabled={!attached && (blocked || !available)}
        onChange={(yes) => work(() => select(yes))}
        sub={
          blocked
            ? recording
            : !available
              ? '请先打开一节课。'
              : attached
                ? '附课名、页码、秒数和校验码，不含课件或录音。'
                : '让对方直接回到你此刻看的这一页。'
        }
      />
      {attached && <Position at={attached.at} />}
    </Form>
  );
}

function chooseText(p: PositionMemo) {
  checkRecording();
  const layer = sheet(
    '选择接收课堂',
    <div className="stack">
      <p className="sub">只带入便笺文字。请在笔记里核对本机页码和时间，再保存。</p>
      <div>
        {data().lessons.map((l) => (
          <Row
            key={l.id}
            icon={BookOpen}
            title={l.title}
            sub={l.course + ' · ' + l.date + ' · ' + l.slides.length + ' 页 · ' + clock(l.duration)}
            onClick={() =>
              work(() => {
                checkRecording();
                const current = data().lessons.find((item) => item.id === l.id);
                if (!current || current.slides !== l.slides) throw Error('课堂已变化，请重新选择。');
                close(layer);
                noteEditor(current, { text: p.text });
              })
            }
          />
        ))}
      </div>
    </div>,
  );
}

export function ReceivedPosition({ at }: { at: PositionMemo }) {
  const w = useData();
  const storage = useSpace((s) => s.save);
  const busy = usePlayer((s) => s.recording !== 'off');
  const [match, setMatch] = useState<Awaited<ReturnType<typeof locateMemo>>>();
  useEffect(() => {
    let active = true;
    void locateMemo(at, data().lessons).then(
      (value) => {
        if (active) setMatch(value);
      },
      () => {
        if (active) setMatch({ reason: '无法核对本机课件，请手动选择课堂。' });
      },
    );
    return () => {
      active = false;
    };
  }, [at]);
  const blocked = busy || !!w.pending;
  function target() {
    const original = match?.lesson;
    if (!original) return;
    const lesson = data().lessons.find((l) => l.id === original.id);
    return unchanged(original, lesson, at) ? lesson : undefined;
  }
  const local = target();
  const saved = local && alreadySaved(local, at);
  const stored = !!saved && storage === 'idle';
  const changed = '本机课堂已变化，请重新查看这条便笺。';
  function check() {
    checkRecording();
    const l = target();
    if (!l) throw Error(changed);
    return l;
  }
  async function save() {
    const l = check();
    if (!alreadySaved(l, at)) {
      change(l.id, (x) => {
        x.notes.push({
          id: uid(),
          type: 'note',
          text: at.text,
          time: at.time,
          pinnedPage: at.page,
          star: false,
          created: today(),
          updated: Date.now(),
        });
      });
    }
    await flush();
    toast('已存到「' + l.title + '」' + reference(at));
  }
  return (
    <div className="memo-target">
      <Position at={at} />
      {blocked ? (
        <p className="sub">{recording}</p>
      ) : local ? (
        <>
          <small className="sub">本机原页 · {local.slides[at.page].title}</small>
          <div className="memo-actions">
            <Btn
              icon={BookOpen}
              tone="soft"
              onClick={() =>
                work(() =>
                  openLesson(check(), {
                    page: at.page,
                    time: at.time,
                    tab: 'notes',
                    node: saved?.id,
                  }),
                )
              }
            >
              回到原页
            </Btn>
            <Btn
              icon={stored ? Check : NotebookPen}
              tone="accent"
              disabled={stored}
              spin={!!saved && storage === 'saving'}
              onClick={() => work(save)}
            >
              {stored ? '已存到这里' : saved && storage === 'failed' ? '重试保存' : '存到这里'}
            </Btn>
          </div>
        </>
      ) : (
        <>
          <p className="sub">{!match ? '正在核对本机课件…' : match.reason || changed}</p>
          {!!match && !!w.lessons.length && (
            <Btn icon={NotebookPen} onClick={() => work(() => chooseText(at))}>
              选择课堂，仅存文字
            </Btn>
          )}
        </>
      )}
    </div>
  );
}
