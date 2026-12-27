import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { currentPlace, isBusy } from '../core/media.ts';
import { uid, type Lesson, type Source, type Turn } from '../core/model.ts';
import { ui } from '../core/navigation.ts';
import { timeline } from '../core/timeline.ts';
import { today } from '../core/time.ts';
import { change, confirmCurrentWorkspace, data, flush } from '../core/vault.ts';
import { clearInbox, link, useLink, type Inbox } from '../link/session.ts';
import { readAnswer } from '../study/marks.ts';
import type { Brief } from '../study/partner.ts';
import { makeFile, readFile, type Answer, type Question } from './message.ts';
import { sameDraft, type Ticket } from './follow.ts';

const lifetime = 15 * 60_000;
export const ended = '本次看题已结束。请在当前连接中重新发题。';
export const recording = '请先结束并保存录音。';
export const changed = '课堂材料已变化。请回到原页重新发题。';

type Preview = { brief: Brief; evidence: Source[] };
type Request = Preview & {
  ticket: Ticket;
  id: string;
  source: Lesson;
  time: number;
  delivered?: number;
  reply?: File;
  written?: string;
};
type Review = { file?: string; model: boolean; codex?: true; sent?: string };
type State = ReturnType<typeof useLink.getState>;
const state = useLink.getState;
// A request nonce travels inside the accepted file. The file id travels in
// the offer. A valid reply needs both *and* the still-live local connection.
const useRequests = create(() => new Map<string, Request>());
const requests = useRequests.getState;
const reviews = new Map<string, Review>();

function publish(key: string, request: Request) {
  useRequests.setState(new Map(requests()).set(key, request), true);
}

function finish(key: string, outcome: Ticket['end']) {
  const next = new Map(requests());
  const request = next.get(key);
  if (!request) return;
  request.ticket.end = outcome;
  next.delete(key);
  useRequests.setState(next, true);
}

function current(list: Map<string, Request>, lesson: Lesson, page: number, question: string) {
  for (const r of list.values())
    if (sameDraft(r, lesson.id, page, question) && original(r, [lesson])) return r;
}

export function useQuestion(lesson: Lesson, page: number, question: string) {
  return current(useRequests(), lesson, page, question);
}

function completed(transfer: State['to']) {
  if (!transfer || transfer.state === 'waiting' || transfer.state === 'progress') return;
  const id = transfer.file.id;
  const request = requests().get(id);
  if (transfer.state === 'delivered') {
    if (request && !request.delivered) {
      request.delivered = Date.now();
      publish(id, request);
    }
  } else {
    if (request) finish(id, transfer.state);
    for (const review of reviews.values()) if (review.sent === id) review.sent = undefined;
  }
}
useLink.subscribe((s, prev) => {
  if (s.pairId !== prev.pairId) {
    useRequests.setState(new Map(), true);
    reviews.clear();
    return;
  }
  if (s.to !== prev.to) completed(s.to);
  if (s.inbox !== prev.inbox) {
    for (const [key, r] of requests())
      if (r.reply && !s.inbox.some((i) => i.file === r.reply)) finish(key, r.ticket.end ?? 'removed');
    // Keep a tombstone for the nonce even after the recipient removes a file.
    for (const review of reviews.values())
      if (review.file && !s.inbox.some((i) => i.offer.id === review.file)) review.file = undefined;
  }
});

function expired(start: number) {
  const age = Date.now() - start;
  return age < 0 || age >= lifetime;
}

// Once expiry is observed, correcting the device clock must not make an
// old reply eligible again or prevent a fresh invitation for the same text.
function forgetExpired() {
  for (const [key, r] of requests()) if (r.delivered && expired(r.delivered)) finish(key, 'expired');
}

