import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newLesson } from '../studio/src/core/model.ts';
import { mailbox, type FileState } from '../studio/src/link/files.ts';
import { invitationLife, matchesSpot, photoTarget, spotAt } from '../studio/src/link/photoInvite.ts';
import { join, stringOf, utf8, type Bytes } from '../studio/src/network/codec.ts';

function example() {
  const l = newLesson(
    '校内课堂',
    '私有课名',
    [
      { title: '第一页', text: '私有文本' },
      { title: '第二页', text: '' },
    ],
    'iris',
    '2026-12-01',
  );
  l.duration = 80;
  l.audio = 'recording-1';
  l.deck = 'deck-1';
  const spot = spotAt(l, { page: 0, time: 23.999999 })!;
  const grant = () => {};
  const invite = { id: crypto.randomUUID(), spot, grant, expires: Date.now() + invitationLife };
  return { l, spot, grant, invite };
}

test('邀请回图保留亚毫秒位置；主动拍照与相册不认领等待中的邀请', () => {
  const { l, spot, invite, grant } = example();
  const latest = spotAt(l, { page: 1, time: 42.1 })!;
  const reply = photoTarget(invite.id, invite, latest, grant);
  assert.equal(reply?.spot, spot);
  assert.equal(reply?.spot?.time, 23.999999);
  assert.equal(reply.grant, grant);
  assert.equal(photoTarget(undefined, invite, latest, grant)?.spot, latest);
  assert.equal(photoTarget(undefined, undefined, latest, grant)?.grant, grant);
  for (const pending of [
    undefined,
    { ...invite, id: crypto.randomUUID() },
    { ...invite, expires: Date.now() },
  ]) {
    assert.equal(photoTarget(invite.id, pending, latest, grant), undefined);
  }
});

test('授权撤回、重新开启、邀请之后才授权：不自动接收，也不把原位置挪到当前页', () => {
  const { spot, invite, grant } = example();
  const later = () => {};
  for (const target of [
    photoTarget(invite.id, invite, undefined, undefined),
    photoTarget(invite.id, invite, undefined, later),
    photoTarget(invite.id, { ...invite, grant: undefined }, undefined, grant),
  ]) {
    assert.equal(target?.grant, undefined);
    assert.equal(target?.spot, spot);
  }
});

test('课件、同名页、录音或录制会话变化后不可复用，正常翻页仍有效', () => {
  const { spot, l } = example();
  assert.ok(matchesSpot(spot, { ...l, page: 1, pos: 40 }));
  for (const stale of [
    undefined,
    { ...l, id: 'other' },
    { ...l, deck: 'deck-2' },
    { ...l, audio: 'recording-2' },
    { ...l, duration: 20 },
    { ...l, slides: [] },
    { ...l, slides: [{ ...l.slides[0], text: '换版' }, l.slides[1]] },
  ])
    assert.equal(matchesSpot(spot, stale), false);
  assert.equal(matchesSpot(spot, l, 'new-take'), false);
  const recording = spotAt(l, { page: 1, time: 82 }, 'live')!;
  assert.equal(matchesSpot(recording, l, 'live'), true);
  assert.equal(matchesSpot(recording, l, 'next'), false);
  assert.equal(matchesSpot(recording, l), false);
  assert.equal(spotAt(l, { page: 2, time: 1 }), undefined);
  assert.equal(spotAt(l, { page: 1, time: 82 }), undefined);
});

function channel() {
  const frames: Bytes[] = [];
  const questions: [string, boolean][] = [],
    ends: [string, string][] = [],
    files: FileState[] = [];
  const box = mailbox(
    'offline',
    async (b) => {
      frames.push(b);
    },
    {
      change(lane, state) {
        if (lane === 'from') files.push(state);
      },
      askPhoto(id, anchored) {
        questions.push([id, anchored]);
      },
      endPhoto(id, reason) {
        ends.push([id, reason]);
      },
      arrived: () => assert.fail('未同意前不应收到图片'),
    },
  );
  const read = () => JSON.parse(stringOf(frames.shift()!.subarray(1)));
  const receive = (frame: object) => box.handle(join(Uint8Array.of(1), utf8(JSON.stringify(frame))));
  return { box, read, receive, questions, ends, files, frames };
}

const image = new File(['photo bytes'], 'board.png', { type: 'image/png' });
test('邀请和回图只增加随机标识与能力位；拒绝收件后无内容传输', async () => {
  const a = channel(),
    b = channel();
  const { invite } = example();
  await a.box.askCamera(invite.id);
  const photo = a.read();
  assert.deepEqual(photo, { op: 'photo', id: invite.id, anchored: true });
  await b.receive(photo);
  assert.deepEqual(b.questions, [[invite.id, true]]);
  const id = await b.box.replyPhoto(image, invite.id);
  const request = b.read();
  assert.deepEqual(request, {
    op: 'offer',
    item: { id, photoFor: invite.id, name: image.name, size: image.size, type: image.type, kind: 'photo' },
  });
  await a.receive(request);
  assert.equal(a.files[0].state, 'waiting');
  assert.equal(a.files[0].bytes, 0);
  assert.equal(b.frames.length, 0);
  await a.box.stop('from', 'declined');
  await b.receive(a.read());
  assert.equal(b.frames.length, 0);
  await b.box.offer(image, 'photo');
  assert.equal(b.read().item.photoFor, undefined);
  for (const fields of [{ kind: 'file' }, { photoFor: '' }, { replyTo: crypto.randomUUID() }]) {
    await assert.rejects(a.receive({ op: 'offer', item: { ...request.item, ...fields } }));
  }
});

test('旧邀请沿用普通照片；取消邀请不误停文件，过快重复请求不会重新弹窗', async () => {
  const a = channel(),
    b = channel();
  await a.box.askCamera();
  const plain = a.read();
  assert.deepEqual(plain, { op: 'photo', id: plain.id });
  await b.receive(plain);
  assert.deepEqual(b.questions, [[plain.id, false]]);
  const id = await a.box.offer(image, 'file');
  await b.receive(a.read());
  await a.box.endPhoto(id, 'cancelled');
  await b.receive(a.read());
  assert.deepEqual(b.ends, [[id, 'cancelled']]);
  assert.equal(b.files.at(-1)?.state, 'waiting');
  const next = crypto.randomUUID();
  await a.box.askCamera(next);
  await b.receive(a.read());
  assert.equal(b.questions.length, 1);
  await a.receive(b.read());
  assert.deepEqual(a.ends, [[next, 'failed']]);
});
