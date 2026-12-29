import { NotebookPen } from 'lucide-react';
import type { Lesson } from '../core/model.ts';
import { sheet, toast } from '../core/navigation.ts';
import { isBusy, pause } from '../core/media.ts';
import { Empty } from '../ui/common.tsx';
import { onDemand } from '../ui/onDemand.tsx';

const Handout = onDemand(() => import('./Handout.tsx'));

export function openHandout(l: Lesson): void {
  if (isBusy()) {
    toast('请先保存当前录音，再制作讲义。', 'info');
    return;
  }
  pause();
  sheet(
    '随课讲义',
    l.notes.length ? (
      <Handout lesson={l} />
    ) : (
      <Empty
        icon={NotebookPen}
        title="先记一笔，再做讲义"
        detail="可选择这节课的笔记、疑问或课堂照片，整理成可离线阅读的 HTML 文件。"
      />
    ),
    l.notes.length ? 'xl' : 'm',
  );
}
