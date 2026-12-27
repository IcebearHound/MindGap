import type { Lesson, Prefs, Source } from '../core/model.ts';
import { platform } from '../core/native.ts';
import { excerpt } from '../core/time.ts';
import { data } from '../core/vault.ts';
import { locate } from '../grounding/retrieve.ts';
import { asksForHint } from '../intelligence/voice.ts';
import { packet } from './packet.ts';
import type { Reading } from './prompt.ts';
import { readLocal } from './desk.ts';

// The pair never receives Source objects (lesson and note ids), a school or
// account name from the profile, goals, history, media, or model settings.
export type Brief = Pick<Reading, 'page' | 'question' | 'title' | 'level' | 'style' | 'depth'> & {
  text: string;
  partial: boolean;
  allowCodex?: true;
};

export async function prepareBrief(
  l: Lesson,
  page: number,
  question: string,
  profile: Prefs,
  includeNotes: boolean,
  signal: AbortSignal,
): Promise<{ brief: Brief; evidence: Source[] }> {
  signal.throwIfAborted();
  question = question.trim();
  if (!question || question.length > 1800) throw Error('请先写下问题，最多 1800 个字符。');
  if (!l.slides[page]) throw Error('找不到提问页，请重新打开课堂。');
  if (profile.style === '启发' || asksForHint(question)) throw Error('只给提示时请使用本机导学。');
  const found = await locate(l, page, question, excerpt(question, 175), true, signal);
  signal.throwIfAborted();
  const { text, partial, evidence } = packet(l, page, includeNotes ? 'notes' : 'lesson', found.choices);
  if (!text) throw Error('没有可供核对的文字，请先导入课件或校订转写。');
  const { style, depth, level } = profile;
  const brief = {
    page,
    title: excerpt(l.slides[page].title, 60),
    question,
    style,
    depth,
    level,
    text,
    partial,
  };
  return { brief, evidence };
}

// Only a deliberate action by the recipient can come here. Construct the
// instructions locally, without reading any of this device's lessons.
export async function draftBrief(brief: Brief, signal: AbortSignal, quick = false): Promise<string> {
  signal.throwIfAborted();
  const model = data().prefs.model;
  if (platform !== 'windows' || !model || model === '@qwen')
    throw Error('请先在这台电脑的讲解引擎中选择本机 Ollama 模型。');
  if (brief.style === '启发' || asksForHint(brief.question)) throw Error('本题只要提示，请手写回复。');
  const { page, title, question, style, depth, level, text, partial } = brief;
  return readLocal(
    model,
    { page, title, question, style, depth, level },
    { text, partial },
    signal,
    undefined,
    quick,
  );
}
