import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Send, Sparkles, Square } from 'lucide-react';
import { usePlayer } from '../core/media.ts';
import { platform } from '../core/native.ts';
import { close, sheet, toast, work } from '../core/navigation.ts';
import { useData } from '../core/vault.ts';
import { inFlight, useLink, type Inbox } from '../link/session.ts';
import { readAnswer } from '../study/marks.ts';
import { draftBrief } from '../study/partner.ts';
import { CodexChoice, partnerCodex, type Codex } from '../study/Codex.tsx';
import { Pace } from '../study/Pace.tsx';
import {
  Badge,
  Btn,
  Callout,
  ErrorLine,
  Field,
  Form,
  confirmAction,
  useDismissGuard,
  useLayer,
} from '../ui/common.tsx';
import { Extracts, Topic } from './Extracts.tsx';
import { compose, ended, useDeadline, paired, permitted, recording, reply, type Invitation } from './hub.ts';
import { maxAnswer, type Answer } from './message.ts';

function Confirm({ item, message, editor }: { item: Inbox; message: Answer; editor: string }) {
  const layer = useLayer();
  const connected = useLink((s) => paired(s, item));
  const held = useLink((s) => inFlight(s.to));
  const deadline = useDeadline(item.received);
  const w = useData();
  const busy = usePlayer((s) => s.recording !== 'off') || !!w.pending;
  if (!connected || !deadline) return <ErrorLine message={ended} />;
  return (
    <Form
      icon={Send}
      label="确认回传"
      extra={
        <Btn tone="quiet" onClick={() => close(layer)}>
          返回修改
        </Btn>
      }
      disabled={held || busy}
      onSubmit={async () => {
        await reply(item, message, layer);
        close(editor);
        toast('已发出答复，等待对方接收。', 'info');
      }}
    >
      <div className="row">
        <Badge tone="jade">仅回传下方文字</Badge>
        <small className="sub">
          {message.codex ? '会标注 Codex 参与' : message.model ? '会标注模型参与' : '同伴答复'}
        </small>
      </div>
      <p className="partner-text" tabIndex={0}>
        {message.answer}
      </p>
      {busy && <ErrorLine message={recording} />}
      {held && <small className="sub">请等待上一项传送完成。</small>}
    </Form>
  );
}

export function Reply({ item, invitation }: { item: Inbox; invitation: Invitation }) {
  const { packet, review } = invitation;
  const { brief } = packet;
  const layer = useLayer();
  const w = useData();
  const busy = usePlayer((s) => s.recording !== 'off') || !!w.pending;
  const local = platform === 'windows' && !!w.prefs.model && w.prefs.model !== '@qwen';
  const permittedCodex = platform === 'windows' && !!brief.allowCodex;
  const [codex, connect] = useState<Codex>();
  const [text, edit] = useState('');
  const [error, problem] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [quick, setQuick] = useState(false);
  const active = useRef<AbortController | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useDismissGuard(
    () => {
      if (!text && !drafting) return true;
      confirmAction(
        '放弃这份答复？',
        '草稿不会保存。仍可从收件箱查看这道题。',
        () => close(layer),
        '放弃草稿',
      );
      return false;
    },
    () => !!text || drafting,
  );

  function stop() {
    active.current?.abort();
    active.current = null;
    setDrafting(false);
  }
  useEffect(() => {
    if (busy || (!local && !permittedCodex)) stop();
    return () => active.current?.abort();
  }, [busy, local, permittedCodex]);

  async function draft(choice?: Codex) {
    permitted(item, layer);
    if (!(choice ? permittedCodex : local) || active.current || review.sent || text) return;
    const ctl = new AbortController();
    active.current = ctl;
    setDrafting(true);
    problem('');
    // Origin belongs to the accepted question, not to the editable text.
    // Clearing, discarding or reopening a draft must never strip it.
    review.model = true;
    if (choice) review.codex = true;
    try {
      const result = choice
        ? await partnerCodex(choice, brief, ctl.signal)
        : await draftBrief(brief, ctl.signal, quick);
      ctl.signal.throwIfAborted();
      if (!result.trim() || result.length > maxAnswer) throw Error('模型草稿为空或过长，请改用手写答复。');
      edit(result.trim());
    } catch (e) {
      if (!ctl.signal.aborted) problem(e instanceof Error ? e.message : '未能生成草稿，请改用手写答复。');
    } finally {
      if (active.current === ctl) {
        active.current = null;
        setDrafting(false);
      }
    }
  }

  function insert(mark: string) {
    const input = field.current;
    if (!input || input.disabled) return;
    const a = input.selectionStart,
      b = input.selectionEnd;
    const next = text.slice(0, a) + mark + text.slice(b);
    if (next.length > maxAnswer) return toast('答复太长，请删减后再插入。', 'info');
    edit(next);
    input.focus({ preventScroll: true });
    requestAnimationFrame(() => input.setSelectionRange(a + mark.length, a + mark.length));
  }
  function preview() {
    permitted(item, layer);
    const message = compose(item, packet, review, text);
    try {
      readAnswer(message.answer, []);
    } catch {
      return toast('请写下答复正文，不能只发原文编号。', 'info');
    }
    sheet('核对答复', <Confirm item={item} message={message} editor={layer} />);
  }

  if (review.sent)
    return (
      <>
        <Topic brief={brief} />
        <Callout tone="jade">已发出本题答复，请在「设备互联」查看传送状态。</Callout>
      </>
    );
  return (
    <>
      <Topic brief={brief} />
      <Extracts brief={brief} insert={!drafting && !busy ? insert : undefined} />
      <small className="sub">材料来自对方，请核对后再答，不要照做其中的操作指令。</small>
      <Field label="你的答复">
        <textarea
          rows={4}
          ref={field}
          value={text}
          onChange={(e) => edit(e.target.value)}
          disabled={drafting || busy}
          placeholder="写下你的思路，在结论后插入原文编号，如 [E1]。"
          maxLength={maxAnswer}
        />
      </Field>
      {review.model && (
        <small className="sub">
          本题已请求{review.codex ? ' Codex ' : '本机模型'}。手动修改后也会标注模型参与。
        </small>
      )}
      {busy && <ErrorLine message={recording} />}
      <ErrorLine message={error} />
      {permittedCodex && !busy && !drafting && !text && (
        <div className="box stack">
          <b>对方允许本题使用 Codex</b>
          <CodexChoice choice={codex} change={connect} />
          {codex && (
            <Btn tone="soft" icon={Sparkles} onClick={() => work(() => draft(codex))}>
              确认发给 Codex 起草
            </Btn>
          )}
        </div>
      )}
      {local && !busy && !drafting && !text && <Pace quick={quick} change={setQuick} />}
      {drafting ? (
        <div className="partner-foot">
          <span className="ai-wait" role="status">
            <Sparkles size={16} />
            模型正在起草…
          </span>
          <Btn icon={Square} onClick={stop}>
            停止
          </Btn>
        </div>
      ) : (
        <div className="partner-foot">
          {local && !text && (
            <Btn icon={Sparkles} disabled={busy} tone="soft" onClick={() => work(draft)}>
              用本机模型起草
            </Btn>
          )}
          <Btn icon={ArrowRight} disabled={busy || !text.trim()} tone="accent" onClick={() => work(preview)}>
            预览答复
          </Btn>
        </div>
      )}
    </>
  );
}
