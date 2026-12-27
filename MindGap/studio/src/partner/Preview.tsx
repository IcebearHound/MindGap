import { useEffect, useState } from 'react';
import { LoaderCircle, Send } from 'lucide-react';
import { revisions } from '../core/corrections.ts';
import { usePlayer } from '../core/media.ts';
import { excerpt } from '../core/time.ts';
import { useData } from '../core/vault.ts';
import { inFlight, useLink } from '../link/session.ts';
import { prepareBrief } from '../study/partner.ts';
import { ErrorLine, Form, Toggle, useLayer } from '../ui/common.tsx';
import type { Question } from './Ask.tsx';
import { sendQuestion } from './hub.ts';
import type { Ticket } from './follow.ts';
import { Extracts, Topic } from './Extracts.tsx';

export function Preview({
  input,
  pair,
  sent,
}: {
  input: Question;
  pair: string;
  sent: (ticket: Ticket) => void;
}) {
  const layer = useLayer();
  const { lesson, page, question, profile } = input;
  const [notes, include] = useState(false);
  const [codex, allow] = useState(false);
  const [sending, send] = useState(false);
  const [preview, set] = useState<Awaited<ReturnType<typeof prepareBrief>>>();
  const [error, problem] = useState('');
  const live = useLink((s) => (s.pairId === pair ? s.status : ''));
  const held = useLink((s) => inFlight(s.to));
  const w = useData();
  const busy = usePlayer((s) => s.recording !== 'off') || !!w.pending;
  const stale = !lesson.slides[page] || w.lessons.find((l) => l.id === lesson.id) !== lesson;
  const stop = !live
    ? '连接已结束，请重新配对。'
    : stale
      ? '课堂已变化，请重新预览。'
      : busy
        ? '请先结束并保存录音。'
        : '';
  useEffect(() => {
    if (stop) return;
    const ctl = new AbortController();
    void prepareBrief(lesson, page, question, profile, notes, ctl.signal).then(
      (result) => {
        if (!ctl.signal.aborted) set(result);
      },
      (e) => {
        if (!ctl.signal.aborted) problem(e.message);
      },
    );
    return () => ctl.abort();
  }, [lesson, page, question, profile, notes, stop]);
  if (stop) return <ErrorLine message={stop} />;
  const brief = preview?.brief;
  return (
    <Form
      label="发送问题和选段"
      icon={Send}
      disabled={!preview || held || sending}
      onSubmit={async () => {
        if (!preview || held) return false;
        send(true);
        try {
          const selected =
            codex && !notes
              ? { ...preview, brief: { ...preview.brief, allowCodex: true as const } }
              : preview;
          sent(await sendQuestion(pair, lesson, selected, layer));
        } finally {
          send(false);
        }
      }}
    >
      <Topic
        brief={
          brief ?? {
            page,
            title: excerpt(lesson.slides[page].title, 60),
            question: question.trim(),
            style: profile.style,
            depth: profile.depth,
            level: profile.level,
          }
        }
      />
      {lesson.notes.some((n) => n.type === 'note' && !n.sample && !revisions(lesson).current.has(n.id)) && (
        <Toggle
          title="带上我的文字笔记"
          checked={notes}
          disabled={sending}
          sub="仅这一次。请核对选段中是否有私人内容。"
          onChange={(yes) => {
            set(undefined);
            problem('');
            allow(false);
            include(yes);
          }}
        />
      )}
      {!notes && (
        <Toggle
          title="允许对方用 Codex 起草"
          checked={codex}
          disabled={sending}
          sub="仅本题。对方确认后会将问题和选段发给 Codex 服务。两端都需支持此功能。"
          onChange={allow}
        />
      )}
      {brief ? (
        <Extracts brief={brief} expand={notes} />
      ) : (
        !error && (
          <div
            className={'row sub partner-extracts partner-loading' + (notes ? ' expanded' : '')}
            role="status"
          >
            <LoaderCircle className="spin" size={16} />
            正在找原文…
          </div>
        )
      )}
      <ErrorLine message={error} />
      <p className="sub">{live}。只发上述文字，不发文件和问答历史。对方可手写或用本机模型起草。</p>
      <small className="sub">接收后最多 15 分钟内可保存答复，断开或刷新即结束。</small>
      {held && !sending && <small className="sub">请等上一项传送完成。</small>}
    </Form>
  );
}
