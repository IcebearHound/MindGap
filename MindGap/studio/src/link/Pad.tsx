import { CheckCircle2, Flag, Star } from 'lucide-react';
import { work } from '../core/navigation.ts';
import { clock } from '../core/time.ts';
import { Callout } from '../ui/common.tsx';
import { pressLabel, type FileState, type Press } from './files.ts';
import { inFlight, link, pressLimit, useLink } from './session.ts';
import { LastMark } from './MarkLine.tsx';

export function markStatus(item: FileState) {
  const at = item.receipt;
  switch (item.state) {
    case 'delivered':
      return at ? '对方已标记 · P' + (at.page + 1) + ' · ' + clock(at.time) : '对方已收到便笺，未确认入课';
    case 'waiting':
      return '等待对方确认课堂…';
    case 'progress':
      return '等待标记结果…';
    case 'declined':
      return '对方未接受标记';
    case 'cancelled':
      return '已取消标记';
    case 'failed':
      return '未确认标记。请核对连接、目标课堂和剩余额度。';
  }
}

export function Pad({ pairId }: { pairId: string }) {
  const s = useLink();
  if (s.stage !== 'ready' || pairId !== s.pairId)
    return (
      <Callout tone="peach" icon={Flag}>
        原连接已结束。请关闭随堂按键，重新配对。
      </Callout>
    );
  const last = s.to?.file.mark ? s.to : undefined;
  const left = pressLimit - s.pressCount;
  const disabled = inFlight(s.to) || s.resting || left <= 0;
  const send = (kind: Press) =>
    work(async () => {
      if (useLink.getState().pairId !== pairId) throw Error('连接已变更，请重新打开随堂按键。');
      await link().mark(kind);
    });
  return (
    <div className="stack peer-pad">
      <p>请让对方打开课堂。标记会落在对方收到请求时的位置。</p>
      <div className="press-pad">
        <button type="button" className="tone-peach" disabled={disabled} onClick={() => send('question')}>
          <Flag size={28} />
          <b>没跟上</b>
          <small>课后回听</small>
        </button>
        <button type="button" className="tone-iris" disabled={disabled} onClick={() => send('keypoint')}>
          <Star size={28} />
          <b>记重点</b>
          <small>星标笔记</small>
        </button>
      </div>
      {s.recentMark ? (
        <LastMark key={s.recentMark.key} mark={s.recentMark} />
      ) : (
        <div role="status" className={'press-feedback' + (last?.receipt ? ' sent' : '')}>
          {last?.receipt && <CheckCircle2 size={18} />}
          {last?.file.mark
            ? pressLabel[last.file.mark] + ' · ' + markStatus(last)
            : inFlight(s.to)
              ? '请先完成正在传送的内容。'
              : '只发送按键，不发送本机课堂内容。'}
        </div>
      )}
      <div className="press-notes">
        <small>
          {s.recentMark && !s.recentMark.transfer
            ? '只能给最近的标记补一次，请在 5 分钟内让对方确认保存。'
            : '有录音时，「没跟上」最多回退 4 秒，不越过本次翻页。'}
        </small>
        <small>{left > 0 ? '本次连接还可请求 ' + left + ' 次。' : '本次次数已用完，请重新配对。'}</small>
      </div>
    </div>
  );
}
