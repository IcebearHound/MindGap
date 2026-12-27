import { NotebookPen, RotateCcw } from 'lucide-react';
import { current, type Workspace } from '../core/model.ts';
import { openLesson } from '../core/open.ts';
import { defaultDeck } from '../core/practice.ts';
import { pageOf } from '../core/timeline.ts';
import { practice } from '../screens/Practice.tsx';
import { noteEditor } from '../ui/Notes.tsx';
import { Btn } from '../ui/common.tsx';
import { courseLabel } from './evidence.ts';
import { Evidence } from './Records.tsx';

// A starter is an invitation, never part of the report or an AI input.
export function Start({ workspace: w }: { workspace: Workspace }) {
  const active = w.lessons.find((l) => l.id === w.pending?.lesson) ?? current(w);
  const lesson = active?.sample ? w.lessons.find((l) => !l.sample) : active;
  if (lesson) {
    const page = lesson.page;
    return (
      <div className="digest-invite">
        <Evidence
          title={lesson.slides[page].title || lesson.title}
          sub={courseLabel(lesson) + ' · P' + (page + 1)}
          label="回到课堂"
          open={() => openLesson(lesson)}
        />
        <p>这一页还有哪一步没想明白？记下来，稍后可以从日报回到这里。</p>
        <Btn small tone="accent" icon={NotebookPen} onClick={() => noteEditor(lesson, { type: 'question' })}>
          记下疑问
        </Btn>
      </div>
    );
  }
  if (
    defaultDeck(w.lessons) === '示例卡' &&
    !w.journals.length &&
    w.lessons.every(
      (l) => !l.attempts.length && l.notes.every((n) => n.sample) && l.history.every((t) => t.sample),
    )
  ) {
    for (const l of w.lessons) {
      const n = l.notes.find((n) => n.sample && n.type === 'question' && !n.solved);
      if (!n) continue;
      const c = l.cards.find((c) => c.note === n.id && c.sample && !c.archived);
      if (!c) continue;
      const page = pageOf(l, n);
      return (
        <div className="digest-invite">
          <Evidence
            title={n.text}
            sub={courseLabel(l) + ' · P' + (page + 1)}
            label="查看原页"
            open={() => openLesson(l, { page, time: n.time })}
          />
          <p>先想一想，再试一道相似的题。答完就能在这里回看你的作答。</p>
          <Btn small tone="accent" icon={RotateCcw} onClick={() => practice(l, c)}>
            试做示例题
          </Btn>
        </div>
      );
    }
  }
  return (
    <>
      <h2>今天想弄懂什么？</h2>
      <p>课堂笔记、提问和练习会自动整理到这里。还没开始记课，也可以先写下一个想验证的问题。</p>
    </>
  );
}
