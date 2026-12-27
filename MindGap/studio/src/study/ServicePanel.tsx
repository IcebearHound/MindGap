import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Cable, LoaderCircle, Send, Square, Trash2 } from 'lucide-react';
import { uid } from '../core/model.ts';
import { call, platform } from '../core/native.ts';
import { close, sheet, toast } from '../core/navigation.ts';
import { pause } from '../core/media.ts';
import { today } from '../core/time.ts';
import { data, useData } from '../core/vault.ts';
import { Btn, ErrorLine, Field, Row, Segments, Toggle, useLayer } from '../ui/common.tsx';
import type { Question } from '../partner/Ask.tsx';
import { Extracts, Topic } from '../partner/Extracts.tsx';
import { prepareBrief } from './partner.ts';
import { readingPrompt } from './prompt.ts';
import { readAnswer } from './marks.ts';
import { classroomLines, verifyRequirements } from './facts.ts';
import { settleQuestion } from './continue.ts';
import { askService, configure, type Service } from './service.ts';
import { askCodex, CodexChoice, type Codex } from './Codex.tsx';
import { PhoneAi } from './PhoneAi.tsx';
import './service.css';

// Keep even the endpoint out of the workspace, sync, archives and lesson history.
type Connection = Service | Codex;
const useConnection = create<{ service?: Connection }>(() => ({}));
const clear = () => useConnection.setState({ service: undefined });
window.addEventListener('pagehide', clear);

const local: Service = { kind: 'API', url: 'http://127.0.0.1:11434/v1', name: '', token: '' };
function Editor({ done, preview = false }: { done: () => void; preview?: boolean }) {
  const saved = useConnection((s) => s.service);
  const [draft, edit] = useState(saved && saved.kind !== 'Codex' ? saved : local);
  const [kind, choose] = useState<Connection['kind']>(saved?.kind ?? 'API');
  const [codex, connect] = useState<Codex | undefined>(saved?.kind === 'Codex' ? saved : undefined);
  const [error, problem] = useState('');
  const mcp = draft.kind === 'MCP';
  function update(patch: Partial<Service>) {
    problem('');
    edit({ ...draft, ...patch, ...(patch.url !== undefined ? { token: '' } : {}) });
  }
  function save() {
    try {
      if (kind === 'Codex' && !codex) return;
      useConnection.setState({ service: kind === 'Codex' ? codex : configure(draft) });
      done();
    } catch (e) {
      problem((e as Error).message);
    }
  }
  return (
    <div className="stack service-editor">
      <Segments
        label="接入方式"
        value={kind}
        options={[
          ...(platform === 'windows' ? ['Codex' as const] : []),
          { id: 'API', label: 'LLM API' },
          'MCP',
        ]}
        onChange={(next: Connection['kind']) => {
          if (next === kind) return;
          choose(next);
          update(next === 'MCP' ? { kind: next, url: 'http://127.0.0.1:8000/mcp', name: 'explain' } : local);
        }}
      />
      {kind === 'Codex' ? (
        <CodexChoice choice={codex} change={connect} />
      ) : (
        <>
          {!mcp && (
            <div className="actions">
              <Btn small onClick={() => update(local)}>
                本机
              </Btn>
              <Btn small onClick={() => update({ url: 'https://api.openai.com/v1', name: '' })}>
                OpenAI
              </Btn>
              <Btn small onClick={() => update({ url: 'https://api.deepseek.com', name: 'deepseek-flash' })}>
                DeepSeek
              </Btn>
            </div>
          )}
          <Field
            label={mcp ? 'MCP 地址' : 'API 地址'}
            hint={
              mcp
                ? 'Streamable HTTP · 只调用你指定的讲解工具。'
                : 'OpenAI 兼容接口，自动补全 /chat/completions。'
            }
          >
            <input
              type="url"
              spellCheck={false}
              autoComplete="off"
              maxLength={512}
              value={draft.url}
              onChange={(e) => update({ url: e.target.value })}
            />
          </Field>
          <Field
            label={mcp ? '工具名' : '模型 ID'}
            hint={mcp ? '工具须接受 prompt 文本，返回纯文字。' : '填写服务里的完整模型名。'}
          >
            <input
              spellCheck={false}
              autoComplete="off"
              maxLength={mcp ? 128 : 160}
              placeholder={mcp ? 'explain' : '例如 deepseek-r1:7b'}
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </Field>
          <Field label={mcp ? '访问令牌' : 'API Key'}>
            <input
              type="password"
              spellCheck={false}
              autoComplete="off"
              placeholder="无需鉴权可留空"
              maxLength={4096}
              value={draft.token}
              onChange={(e) => update({ token: e.target.value })}
            />
          </Field>
          <p className="sub small-text">
            127.0.0.1 指这台{platform === 'android' ? '手机' : '电脑'}，其他设备请填 HTTPS
            地址。配置只在当前窗口有效，修改地址会清空密钥。
          </p>
        </>
      )}
      <ErrorLine message={error} />
      <div className="partner-foot">
        {saved && (
          <Btn
            tone="quiet"
            icon={Trash2}
            onClick={() => {
              clear();
              done();
              toast('已清除连接和密钥');
            }}
          >
            清除连接
          </Btn>
        )}
        <Btn tone="accent" disabled={kind === 'Codex' && !codex} icon={Cable} onClick={save}>
          {preview ? '预览本题' : '本次使用'}
        </Btn>
      </div>
    </div>
  );
}

