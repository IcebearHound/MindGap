import { useEffect, useState } from 'react';
import { Check, MessageSquarePlus, Send, Trash2 } from 'lucide-react';
import { close, sheet, work } from '../core/navigation.ts';
import { clock, precise } from '../core/time.ts';
import { Badge, Btn, ErrorLine, Field, Form, IconBtn, confirmAction, useLayer } from '../ui/common.tsx';
import { pressLabel, type FileState } from './files.ts';
import { beforeExpiry, lineLimit, readLine } from './markText.ts';
import {
  cancelLine,
  clearInbox,
  inFlight,
  lineTarget,
  saveLine,
  sendLine,
  useLink,
  type Inbox,
  type RecentMark,
} from './session.ts';
import './markLine.css';

const progress = {
  waiting: '补充待对方接收',
  progress: '正在发送补充',
  delivered: '补充已送达，尚未确认保存',
  declined: '对方未接收补充',
  cancelled: '补充已取消',
  failed: '补充未送达，请核对原标记与时限',
};
export function lineStatus(transfer: FileState, recent?: RecentMark) {
  return recent?.saved === transfer.file.id ? '对方已补到原标记' : progress[transfer.state];
}
function useOpen(mark: RecentMark) {
  const [expired, end] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => end(true), Math.max(0, mark.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [mark.expires]);
  return !expired && beforeExpiry(mark.expires);
}

function WriteLine({ mark }: { mark: RecentMark }) {
  const live = useLink((s) => s.recentMark?.key === mark.key);
  const busy = useLink((s) => inFlight(s.to));
  const open = useOpen(mark);
  const [text, edit] = useState('');
  return (
    <Form
      protect
      className="mark-form"
      label="发送补充"
      icon={Send}
      disabled={!open || busy || !live || !text.trim()}
      onSubmit={() => sendLine(mark, text)}
    >
      <div className="row">
        <Badge>{pressLabel[mark.kind]}</Badge>
        <b>
          P{mark.at.page + 1} · {clock(mark.at.time)}
        </b>
      </div>
      <Field
        label="补到刚才的标记"
        hint={'最多 ' + lineLimit + ' 个字符。只发这段文字，对方核对后才能保存。'}
      >
        <textarea
          rows={3}
          data-focus
          required
          maxLength={lineLimit}
          value={text}
          onChange={(e) => edit(e.target.value)}
          placeholder={mark.kind === 'question' ? '例如：为什么不是两门课？' : '记下刚才的关键条件…'}
        />
      </Field>
      {(!live || !open) && <ErrorLine message="标记或连接已失效，不能继续发送。" />}
    </Form>
  );
}

export function LastMark({ mark }: { mark: RecentMark }) {
  const open = useOpen(mark);
  const busy = useLink((s) => inFlight(s.to));
  return (
    <div className="mark-last" role="status">
      <div className="row">
        <Check size={16} />
        <span>
          {pressLabel[mark.kind]} · 对方已标记 ·{' '}
          <span className="nowrap">
            P{mark.at.page + 1} · {clock(mark.at.time)}
          </span>
        </span>
      </div>
      {mark.transfer ? (
        <>
          <small>{lineStatus(mark.transfer, mark)}</small>
          {mark.transfer.state === 'waiting' && (
            <Btn small tone="quiet" onClick={() => work(() => cancelLine(mark))}>
              取消发送
            </Btn>
          )}
        </>
      ) : open ? (
        <Btn
          small
          tone="soft"
          icon={MessageSquarePlus}
          disabled={busy}
          aria-haspopup="dialog"
          onClick={() => sheet('补一句', <WriteLine mark={mark} />, 's')}
        >
          补一句
        </Btn>
      ) : (
        <small>补充时间已过</small>
      )}
    </div>
  );
}

export function ReceivedLine({ item, standalone }: { item: Inbox; standalone?: boolean }) {
  const layer = useLayer();
  const target = useLink((s) => lineTarget(s, item.offer));
  const live = useLink((s) => s.pairId === item.pairId && s.inbox.some((i) => i.file === item.file));
  const [text, show] = useState('');
  const [failed, fail] = useState(false);
  const [busy, saving] = useState(false);
  useEffect(() => {
    if (!live) return;
    let active = true;
    void readLine(item.file).then(
      (value) => {
        if (active) show(value);
      },
      () => {
        if (active) fail(true);
      },
    );
    return () => {
      active = false;
    };
  }, [item.file, live]);
  if (!live) return <ErrorLine message="这份补充已移除或连接已结束。" />;
  function remove() {
    confirmAction(
      '移出收件箱？',
      '将移除这份补充，不会删除原标记。',
      () => {
        if (useLink.getState().inbox.some((i) => i.file === item.file)) clearInbox(item.offer.id);
        if (standalone) close(layer);
      },
      '移出',
    );
  }
  async function save() {
    saving(true);
    try {
      await saveLine(item, layer);
      if (standalone) close(layer);
    } finally {
      saving(false);
    }
  }
  return (
    <div className={'stack mark-arrived' + (standalone ? '' : ' box')}>
      <div className="between">
        <b>收到标记补充</b>
        <IconBtn label="移除补充" icon={Trash2} disabled={busy} onClick={remove} />
      </div>
      {failed ? (
        <ErrorLine message="补充文字格式不符，无法保存。" />
      ) : (
        <p className="pre">{text || '正在核对文字…'}</p>
      )}
      {!target ? (
        <ErrorLine message="已过期，或课堂、录音、原标记已变化。不能补入。" />
      ) : (
        <>
          <div>
            <small className="sub">
              {target.spot.title} · P{target.spot.page + 1} · {precise(target.spot.time)}
            </small>
            <div className="clamp">原标记 · {target.note.text}</div>
          </div>
          <Btn tone="accent" icon={Check} disabled={!text} spin={busy} onClick={() => work(save)}>
            {target.written ? '重试保存' : '补到原标记'}
          </Btn>
        </>
      )}
    </div>
  );
}