export function useDeadline(start?: number) {
  const bridge = useLink((s) => s.expires);
  const end = start === undefined ? undefined : Math.min(start + lifetime, bridge ?? Infinity);
  const [elapsed, finish] = useState<number>();
  useEffect(() => {
    if (end === undefined) return;
    const timer = setTimeout(() => finish(end), Math.max(0, end - Date.now()));
    return () => clearTimeout(timer);
  }, [end]);
  if (start === undefined || end === undefined || elapsed === end || Date.now() >= end || expired(start))
    return;
  return new Date(end).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

export function paired(s: State, item: Inbox) {
  return (
    s.stage === 'ready' &&
    !!item.pairId &&
    item.pairId === s.pairId &&
    s.inbox.some((i) => i.file === item.file)
  );
}

export function permitted(item: Inbox, layer: string) {
  if (!paired(state(), item) || expired(item.received)) throw Error(ended);
  check(layer);
}
function check(layer: string) {
  if (Date.now() >= (state().expires ?? Infinity)) throw Error(ended);
  if (isBusy() || data().pending) throw Error(recording);
  if (layer !== ui().layers.at(-1)?.id) throw Error('请先处理当前窗口。');
}

export async function sendQuestion(pair: string, source: Lesson, preview: Preview, layer: string) {
  check(layer);
  await confirmCurrentWorkspace(data());
  check(layer);
  if (pair !== state().pairId) throw Error(ended);
  if (!data().lessons.includes(source)) throw Error(changed);
  forgetExpired();
  const { brief } = preview;
  if (current(requests(), source, brief.page, brief.question)) throw Error('这题已发出，请查看看题进度。');
  if (requests().size >= 12) throw Error('还有 12 道题在等答复。请先处理收件箱，或重新配对。');
  const id = uid();
  const here = currentPlace(source);
  const time = here.page === brief.page ? here.time : timeline(source)[brief.page].start;
  const file = makeFile({ v: 1, kind: 'question', id, brief });
  const key = await link().offer(file, 'file');
  if (pair !== state().pairId || state().to?.file.id !== key) throw Error(ended);
  const ticket = { pair, transfer: key };
  publish(key, { ...preview, id, source, time, ticket });
  completed(state().to);
  return ticket;
}

// Immer preserves immutable source owners when the user merely turns a page,
// adds another answer, or makes an unrelated edit. A restored workspace with
// matching ids must not inherit requests from the old one.
export function original(r: Request, lessons: Lesson[]) {
  const a = r.source;
  const b = lessons.find((l) => l.id === a.id);
  if (
    !b ||
    b.title !== a.title ||
    b.course !== a.course ||
    b.slides !== a.slides ||
    b.cues !== a.cues ||
    b.anchors !== a.anchors ||
    b.projection !== a.projection ||
    b.duration !== a.duration ||
    b.audio !== a.audio ||
    b.deck !== a.deck ||
    (b.notes !== a.notes && r.evidence.some((s) => s.note))
  )
    return;
  return b;
}

export async function inspect(item: Inbox) {
  const packet = await readFile(item.offer, item.file);
  forgetExpired();
  if (!paired(state(), item) || expired(item.received)) throw Error(ended);
  if (packet.kind === 'question') {
    let review = reviews.get(packet.id);
    if (review && review.file !== item.offer.id) throw Error('本题已接收，请使用原邀请。');
    if (!review) {
      if (reviews.size >= 60) throw Error('本次连接已查看 60 道题。请重新配对。');
      review = { file: item.offer.id, model: false };
      reviews.set(packet.id, review);
    }
    return { kind: 'question' as const, packet, review };
  }
  const request = requests().get(packet.replyTo);
  if (
    !request ||
    request.ticket.pair !== item.pairId ||
    request.id !== packet.id ||
    (packet.codex && (!packet.model || !request.brief.allowCodex)) ||
    !request.delivered ||
    expired(request.delivered)
  )
    throw Error('找不到本次连接中待答的原题，可能已保存或过期。');
  if (request.reply && request.reply !== item.file) throw Error('本题已有答复，请查看先收到的那一份。');
  const parsed = readAnswer(packet.answer, request.evidence);
  if (!request.reply) {
    request.reply = item.file;
    publish(packet.replyTo, request);
  }
  return { kind: 'answer' as const, packet, request, parsed };
}

export type Letter = Awaited<ReturnType<typeof inspect>>;
export type Invitation = Extract<Letter, { kind: 'question' }>;
export type Response = Extract<Letter, { kind: 'answer' }>;

export function compose(item: Inbox, question: Question, review: Review, answer: string): Answer {
  return {
    v: 1,
    kind: 'answer',
    id: question.id,
    replyTo: item.offer.id,
    answer: answer.trim(),
    model: review.model,
    ...(review.codex && { codex: review.codex }),
  };
}

export async function reply(item: Inbox, message: Answer, layer: string) {
  permitted(item, layer);
  const review = reviews.get(message.id);
  if (
    !review ||
    review.file !== item.offer.id ||
    review.model !== message.model ||
    review.codex !== message.codex ||
    review.sent
  )
    throw Error('本题已答复或状态已改变，请重新查看。');
  const file = makeFile(message);
  const id = await link().offer(file, 'file');
  if (!paired(state(), item) || state().to?.file.id !== id) throw Error(ended);
  review.sent = id;
  completed(state().to);
}

export async function keep(item: Inbox, result: Response, layer: string) {
  const { packet, parsed, request: r } = result;
  permitted(item, layer);
  if (!r.written) await confirmCurrentWorkspace(data());
  forgetExpired();
  permitted(item, layer);
  if (requests().get(packet.replyTo) !== r || r.reply !== item.file || !r.delivered || expired(r.delivered))
    throw Error(ended);
  const lesson = original(r, data().lessons);
  if (!lesson) throw Error(changed);
  // Commit in memory once, even if the IndexedDB write needs a retry.
  if (!r.written) {
    const { page, question } = r.brief;
    const turn: Turn = {
      id: uid(),
      parentId: null,
      page,
      question,
      time: r.time,
      day: today(),
      createdAt: new Date().toISOString(),
      mode: packet.codex
        ? '模型生成 · 研读 · 对端 Codex'
        : packet.model
          ? '模型生成 · 研读 · 对端'
          : '同伴答复 · 对端',
      answer: parsed.answer,
      refs: parsed.refs,
    };
    change(lesson.id, (l) => {
      l.history.push(turn);
    });
    r.written = turn.id;
  }
  await flush();
  const saved = data()
    .lessons.find((l) => l.id === lesson.id)
    ?.history.find((h) => h.id === r.written);
  if (!saved) throw Error('原答复已移除，不能重复保存。');
  if (paired(state(), item)) {
    r.ticket.end = 'saved';
    clearInbox(item.offer.id);
  }
  return saved;
}