export function ServiceSettings() {
  const service = useConnection((s) => s.service);
  return platform === 'web' ? null : (
    <Row
      icon={Cable}
      title={platform === 'windows' ? 'Codex / LLM API / MCP' : 'LLM API / MCP'}
      sub={
        service
          ? service.kind + ' · ' + (service.name || 'CLI 默认') + ' · 每题确认后发送'
          : '可选。在「AI 讲解」逐题选择服务，默认仍在本机讲解。'
      }
      onClick={() => sheet('连接模型服务', <Editor done={() => close()} />, 's')}
    />
  );
}

type Ask = Question & { time: number; parentId?: string; onAnswer: (id: string) => void };
export function ServiceButton({ prepare }: { prepare: () => Ask }) {
  if (platform === 'web') return null;
  return (
    <>
      {platform === 'android' && (
        <button
          type="button"
          className="hint-btn phone-ai-button"
          aria-haspopup="dialog"
          onClick={() => {
            pause();
            sheet('问手机上的 AI', <Preview input={prepare()} />, 's');
          }}
        >
          问手机 AI
        </button>
      )}
      <button
        type="button"
        className="hint-btn service-button"
        aria-haspopup="dialog"
        onClick={() => {
          pause();
          sheet('用模型服务讲解', <Review input={prepare()} />, 's');
        }}
      >
        {platform === 'windows' && <Cable size={16} />}
        {platform === 'windows' ? 'Codex / API / MCP' : 'API / MCP'}
      </button>
    </>
  );
}

function Review({ input }: { input: Ask }) {
  const layer = useLayer();
  const service = useConnection((s) => s.service);
  const [editing, edit] = useState(false);
  if (!service || editing)
    return <Editor preview done={() => (useConnection.getState().service ? edit(false) : close(layer))} />;
  return <Preview input={input} service={service} change={() => edit(true)} />;
}

