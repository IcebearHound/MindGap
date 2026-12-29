import { type Card, type Lesson, type Voice, isDemoAudio } from './model.ts';
import { clock } from './time.ts';

export type Selection = Pick<Voice, 'audio' | 'from' | 'to' | 'duration'>;
export const clipTime = (tick: number) => clock(tick / 10) + '.' + (tick % 10);
export const clipRange = (v: Selection) => clipTime(v.from) + ' – ' + clipTime(v.to);
export const clipLength = (v: Selection) => ((v.to - v.from) / 10).toFixed(1) + ' 秒';
export function spokenPrompt(question: string) {
  return question.includes('【　】') ? question.replaceAll('【　】', '（此处填空）') : undefined;
}
export function blankIn(text: string, word: string) {
  const result = checkBlank(text, word);
  return typeof result === 'string' ? undefined : result;
}
export function checkBlank(text: string, word: string) {
  const term = word.trim();
  if (term.length > 60) return '选得有点长，请缩短范围。';
  if (!/[\p{L}\p{N}]/u.test(term)) return '选区要包含文字或数字。';
  if (text.length > 1800) return '请先把转写分成短句。';
  const parts = text.trim().split(term);
  if (parts.length < 2) return '请照原句输入，留意大小写、空格和标点。';
  if (!/[\p{L}\p{N}]/u.test(parts.join(''))) return '请保留一部分原文作线索，换个短词试试。';
  // Hiding literal repetitions must not leave a combining mark, half of a
  // surrogate pair, or a joining character stranded next to a blank.
  if (
    /^(?:[\p{M}\p{Emoji_Modifier}\u200d]|[\udc00-\udfff])|[\ud800-\udbff\u200d]$/u.test(term) ||
    parts.some(
      (p, i) =>
        (i > 0 && /^[\p{M}\p{Emoji_Modifier}\u200d]/u.test(p)) ||
        (i < parts.length - 1 && p.endsWith('\u200d')),
    )
  )
    return '这个范围会拆开复合字符，请选完整的字。';
  const lead = '补全原句'.includes(term) ? '填写空缺' : '补全原句';
  const question = lead + ' · ' + parts.join('【　】');
  if (question.length > 1800) return '挖空后题目过长，请选更长的词组或先拆分原句。';
  if (question.includes(term)) return '题目里仍有这个词，请换一个。';
  return { question, answer: term, count: parts.length - 1 };
}

// A manually edited prompt or an annotation on the back may no longer be a
// verbatim cloze. Offer spelling clues only if the archived text proves it.
export function wordHint(card: Card) {
  const ref = card.basis?.refs[0];
  if (!card.voice || ref?.kind !== '转写') return;
  const mask = blankIn(ref.quote, card.answer);
  if (!mask || mask.question !== card.question) return;
  const { answer, count } = mask;
  const letters = Array.from(answer);
  const han = /^\p{Script=Han}+$/u.test(answer);
  if (!han && !/^[\x21-\x7e]+$/.test(answer)) return;
  const repeated = count > 1 ? '这 ' + count + ' 处填同样的内容。' : '';
  const start =
    letters.length >= 4 && /[\p{Script=Han}A-Za-z]/u.test(letters[0]) ? '开头是「' + letters[0] + '」。' : '';
  return repeated + '空缺处有 ' + letters.length + (han ? ' 个汉字。' : ' 个字符。') + start;
}

export const sameTrack = (l: Lesson, c: Card) => !c.voice || (!!c.voice.audio && l.audio === c.voice.audio);

// Deliberately keep the original audio even if another recording is attached.
// Never take a key supplied on a card as permission to open a different file.
export function recording(l: Lesson, v: Selection) {
  if (!v.audio) throw Error('建卡时的录音已移除。问题、卡背和复习记录仍在。');
  const track = { ...l, audio: v.audio, duration: v.duration };
  if (!isDemoAudio(track) && !l.files.some((f) => f.kind === 'audio' && f.id === v.audio))
    throw Error('未找到建卡时的录音。请在「课堂文件」里核对原件。');
  if (l.audio === v.audio && v.to / 10 > l.duration)
    throw Error('这段原声已超出录音范围。请回到课堂核对原件。');
  return track;
}

export function matchingVoice(l: Lesson, marker: string | undefined, cut: Selection) {
  return l.cards.find(
    (c) =>
      !c.archived &&
      c.note === marker &&
      c.voice &&
      c.voice.audio === cut.audio &&
      c.voice.from === cut.from &&
      c.voice.to === cut.to,
  );
}

// Also check archived cards. They are recoverable and must still be
// attached to the same bytes if brought back into the queue.
export function checksRecording(l: Lesson, id: string) {
  return l.cards.some((c) => c.voice?.audio === id);
}

export function matchesRecording(l: Lesson, id: string, stamp: string) {
  return l.cards.every((c) => c.voice?.audio !== id || c.voice.stamp === stamp);
}

export function removeAttachment(l: Lesson, id: string) {
  if (l.audio === id || l.deck === id || l.notes.some((n) => n.file === id))
    throw Error('这份文件正在课堂中使用。');
  l.files = l.files.filter((f) => f.id !== id);
  for (const c of l.cards) if (c.voice?.audio === id) delete c.voice.audio;
}

// A local content identifier, not the digest of a release asset. Hash fixed
// blocks one at a time so a long lecture never becomes one big ArrayBuffer.
// Keep the block size stable for backups created on different platforms.
const block = 4 * 1024 * 1024;
export async function voiceStamp(source: Blob, signal?: AbortSignal, progress?: (pct: number) => void) {
  signal?.throwIfAborted();
  if (!source.size) throw Error('这份录音是空的。');
  if (!globalThis.crypto?.subtle) throw Error('无法核对录音。请使用客户端或 HTTPS 网页。');
  const blocks = new Uint8Array(32 * Math.ceil(source.size / block));
  for (let pos = 0; pos < source.size; pos += block) {
    const bytes = await source.slice(pos, pos + block).arrayBuffer();
    signal?.throwIfAborted();
    const part = await crypto.subtle.digest('SHA-256', bytes);
    signal?.throwIfAborted();
    blocks.set(new Uint8Array(part), 32 * (pos / block));
    progress?.(Math.floor(((pos + bytes.byteLength) / source.size) * 100));
    signal?.throwIfAborted();
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', blocks));
  signal?.throwIfAborted();
  return Array.from(digest, (v) => v.toString(16).padStart(2, '0')).join('');
}
