import { z } from 'zod';
import { depths, levels, styles } from '../core/model.ts';
import type { Offer } from '../link/files.ts';
import { stringOf } from '../network/codec.ts';
import { maxRows, maxText } from '../study/packet.ts';
import type { Brief } from '../study/partner.ts';

// Only these exact file invitations belong to this feature. No subject, page,
// user identifiers, model or question text in the pre-consent metadata.
const mime = 'application/vnd.mindgap.study+json';
const names = { question: '一起看题.mgask', answer: '看题答复.mgreply' };
export const labels = { question: '看题邀请', answer: '看题答复', invalid: '无效的看题文件' };
export const maxAnswer = 24000;

export function partnerKind(file: Pick<Offer, 'kind' | 'name' | 'type' | 'size'>) {
  if (file.kind !== 'file') return;
  const kind = file.name === names.question ? 'question' : file.name === names.answer ? 'answer' : undefined;
  if (!kind && file.type !== mime) return;
  if (
    !kind ||
    file.type !== mime ||
    !Number.isSafeInteger(file.size) ||
    file.size <= 0 ||
    file.size > (kind === 'question' ? 24 : 76) * 1024
  )
    return 'invalid';
  return kind;
}

const text = (max: number) =>
  z
    .string()
    .max(max)
    .regex(
      /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]*$/u,
    );
const nonempty = (max: number) => text(max).refine((s) => /[^\s\p{Cf}]/u.test(s));
function numbered(s: string) {
  const rows = s.split('\n');
  return (
    rows.length <= maxRows &&
    rows.every((row, i) => {
      const prefix = '[E' + (i + 1) + '] ';
      if (!row.startsWith(prefix)) return false;
      const match =
        /^约?P([1-9]\d{0,4})(?:课件|(?:我的笔记|转写)(?:\d{1,3}:)?[0-5]\d:[0-5]\d)：(\S.*)$/u.exec(
          row.slice(prefix.length),
        );
      return !!match && Number(match[1]) <= 20000;
    })
  );
}
const brief = z
  .strictObject({
    page: z.int().min(0).max(19999),
    title: text(60),
    question: nonempty(1800),
    level: z.enum(levels),
    style: z.enum(styles),
    depth: z.enum(depths),
    text: nonempty(maxText).refine(numbered),
    partial: z.boolean(),
    allowCodex: z.literal(true).optional(),
  })
  .refine((b) => !b.allowCodex || !/^\[E\d+\] 约?P\d+我的笔记/m.test(b.text)) satisfies z.ZodType<Brief>;
const header = { v: z.literal(1), id: z.uuidv4() };
const message = z
  .discriminatedUnion('kind', [
    z.strictObject({ ...header, kind: z.literal('question'), brief }),
    z.strictObject({
      ...header,
      kind: z.literal('answer'),
      replyTo: z.uuidv4(),
      answer: nonempty(maxAnswer),
      model: z.boolean(),
      codex: z.literal(true).optional(),
    }),
  ])
  .refine((m) => m.kind !== 'answer' || !m.codex || m.model);
export type Message = z.infer<typeof message>;
export type Question = Extract<Message, { kind: 'question' }>;
export type Answer = Extract<Message, { kind: 'answer' }>;

export function makeFile(input: Message) {
  const result = message.safeParse(input);
  if (!result.success) throw Error('请检查文字长度、特殊字符和原文编号。');
  const file = new File([JSON.stringify(result.data)], names[input.kind], { type: mime });
  if (partnerKind({ kind: 'file', ...metadata(file) }) !== input.kind)
    throw Error('文字过长，请缩短后再发。');
  return file;
}

const metadata = ({ name, type, size }: File) => ({ name, type, size });
export async function readFile(offer: Offer, file: File): Promise<Message> {
  const kind = partnerKind(offer);
  const invalid = Error('这份看题内容格式不正确，请让对方重新发送。');
  if (
    !kind ||
    kind === 'invalid' ||
    file.size !== offer.size ||
    file.name !== offer.name ||
    file.type !== offer.type
  )
    throw invalid;
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== offer.size) throw invalid;
    const result = message.parse(JSON.parse(stringOf(new Uint8Array(bytes))));
    if (result.kind !== kind) throw invalid;
    return result;
  } catch {
    throw invalid;
  }
}
