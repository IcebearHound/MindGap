import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mailbox, type FileState } from '../studio/src/link/files.ts';
import { trackPhoto, type PhotoDraft } from '../studio/src/link/photoDraft.ts';
import { join, utf8 } from '../studio/src/network/codec.ts';

const file = new File(['original'], 'board.png', { type: 'image/png' });
const pairId = crypto.randomUUID();
const draft = { file, pairId, stage: 'preparing' } as const;
const waiting: FileState = {
  file: { name: file.name, type: file.type, size: 6, kind: 'photo', id: crypto.randomUUID() },
  state: 'waiting',
  bytes: 0,
};

test('只有同一张照片的送达回执释放原图，其他传送事件和进度不释放', () => {
  assert.equal(trackPhoto(undefined, waiting), undefined);
  assert.equal(trackPhoto(draft, { ...waiting, file: { ...waiting.file, kind: 'file' } }), draft);
  const sending = trackPhoto(draft, waiting)!;
  assert.equal(sending.stage, 'sending');
  assert.equal(sending.file, file);
  assert.equal(trackPhoto(sending, { ...waiting, state: 'progress', bytes: 6 }), sending);
  const done = { ...waiting, state: 'delivered', bytes: 6 } as const;
  assert.equal(trackPhoto(sending, { ...done, file: { ...done.file, id: crypto.randomUUID() } }), sending);
  assert.equal(trackPhoto(sending, done), undefined);
});

test('选图或传送中断、拒收、取消都暂存原图；旧回执和新请求不能改写暂存状态', () => {
  const sending = trackPhoto(draft, waiting)!;
  for (const [item, reason] of [
    [trackPhoto(draft), 'unsent'],
    [trackPhoto(sending), 'unconfirmed'],
    [trackPhoto(sending, { ...waiting, state: 'declined' }), 'declined'],
    [trackPhoto(sending, { ...waiting, state: 'cancelled' }), 'cancelled'],
    [trackPhoto(sending, { ...waiting, state: 'cancelled', bytes: 6 }), 'unconfirmed'],
    [trackPhoto(sending, { ...waiting, state: 'failed' }), 'unconfirmed'],
  ] as const) {
    assert.equal(item?.stage, 'held');
    assert.equal(item.reason, reason);
    assert.equal(item.file, file);
    assert.equal(trackPhoto(item), item);
    assert.equal(trackPhoto(item, waiting), item);
    assert.equal(trackPhoto(item, { ...waiting, state: 'delivered' }), item);
  }
});

test('发送至 100% 后等不到回执，允许重新发送；迟到的回执不影响重发', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let active: PhotoDraft | undefined = draft;
  let finish!: () => void;
  const sent = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const box = mailbox('offline', async () => {}, {
    change(lane, info) {
      assert.equal(lane, 'to');
      active = trackPhoto(active, info);
      if (info.state === 'progress' && info.bytes === info.file.size) finish();
    },
    askPhoto() {},
    arrived() {
      assert.fail();
    },
  });
  const control = (op: string, id: string) =>
    box.handle(join(Uint8Array.of(1), utf8(JSON.stringify({ op, id }))));
  const id = await box.offer(file, 'photo');
  await control('begin', id);
  await sent;
  t.mock.timers.tick(59_999);
  assert.equal(active?.stage, 'sending');
  t.mock.timers.tick(1);
  assert.equal(active?.stage, 'held');
  active = draft;
  const retry = await box.offer(file, 'photo');
  await control('done', id);
  assert.equal(active?.stage, 'sending');
  assert.notEqual(id, retry);
  box.close();
});
