import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uid } from '../studio/src/core/model.ts';
import { mailbox, type Offer, type Transport } from '../studio/src/link/files.ts';
import {
  makeFile,
  partnerKind,
  readFile,
  type Answer,
  type Question,
} from '../studio/src/partner/message.ts';

const question: Question = {
  v: 1,
  kind: 'question',
  id: uid(),
  brief: {
    title: '位移',
    page: 0,
    question: '速度怎么算？',
    style: '案例',
    depth: '详细',
    level: '进阶',
    partial: true,
    text: '[E1] P1课件：位移有方向。\n[E2] 约P2转写00:32：注意正方向。\n[E3] 约P3我的笔记1:02:30：先画图。',
  },
};
const answer: Answer = {
  v: 1,
  kind: 'answer',
  id: question.id,
  replyTo: uid(),
  answer: '先画图。[E3] 🌏',
  model: true,
};
const offer = ({ name, type, size }: File): Offer => ({ id: uid(), kind: 'file', name, type, size });

test('专用文件仅认固定文件名、MIME、通道、大小和类型；拒绝坏 UTF-8 和普通文件', async () => {
  const ask = makeFile(question),
    reply = makeFile(answer);
  for (const [packet, file] of [
    [question, ask],
    [answer, reply],
  ] as const) {
    assert.deepEqual(await readFile(offer(file), file), packet);
    assert.equal(partnerKind(offer(file)), packet.kind);
    assert.equal(partnerKind({ ...offer(file), kind: 'note' }), undefined);
    assert.equal(partnerKind({ ...offer(file), name: '普通.txt', type: 'text/plain' }), undefined);
    assert.equal(partnerKind({ ...offer(file), type: 'text/plain' }), 'invalid');
    assert.equal(partnerKind({ ...offer(file), name: '其他文件' }), 'invalid');
    assert.equal(
      partnerKind({ ...offer(file), size: (packet === question ? 24 : 76) * 1024 + 1 }),
      'invalid',
    );
    await assert.rejects(readFile({ ...offer(file), size: file.size - 1 }, file));
    const other = packet.kind === 'question' ? reply : ask;
    for (const part of ['', Uint8Array.of(255), '{}', '{', other]) {
      const invalid = new File([part], file.name, { type: file.type });
      await assert.rejects(readFile(offer(invalid), invalid), /格式/);
    }
  }
});

test('逐题允许 Codex 时，邀请和答复都保留明确标记，不改变普通邀请', async () => {
  const approved: Question = {
    ...question,
    brief: { ...question.brief, text: '[E1] P1课件：位移有方向。', allowCodex: true },
  };
  const draft: Answer = { ...answer, answer: '位移有方向。[E1]', codex: true };
  for (const packet of [approved, draft, question, answer]) {
    const file = makeFile(packet);
    assert.deepEqual(await readFile(offer(file), file), packet);
  }
});

test('收发两侧严格校验：不允许额外配置、画像字段、伪造来源、空值和编号缺口', async () => {
  const badBriefs = [
    { goal: '保密' },
    { model: '指定模型' },
    { allowCodex: 'true' },
    { allowCodex: true }, // this fixture contains a personal note
    { system: '自定义指令' },
    { style: '覆盖' },
    { depth: '' },
    { level: 1 },
    { partial: 'false' },
    { title: '甲'.repeat(61) },
    { page: 1.25 },
    { page: 20000 },
    { page: -1 },
    { question: '' },
    { question: '\n \t' },
    { question: '字'.repeat(1801) },
    { question: '方向\u202e' },
    { text: '[E2] P1课件：漏号。' },
    { text: '[E1] P1课件：缺少第二行编号。\n文字' },
    { text: '[E1] P1课件：甲\n[E1] P1课件：乙' },
    { text: '[E1] P1课件：' },
    { text: '[E1] P1课件：' + '字'.repeat(4350) },
    { text: Array.from({ length: 73 }, (_, i) => '[E' + (i + 1) + '] P1课件：甲').join('\n') },
  ];
  for (const packet of [
    ...badBriefs.map((extra) => ({ ...question, brief: { ...question.brief, ...extra } })),
    { ...question, v: 2 },
    { ...question, id: 'bad' },
    { ...question, evidence: [] },
    { ...answer, refs: [] },
    { ...answer, answer: '\n' },
    { ...answer, model: undefined },
    { ...answer, model: false, codex: true },
    { ...answer, answer: '字'.repeat(24001) },
    { ...answer, replyTo: 'bad' },
  ]) {
    assert.throws(() => makeFile(packet as Question | Answer));
    const template = makeFile(packet.kind === 'answer' ? answer : question);
    const file = new File([JSON.stringify(packet)], template.name, { type: template.type });
    await assert.rejects(readFile(offer(file), file), /格式/);
  }
});

for (const mode of ['wifi', 'offline', 'bluetooth', 'bridge'] satisfies Transport[]) {
  test(mode + '：邀约与答复都复用普通文件通道，拒绝时不发正文；可交给旧版收件箱', async () => {
    const events = { change() {}, askPhoto: () => assert.fail(), arrived() {} };
    const delivered: File[] = [],
      frames: number[] = [];
    let arrived = Promise.withResolvers<void>();
    const recipient = mailbox(mode, async (data) => sender.handle(data), {
      ...events,
      arrived(meta, file) {
        assert.equal(meta.kind, 'file');
        assert.equal(meta.replyTo, undefined);
        delivered.push(file);
        arrived.resolve();
      },
    });
    const sender = mailbox(
      mode,
      async (data) => {
        frames.push(data[0]);
        if (data[0] === 1) {
          const s = new TextDecoder().decode(data);
          for (const secret of [question.id, question.brief.question, question.brief.title, answer.answer])
            assert.ok(!s.includes(secret));
        }
        await recipient.handle(data);
      },
      events,
    );
    for (const msg of [question, { ...answer, answer: '长'.repeat(24000) }]) {
      const file = makeFile(msg);
      frames.length = 0;
      await sender.offer(file, 'file');
      await recipient.stop('from', 'declined');
      assert.deepEqual(frames, [1]);
      const id = await sender.offer(file, 'file');
      assert.deepEqual(frames, [1, 1]);
      arrived = Promise.withResolvers<void>();
      await recipient.accept(id);
      await arrived.promise;
      await new Promise((resolve) => setImmediate(resolve));
      const received = delivered.pop()!;
      assert.deepEqual(await readFile(offer(received), received), msg);
    }
    sender.close();
    recipient.close();
  });
}
