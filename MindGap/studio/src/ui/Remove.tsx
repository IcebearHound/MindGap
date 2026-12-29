import { type Lesson } from '../core/model.ts';
import { removeCourses, relatedJournal } from '../core/removal.ts';
import { useData, replaceWorkspace } from '../core/vault.ts';
import { produce } from 'immer';
import { isBusy, pause, clearPlayer, player } from '../core/media.ts';
import { go, sheet, toast } from '../core/navigation.ts';
import { shareLesson } from '../screens/Transfer.tsx';
import { Callout, Form, Btn } from './common.tsx';
import { useCloud } from '../network/sync.ts';
import { Archive, Trash2 } from 'lucide-react';

export function removeLessons(target: Lesson[], sample = false) {
  if (isBusy()) {
    toast('请先保存正在进行的录音。', 'info');
    return;
  }
  pause();
  sheet(
    sample ? '移除示例资料？' : '删除「' + target[0].title + '」？',
    <Removal ids={new Set(target.map((l) => l.id))} sample={sample} />,
  );
}
function Removal({ ids, sample }: { ids: Set<string>; sample: boolean }) {
  const w = useData();
  const { session, receipt, auto } = useCloud();
  const selected = w.lessons.filter((l) => ids.has(l.id));
  const affected = w.journals.filter((j) => relatedJournal(j, ids));
  const files = selected.flatMap((l) => l.files);
  const notes = selected.reduce((n, l) => n + l.notes.filter((x) => !x.sample).length, 0);
  const attempts = selected.reduce((n, l) => n + l.attempts.length, 0);
  const questions = selected.reduce((n, l) => n + l.history.filter((h) => !h.sample).length, 0);
  const cards = selected.flatMap((l) => l.cards.filter((c) => !c.sample));
  const voices = cards.filter((c) => c.voice).length;
  const empty = !(files.length || notes || questions || attempts || cards.length);
  return (
    <Form
      icon={Trash2}
      danger
      label={sample ? '移除示例' : '确认删除'}
      onSubmit={async (fd) => {
        if (isBusy()) throw Error('请先保存正在进行的录音。');
        const next = produce(w, (s) => removeCourses(s, ids, fd.has('reports')));
        await replaceWorkspace(
          w,
          next,
          new Map(),
          files.map((f) => f.id),
        );
        if (ids.has(player().id)) clearPlayer();
        if (!sample) go('library');
        toast(sample ? '示例资料已移除。' : '已移除课堂。');
      }}
    >
      <p>
        将从本机移除{sample ? selected.length + ' 节示例课和配套日程' : '这节课'}
        ，包括课内的录音、课件、笔记、提问、复习卡和练习记录。设备上的外部原件不会改变。
      </p>
      {session && receipt && (
        <Callout tone="peach">
          {auto ? '已开启自动同步。下一次空闲同步时，' : '下次合并同步时，'}
          删除也会传到云端和其他设备。请先备份仍要保留的内容。
        </Callout>
      )}
      {affected.length > 0 && (
        <div className="box stack">
          <p>
            有 {affected.length}{' '}
            篇日报引用了这些课堂。默认只断开来源链接，保留正文和反思，其中可能仍有课内摘录。
          </p>
          <label className="choice-row">
            <input type="checkbox" name="reports" />
            <span>同时移除这 {affected.length} 篇完整日报，包括个人反思和其他课的摘要</span>
          </label>
        </div>
      )}
      {(!sample || !empty || affected.length > 0) && (
        <>
          <Callout tone="peach">
            删除无法撤销。
            {!empty
              ? '这里有你自己的 ' +
                notes +
                ' 条笔记、' +
                questions +
                ' 次提问、' +
                cards.length +
                ' 张复习卡' +
                (voices ? '（其中 ' + voices + ' 张原声卡）' : '') +
                '、' +
                attempts +
                ' 次练习和 ' +
                files.length +
                ' 个附件。'
              : ''}
          </Callout>
          <Btn icon={Archive} tone="soft" onClick={() => shareLesson()}>
            先备份全部资料
          </Btn>
        </>
      )}
    </Form>
  );
}
