import { useState } from 'react';
import { CheckCheck, Clock3, Inbox, Link2, MessagesSquare } from 'lucide-react';
import { isBusy, pause } from '../core/media.ts';
import type { Lesson, Prefs } from '../core/model.ts';
import { sheet, toast, ui } from '../core/navigation.ts';
import { data, getLesson } from '../core/vault.ts';
import { inFlight, useLink } from '../link/session.ts';
import { openLink, viewReply } from '../link/Peer.tsx';
import { Badge, Btn, useLayer } from '../ui/common.tsx';
import { useDeadline, useQuestion } from './hub.ts';
import { replies, type Ticket } from './follow.ts';
import { partnerKind } from './message.ts';
import { Preview } from './Preview.tsx';

export type Question = { lesson: Lesson; page: number; question: string; profile: Prefs };

const closed = {
  declined: '对方拒收了这题',
  cancelled: '本次邀请已取消',
  failed: '本题传送中断',
  saved: '本题答复已保存到问答',
  removed: '本题答复已移出收件箱',
  expired: '本次看题已过期',
};

export function PartnerAsk(input: Question) {
  if (input.profile.style === '启发') return null;
  // Editing starts a fresh invitation, but returning to any open question
  // (including in another composer) reconnects to its live request.
  return <Follow key={JSON.stringify([input.lesson.id, input.page, input.question])} input={input} />;
}

function Follow({ input }: { input: Question }) {
  const layer = useLayer();
  const wire = useLink();
  const pair = wire.stage === 'ready' ? wire.pairId : undefined;
  const current = useQuestion(input.lesson, input.page, input.question);
  const [ticket, sent] = useState<Ticket | undefined>(current?.ticket);
  const deadline = useDeadline(current?.delivered);
  if (!pair)
    return ticket ? (
      <div className="partner-track between" role="status">
        <small>连接已断开，本次看题已结束。</small>
        <Btn small icon={Link2} onClick={openLink}>
          设备互联
        </Btn>
      </div>
    ) : null;
  const expired = !!current?.delivered && !deadline;
  const active = !expired && current;
  const { incoming, exact, others } = replies(wire, active ? active.reply : undefined);
  const sending = wire.to?.file.id === current?.ticket.transfer && wire.to?.state === 'progress';
  const end = expired ? 'expired' : ticket?.pair === pair && ticket.end;
  const pending = incoming || others.length > 0;
  const otherInvitation = wire.to && inFlight(wire.to) && partnerKind(wire.to.file) === 'question';
  let progress = sending ? '正在发送本题' : '邀请已发出，等对方接收';
  if (current?.delivered) progress = pending ? '本题已送达' : '本题已送达，等答复';
  if (exact) progress = '本题有答复，待核对';

  function preview() {
    if (!pair || (ui().layers.at(-1)?.id ?? '') !== layer) return;
    if (!input.question.trim()) return toast('请先写下想让对方看的问题。', 'info');
    if (input.question.length > 1800) return toast('请把问题缩短到 1800 个字符以内。', 'info');
    if (isBusy() || data().pending) return toast('请先结束并保存录音。', 'info');
    pause();
    sheet(
      '请对方看题',
      <Preview input={{ ...input, lesson: getLesson(input.lesson.id) }} pair={pair} sent={sent} />,
    );
  }
  return (
    <div className="partner-track" role="status">
      {active ? (
        <div className="between">
          <div>
            <b className="row">
              {active.delivered ? <CheckCheck size={16} /> : <Clock3 size={16} />}
              {progress}
            </b>
            {deadline && <small className="sub">请在 {deadline} 前保存答复</small>}
          </div>
          {exact ? (
            <Btn small tone="accent" onClick={() => viewReply(exact)} aria-haspopup="dialog">
              核对答复
            </Btn>
          ) : (
            (!pending || !active.delivered) && (
              <Btn small tone="soft" onClick={openLink} aria-haspopup="dialog">
                查看进度
              </Btn>
            )
          )}
        </div>
      ) : (
        <div className="between wrap">
          {otherInvitation ? (
            <Btn small tone="quiet" icon={Clock3} onClick={openLink} aria-haspopup="dialog">
              另一题传送中
            </Btn>
          ) : end ? (
            <small>{closed[end]}</small>
          ) : ticket?.pair === pair ? (
            <small>课堂材料已变化</small>
          ) : (
            <Badge tone="jade">{wire.status}</Badge>
          )}
          <Btn small tone="soft" icon={MessagesSquare} onClick={preview} aria-haspopup="dialog">
            请对方看题
          </Btn>
        </div>
      )}
      {pending && (
        <div className="partner-arrival between">
          <div>
            <b className="row">
              <Inbox size={16} />
              {incoming
                ? incoming === 'waiting'
                  ? '有看题答复待接收'
                  : '正在接收看题答复'
                : '收件箱有 ' + others.length + ' 份看题答复'}
            </b>
            <small className="sub">查看后再核对是哪一题</small>
          </div>
          <Btn
            small
            tone="accent"
            aria-haspopup="dialog"
            onClick={() => (!incoming && others.length === 1 ? viewReply(others[0]) : openLink())}
          >
            {incoming === 'waiting' ? '去接收' : incoming ? '查看进度' : '查看答复'}
          </Btn>
        </div>
      )}
    </div>
  );
}
