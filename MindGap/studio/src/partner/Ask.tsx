import { MessagesSquare } from 'lucide-react';
import { isBusy, pause } from '../core/media.ts';
import type { Lesson, Prefs } from '../core/model.ts';
import { sheet, toast } from '../core/navigation.ts';
import { data, getLesson } from '../core/vault.ts';
import { useLink } from '../link/session.ts';
import { Badge, Btn } from '../ui/common.tsx';
import { Preview } from './Preview.tsx';

export type Question = { lesson: Lesson; page: number; question: string; profile: Prefs };

export function PartnerAsk(input: Question) {
  const pair = useLink((s) => (s.stage === 'ready' ? s.pairId : undefined));
  const status = useLink((s) => s.status);
  if (!pair || input.profile.style === '启发') return null;
  function preview() {
    if (!pair) return;
    if (!input.question.trim()) return toast('请先写下想让对方看的问题。', 'info');
    if (input.question.length > 1800) return toast('请把问题缩短到 1800 个字符以内。', 'info');
    if (isBusy() || data().pending) return toast('请先结束并保存录音。', 'info');
    pause();
    sheet('请对方看题', <Preview input={{ ...input, lesson: getLesson(input.lesson.id) }} pair={pair} />);
  }
  return (
    <div className="between wrap">
      <Badge tone="jade">{status}</Badge>
      <Btn small tone="soft" icon={MessagesSquare} onClick={preview} aria-haspopup="dialog">
        请对方看题
      </Btn>
    </div>
  );
}
