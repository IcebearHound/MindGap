import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newLesson, type Lesson } from '../studio/src/core/model.ts';
import { mailbox, type Offer, type Transport } from '../studio/src/link/files.ts';
import {
  alreadySaved,
  capturePosition,
  locateMemo,
  makeMemo,
  memoLimit,
  positionName,
  readMemo,
  reference,
  unchanged,
} from '../studio/src/link/position.ts';

const msg = '请看第三页\n这里用哪种方法？';
const source: Lesson = {
  ...newLesson(
    '概率论',
    '条件概率',
    [
      { title: '第一页', text: '一' },
      { title: '第二页', text: '二' },
      { title: '分母的含义', text: '这一页的正文不传送。', source: '机密原稿' },
    ],
    'iris',
    '2026-09-08',
  ),
  deck: 'private-deck',
  audio: 'private-recording',
  page: 2,
  pos: 26.9,
  duration: 100,
  anchors: { 2: 25 },
};

const at = capturePosition(source, { page: 2, time: 26.9 });
const attach = () => makeMemo(msg, { lesson: source, at });
const asFile = (text: string) => new File([text], positionName, { type: 'text/plain' });

test('纯文字不解析位置，附位置时旧版仍能直接阅读；不包含课件、录音标识和原页文字', async () => {
  const file = await attach();
  assert.equal(file.type, 'text/plain');
  assert.equal(reference(at), 'P3 · 00:26');
  const body = await file.text();
  for (const value of [msg, 'P3 · 00:26', source.course, source.title]) assert.ok(body.includes(value));
  for (const value of [source.id, source.deck!, source.audio!, ...Object.values(source.slides[2])]) {
    assert.ok(!body.includes(value));
  }
  const plain = await makeMemo(body);
  assert.equal(plain.name, '课堂便笺.txt');
  assert.deepEqual(await readMemo(plain), { text: body });
  const memo = await readMemo(file);
  assert.equal(memo.text, msg);
  assert.equal(memo.position?.time, 26);
  assert.equal(memo.position?.page, 2);
  const long = { ...source, duration: 604800 };
  const last = capturePosition(long, { page: 0, time: long.duration });
  const hourMemo = await readMemo(await makeMemo(msg, { lesson: long, at: last }));
  assert.equal(hourMemo.position?.time, long.duration);
});

test('只认唯一同版原页，不用当前课或同名副本代替，时长不足不截断', async () => {
  const p = (await readMemo(await attach())).position!;
  const clone = { ...source, id: 'copy' };
  const other = { ...source, title: '剪辑入门', page: 1, pos: 8 };
  assert.equal((await locateMemo(p, [clone, other, source])).lesson, source);
  assert.equal((await locateMemo(p, [clone])).lesson, undefined);
  assert.equal((await locateMemo(p, [source, { ...source }])).lesson, undefined);
  assert.match((await locateMemo(p, [other])).reason!, /没有同名/);
  assert.match((await locateMemo(p, [{ ...source, duration: 25.99 }])).reason!, /时长/);
  assert.match(
    (await locateMemo(p, [{ ...source, slides: source.slides.slice(0, 2) }])).reason!,
    /没有这一页/,
  );
  for (const change of [
    { audio: 'new' },
    { deck: 'new' },
    { anchors: { 2: 28 } },
    { slides: source.slides.map((s, i) => (i === 2 ? { ...s, text: '同标题不同内容' } : s)) },
  ]) {
    const newer = { ...source, ...change };
    assert.equal((await locateMemo(p, [newer])).lesson, undefined);
    assert.equal(unchanged(source, newer, p), false);
  }
  const moved = { ...source, page: 0, pos: 0 };
  assert.equal((await locateMemo(p, [moved])).lesson, moved);
  assert.equal(unchanged(source, moved, p), true);
  assert.equal(unchanged(source, undefined, p), false);
  const note = {
    id: 'n',
    text: msg,
    time: 26,
    pinnedPage: 2,
    type: 'note' as const,
    star: false,
    created: '2026-09-08',
    updated: 1,
  };
  assert.equal(alreadySaved({ ...source, notes: [note] }, p), note);
  assert.equal(alreadySaved({ ...source, notes: [{ ...note, pinnedPage: 1 }] }, p), undefined);
});

