import { useEffect, useState } from 'react';
import { LoaderCircle, Send } from 'lucide-react';
import { revisions } from '../core/corrections.ts';
import { usePlayer } from '../core/media.ts';
import { toast } from '../core/navigation.ts';
import { useData } from '../core/vault.ts';
import { inFlight, useLink } from '../link/session.ts';
import { prepareBrief } from '../study/partner.ts';
import { ErrorLine, Form, Toggle, useLayer } from '../ui/common.tsx';
import type { Question } from './Ask.tsx';
import { sendQuestion } from './hub.ts';
import { Extracts, Topic } from './Extracts.tsx';

export function Preview({ input, pair }: { input: Question; pair: string }) {
  const layer = useLayer();
  const { lesson, page, question, profile } = input;
  const [notes, include] = useState(false);
  const [sending, send] = useState(false);
  const [preview, set] = useState<Awaited<ReturnType<typeof prepareBrief>>>();
  const [error, problem] = useState('');
  const live = useLink((s) => (s.pairId === pair ? s.status : ''));
  const held = useLink((s) => inFlight(s.to));
  const w = useData();
  const busy = usePlayer((s) => s.recording !== 'off') || !!w.pending;
  const stale = w.lessons.find((l) => l.id === lesson.id) !== lesson;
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
      disabled={!preview || held}
      onSubmit={async () => {
        if (!preview) return false;
        send(true);
        try {
          await sendQuestion(pair, lesson, preview, layer);
          toast('已发出看题邀请。到「设备互联」查看进度和答复。', 'info');
        } finally {
          send(false);
        }
      }}
    >
      {brief && <Topic brief={brief} />}
      {lesson.notes.some((n) => n.type === 'note' && !n.sample && !revisions(lesson).current.has(n.id)) && (
        <Toggle
          title="带上我的文字笔记"
          checked={notes}
          disabled={sending}
          sub="仅这一次。请核对选段中是否有私人内容。"
          onChange={(yes) => {
            set(undefined);
            problem('');
            include(yes);
          }}
        />
      )}
      {brief ? (
        <Extracts brief={brief} expand={notes} />
      ) : (
        !error && (
          <p className="row sub" role="status">
            <LoaderCircle className="spin" size={16} />
            正在找原文…
          </p>
        )
      )}
      <ErrorLine message={error} />
      <p className="sub">{live}。只发上述文字，不发文件和问答历史。对方可手写或用本机模型起草。</p>
      <small className="sub">接收后最多 15 分钟内可保存答复，断开或刷新即结束。</small>
      {held && <small className="sub">请等上一项传送完成。</small>}
    </Form>
  );
}
