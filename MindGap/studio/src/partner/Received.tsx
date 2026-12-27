import { useEffect, useState } from 'react';
import { Check, LoaderCircle, Trash2 } from 'lucide-react';
import { usePlayer } from '../core/media.ts';
import { close, toast, ui } from '../core/navigation.ts';
import { getLesson, useData } from '../core/vault.ts';
import { clearInbox, useLink, type Inbox } from '../link/session.ts';
import { showTurn } from '../ui/Chat.tsx';
import { Badge, Btn, ErrorLine, Form, confirmAction, useLayer } from '../ui/common.tsx';
import { Extracts, Topic } from './Extracts.tsx';
import {
  changed,
  ended,
  inspect,
  keep,
  useDeadline,
  original,
  paired,
  recording,
  type Letter,
  type Response,
} from './hub.ts';
import { Reply } from './Reply.tsx';

function Save({ item, result }: { item: Inbox; result: Response }) {
  const { packet, request, parsed } = result;
  const w = useData();
  const layer = useLayer();
  const busy = usePlayer((s) => s.recording !== 'off') || !!w.pending;
  const lesson = original(request, w.lessons);
  return (
    <Form
      label={request.written ? '重试保存' : '保存到问答'}
      icon={Check}
      disabled={!lesson || busy}
      onSubmit={async () => {
        const saved = await keep(item, result, layer);
        if (ui().layers.at(-1)?.id === layer) {
          showTurn(getLesson(request.source.id), saved.id);
          toast('已保存到原题所在课堂。');
        }
      }}
    >
      <Topic brief={request.brief} />
      <div className="row">
        <Badge tone={packet.model ? 'iris' : 'jade'}>
          {packet.codex ? '对方使用了 Codex' : packet.model ? '对方使用了模型' : '同伴答复'}
        </Badge>
        <small className="sub">
          {parsed.refs.length ? '已匹配 ' + parsed.refs.length + ' 条原文' : '未标出可回查的原文'}
        </small>
      </div>
      <p className="partner-text" tabIndex={0}>
        {packet.answer}
      </p>
      {!!parsed.unknown && (
        <small className="sub">有 {parsed.unknown} 处编号无效或超出 24 条引用上限，保存时会略去。</small>
      )}
      <Extracts brief={request.brief} />
      {!lesson || busy ? (
        <ErrorLine message={busy ? recording : changed} />
      ) : (
        <small className="sub">
          请先核对。保存后可在「{lesson.title}」P{request.brief.page + 1} 回看这次答复。
        </small>
      )}
    </Form>
  );
}

export function Received({ item }: { item: Inbox }) {
  const layer = useLayer();
  const [letter, show] = useState<Letter>();
  const [error, problem] = useState('');
  const connected = useLink((s) => paired(s, item));
  const deadline = useDeadline(letter?.kind === 'answer' ? letter.request.delivered! : item.received);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    void inspect(item).then(
      (result) => {
        if (live) show(result);
      },
      (e) => {
        if (live) problem(e.message);
      },
    );
    return () => {
      live = false;
    };
  }, [item, connected]);
  if (!connected) return <ErrorLine message={ended} />;
  function remove() {
    confirmAction(
      '移出收件箱？',
      '这次看题和未保存的答复会一起移除。',
      () => {
        if (paired(useLink.getState(), item)) clearInbox(item.offer.id);
        close(layer);
      },
      '移出',
    );
  }
  return (
    <div className="stack">
      {error || !deadline ? (
        <ErrorLine message={error || ended} />
      ) : !letter ? (
        <div role="status" className="row">
          <LoaderCircle className="spin" size={18} />
          正在核对内容…
        </div>
      ) : letter.kind === 'question' ? (
        <Reply item={item} invitation={letter} />
      ) : (
        <Save item={item} result={letter} />
      )}
      <div className="partner-foot">
        <small className="sub">仅本次连接{!error && deadline && ' · 有效至 ' + deadline}</small>
        <Btn tone="quiet" small icon={Trash2} onClick={remove}>
          移出收件箱
        </Btn>
      </div>
    </div>
  );
}