test('伪造位置、畸形文字和超长载荷不能触发定位', async () => {
  const body = await (await attach()).text();
  for (const edited of [body.replace('00:26', '00:24'), body.replace('P3', 'P2'), '修改' + body]) {
    const p = (await readMemo(asFile(edited))).position!;
    assert.equal((await locateMemo(p, [source])).lesson, undefined);
  }
  for (const invalid of [
    body + '\n',
    body + body,
    body.replace('P3', 'P0'),
    body.replace('P3', 'P20001'),
    body.replace('00:26', '00:60'),
    body.replace('00:26', '168:00:01'),
    body.replace('概率论', '概率\u202e论'),
    body.replace('MG1.', 'MG2.'),
    'x'.repeat(64001),
  ])
    await assert.rejects(readMemo(asFile(invalid)));
  await assert.rejects(readMemo(new File([Uint8Array.of(255)], positionName, { type: 'text/plain' })));
  await assert.rejects(readMemo(new File([body], positionName, { type: 'image/png' })));
  await assert.rejects(makeMemo(body, { lesson: source, at }));
  await assert.rejects(makeMemo(' '));
  await assert.rejects(makeMemo('字'.repeat(memoLimit + 1)));
  await assert.rejects(readMemo(asFile(body.replace(msg, '字'.repeat(memoLimit + 1)))));
  const full = '字'.repeat(memoLimit);
  assert.equal((await readMemo(await makeMemo(full, { lesson: source, at }))).text, full);
  for (const position of [
    { page: 3, time: 1 },
    { page: -1, time: 1 },
    { page: 2, time: 101 },
  ])
    assert.throws(() => capturePosition(source, position));
});

for (const mode of ['wifi', 'offline', 'bluetooth', 'bridge'] satisfies Transport[]) {
  test(mode + '：只用原有 note 邀请；拒绝不传正文，同意后接收者可核对原页', async () => {
    const file = await attach();
    const pending: { offer?: Offer; result?: File } = {};
    const events = {
      change(_lane: string, info: { file: Offer }) {
        pending.offer = info.file;
      },
      arrived(_meta: Offer, f: File) {
        pending.result = f;
      },
      askPhoto() {
        assert.fail();
      },
    };
    const frames: Uint8Array<ArrayBuffer>[] = [];
    const payload = Promise.withResolvers<void>();
    const sender = mailbox(
      mode,
      async (data) => {
        frames.push(data);
        if (data[0] === 2) payload.resolve();
      },
      events,
    );
    const recipient = mailbox(mode, async (data) => sender.handle(data), events);
    await sender.offer(file, 'note');
    const invitation = frames.shift()!;
    assert.equal(frames.length, 0);
    const description = new TextDecoder().decode(invitation);
    for (const value of [source.id, source.title, source.course, msg, '00:26', 'MG1.'])
      assert.ok(!description.includes(value));
    await recipient.handle(invitation);
    assert.equal(pending.offer?.kind, 'note');
    assert.equal(pending.offer?.mark, undefined);
    await recipient.stop('from', 'declined');
    assert.equal(frames.length, 0);
    assert.equal(pending.result, undefined);
    const id = await sender.offer(file, 'note');
    await recipient.handle(frames.shift()!);
    await recipient.accept(id);
    await payload.promise;
    assert.equal(frames.length, 1);
    await recipient.handle(frames.shift()!);
    assert.ok(pending.result);
    const received = await readMemo(pending.result);
    assert.equal(received.text, msg);
    assert.equal((await locateMemo(received.position!, [source])).lesson, source);
    sender.close();
    recipient.close();
  });
}