function Preview({ input, service, change }: { input: Ask; service?: Connection; change?: () => void }) {
  const { lesson, page, question, profile } = input;
  const layer = useLayer();
  const [attach, setAttach] = useState(true);
  const [pack, set] = useState<Awaited<ReturnType<typeof prepareBrief>>>();
  const [error, problem] = useState('');
  const [busy, sending] = useState(false);
  const active = useRef<AbortController | null>(null);
  const w = useData();
  const stale = w.lessons.find((l) => l.id === lesson.id) !== lesson;
  useEffect(() => {
    if (!attach || stale) return;
    const ctl = new AbortController();
    void prepareBrief(lesson, page, question, profile, false, ctl.signal).then(
      (v) => {
        if (!ctl.signal.aborted) set(v);
      },
      (e) => {
        if (!ctl.signal.aborted) problem(e.message);
      },
    );
    return () => ctl.abort();
  }, [attach, lesson, page, question, profile, stale]);
  useEffect(() => {
    if (stale) active.current?.abort();
    return () => active.current?.abort();
  }, [stale]);
  const brief = attach ? pack?.brief : undefined;
  function toggle(v: boolean) {
    problem('');
    set(undefined);
    setAttach(v);
  }
  function saveAnswer(raw: string) {
    if (
      data().lessons.find((l) => l.id === lesson.id) !== lesson ||
      (service && useConnection.getState().service !== service)
    )
      throw Error('课堂或连接已变化，请重新预览。');
    const checked = verifyRequirements(raw, question, classroomLines(brief?.text ?? ''));
    const result = readAnswer(checked, brief && pack ? pack.evidence : []);
    const id = uid();
    settleQuestion(lesson.id, {
      id,
      question,
      page,
      time: input.time,
      parentId: input.parentId ?? null,
      day: today(),
      createdAt: new Date().toISOString(),
      answer: result.answer,
      refs: result.refs,
      mode: [
        '模型生成',
        brief && '研读',
        service?.kind ?? 'AI App · 手动带回',
        brief?.partial && '选段',
        result.unknown && '部分编号无效',
        brief && profile.style,
        brief && profile.depth,
      ]
        .filter(Boolean)
        .join(' · '),
    });
    close(layer);
    input.onAnswer(id);
  }
  async function send() {
    if (
      !service ||
      active.current ||
      (attach && !brief) ||
      stale ||
      useConnection.getState().service !== service
    )
      return;
    const ctl = new AbortController();
    active.current = ctl;
    sending(true);
    problem('');
    try {
      const prompt = brief
        ? readingPrompt(brief, brief)
        : {
            system: '你是大学助教，请用中文回答。不确定之处请明确说明，不要捏造课堂依据。',
            question,
          };
      const raw =
        service.kind === 'Codex'
          ? await askCodex(service, prompt, ctl.signal)
          : await askService(
              service,
              prompt,
              (req, signal) => call('model.post', req, 185000, signal),
              ctl.signal,
            );
      ctl.signal.throwIfAborted();
      saveAnswer(raw);
    } catch (e) {
      if (!ctl.signal.aborted) problem((e as Error).message);
    } finally {
      if (active.current === ctl) {
        active.current = null;
        sending(false);
      }
    }
  }
  if (stale) return <ErrorLine message="课堂已变化，请关闭后重新预览。" />;
  if (!service)
    return (
      <PhoneAi
        question={question}
        brief={brief}
        attach={attach}
        toggle={toggle}
        error={error}
        save={saveAnswer}
      />
    );
  return (
    <div className="stack service-review">
      <div className="between">
        <div className="service-receiver">
          <b>
            {service.kind} · {service.name || 'CLI 默认'}
          </b>
          <small dir="ltr">
            {service.kind === 'Codex' ? '本机 CLI → Codex 服务 · 使用当前账号额度' : service.url}
          </small>
        </div>
        <Btn small disabled={busy} onClick={change}>
          更改
        </Btn>
      </div>
      {brief ? <Topic brief={brief} /> : <p className="prompt-box partner-text">{question}</p>}
      <Toggle
        title="附上课堂选段"
        checked={attach}
        disabled={busy}
        sub="含页标题、课件文字、校订或导入的转写和讲解要求。"
        onChange={toggle}
      />
      {brief ? (
        <Extracts brief={brief} expand />
      ) : (
        attach &&
        !error && (
          <div className="row sub" role="status">
            <LoaderCircle className="spin" size={16} />
            正在本机查找原文…
          </div>
        )
      )}
      <p className="sub small-text">
        只发送上方内容和讲解指令，不附笔记、文件或历史问答。服务方可能留存内容或收费。
      </p>
      <ErrorLine message={error} />
      {busy ? (
        <div className="between" role="status">
          <span className="row">
            <LoaderCircle className="spin" size={16} />
            等待讲解…
          </span>
          <Btn
            icon={Square}
            onClick={() => {
              active.current?.abort();
              active.current = null;
              sending(false);
              problem('已停止，已发出的文字无法撤回。');
            }}
          >
            停止
          </Btn>
        </div>
      ) : (
        <div className="partner-foot">
          <Btn onClick={() => close(layer)}>返回提问</Btn>
          <Btn icon={Send} tone="accent" disabled={attach && !brief} onClick={send}>
            确认发送
          </Btn>
        </div>
      )}
    </div>
  );
}
