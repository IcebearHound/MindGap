import type { Lesson } from '../core/model.ts';

// A model and a guide are alternative continuations of the same retrieval.
// The Windows bridge may still finish after a student has moved on; its late
// result (including rejection) must not settle or update the chosen guide.
export async function modelOrGuide(
  generate: (signal: AbortSignal) => Promise<string>,
  stop?: AbortSignal,
  guide?: AbortSignal,
) {
  stop?.throwIfAborted();
  if (guide?.aborted) return null;
  const running = new AbortController();
  const abort = () => running.abort();
  const interrupt = new Promise<null>((resolve) => {
    running.signal.addEventListener('abort', () => resolve(null), { once: true });
  });
  stop?.addEventListener('abort', abort);
  guide?.addEventListener('abort', abort);
  try {
    const text = await Promise.race([interrupt, generate(running.signal)]);
    stop?.throwIfAborted();
    if (guide?.aborted) return null;
    if (!text?.trim()) throw Error('模型没有给出可显示的回答。');
    return text;
  } finally {
    stop?.removeEventListener('abort', abort);
    guide?.removeEventListener('abort', abort);
  }
}

// This example tests the three elementary operations on one group, not the
// learner's entire SQL query. Keep it off unrelated pages and subjects.
export function checksCount(l: Lesson, page: number, question: string) {
  const text = l.slides[page]?.text ?? '';
  return (
    l.sample === 'sql' &&
    /\bCOUNT\s*\(\*\)/i.test(text) &&
    /\bcourse_id\b/i.test(text) &&
    /这页|这一页|本页|重修|选课|课程号|空值|计数|去重|\b(?:count|distinct|null|course_id)\b/i.test(question)
  );
}

export const countRule = 'COUNT(*) 数行，不要求课程号非空。';
export const generatedMode = (mode: string) => /^(?:模型生成 · |Qwen3 · 本机 · )/.test(mode);
