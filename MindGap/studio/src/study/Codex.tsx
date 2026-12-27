import { useEffect, useState } from 'react';
import { Cable, Check } from 'lucide-react';
import { call } from '../core/native.ts';
import { Btn, ErrorLine, Field } from '../ui/common.tsx';
import { asksForHint } from '../intelligence/voice.ts';
import { classroomLines, verifyRequirements } from './facts.ts';
import type { Brief } from './partner.ts';
import { readingPrompt } from './prompt.ts';

export type Codex = { kind: 'Codex'; name: string; models: string[] };
export function CodexChoice({ choice, change }: { choice?: Codex; change: (choice?: Codex) => void }) {
  const [checking, check] = useState<AbortController>();
  const [error, problem] = useState('');
  useEffect(() => () => checking?.abort(), [checking]);
  async function connect() {
    if (checking) return;
    const ctl = new AbortController();
    check(ctl);
    problem('');
    change();
    try {
      const models = await call<string[]>('codex.status', {}, 40000, ctl.signal);
      if (!Array.isArray(models)) throw Error('请更新 Windows 客户端。');
      if (!ctl.signal.aborted) change({ kind: 'Codex', name: '', models });
    } catch (e) {
      if (!ctl.signal.aborted) problem((e as Error).message);
    } finally {
      check(undefined);
    }
  }
  return (
    <>
      <p className="sub small-text">
        沿用这台电脑上 Codex 的登录。连接只查状态和内置模型列表，不发送课堂内容。
      </p>
      <Btn icon={choice ? Check : Cable} spin={!!checking} onClick={connect}>
        {checking ? '正在检查 Codex…' : choice ? '已连接 · 重新检查' : '一键连接 Codex'}
      </Btn>
      <ErrorLine message={error} />
      {choice && (
        <Field label="Codex 模型" hint="内置列表不代表账号权限，也可沿用 CLI 默认模型。">
          <select value={choice.name} onChange={(e) => change({ ...choice, name: e.target.value })}>
            <option value="">CLI 默认</option>
            {choice.models.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </Field>
      )}
      <p className="sub small-text">
        生成时会把本题文字发给 Codex 服务，使用电脑账号额度。每题独立，不读现有聊天。
      </p>
    </>
  );
}

export function askCodex(choice: Codex, prompt: { system: string; question: string }, signal: AbortSignal) {
  return call<string>('codex.ask', { model: choice.name, ...prompt }, 430000, signal);
}

export async function partnerCodex(choice: Codex, brief: Brief, signal: AbortSignal) {
  if (!brief.allowCodex || brief.style === '启发' || asksForHint(brief.question))
    throw Error('本题未允许使用 Codex。');
  const text = await askCodex(choice, readingPrompt(brief, brief), signal);
  signal.throwIfAborted();
  return verifyRequirements(text, brief.question, classroomLines(brief.text));
}
