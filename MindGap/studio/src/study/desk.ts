import { call } from '../core/native.ts';
import { readingPrompt, type Reading } from './prompt.ts';
import { classroomLines, verifyRequirements } from './facts.ts';
import type { Packet } from './packet.ts';

export async function readLocal(
  model: string,
  input: Reading,
  book: Pick<Packet, 'text' | 'partial'>,
  signal: AbortSignal,
  progress?: (stage: 'reading' | 'writing') => void,
  quick = false,
) {
  const payload = readingPrompt(input, book);
  const raw = await call<string>(
    'chat',
    { model, reading: true, ...(quick && { quick }), ...payload },
    345000,
    signal,
    progress,
  );
  signal.throwIfAborted();
  if (typeof raw !== 'string' || raw.length > 24000 || !raw.trim())
    throw Error('没有收到完整的研读结果。请缩小问题后再试。');
  return verifyRequirements(raw, input.question, classroomLines(book.text));
}
