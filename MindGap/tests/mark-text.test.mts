import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeMarker } from '../studio/src/core/markers.ts';
import { newLesson, uid } from '../studio/src/core/model.ts';
import { mailbox, type FileState, type Offer, type Transport } from '../studio/src/link/files.ts';
import {
  beforeExpiry,
  lineFile,
  lineLife,
  lineName,
  readLine,
  unchangedMark,
  withLine,
} from '../studio/src/link/markText.ts';
import { spotAt } from '../studio/src/link/photoInvite.ts';
import { join, stringOf, utf8 } from '../studio/src/network/codec.ts';

const sentence = '为什么不是两门课？';
test('只追加到原标记，保留翻页回退小数、疑问状态、星标和所有者', () => {
  const lesson = newLesson(
    '数据库',
    '聚合',
    [
      { title: '分组', text: '' },
      { title: '条件', text: '' },
    ],
    'iris',
    '2026-12-23',
  );
  lesson.audio = uid();
  lesson.projection = [
    { page: 0, start: 0 },
    { page: 1, start: 20 },
    { page: 0, start: 38.375 },
  ];
  for (const kind of ['question', 'keypoint'] as const) {
    const note = makeMarker(lesson, { page: 0, time: 39.75 }, false, kind);
    lesson.notes.push(note);
    const spot = spotAt(lesson, { page: 0, time: note.time })!;
    const target = { key: uid(), spot, note, expires: Date.now() + lineLife };
    assert.ok(unchangedMark(target, { ...lesson, page: 1, pos: 24 }));
    const updated = withLine(note, sentence);
    assert.equal(updated.text, note.text + '\n' + sentence);
    assert.equal(updated.id, note.id);
    assert.equal(updated.type, note.type);
    assert.equal(updated.star, note.star);
    assert.equal(updated.pinnedPage, 0);
    assert.equal(updated.time, kind === 'question' ? 38.375 : 39.75);
    for (const changed of [
      { ...lesson, id: uid() },
      { ...lesson, audio: uid() },
      { ...lesson, deck: uid() },
      { ...lesson, slides: lesson.slides.map((x) => ({ ...x })) },
      { ...lesson, notes: [{ ...note }] },
      { ...lesson, notes: [{ ...note, text: '已编辑' }] },
      { ...lesson, notes: [updated] },
      { ...lesson, notes: [] },
    ])
      assert.ok(!unchangedMark(target, changed));
    assert.ok(!unchangedMark(target, lesson, uid()));
    assert.ok(beforeExpiry(target.expires, target.expires - 1));
    assert.ok(!beforeExpiry(target.expires, target.expires));
    assert.ok(!beforeExpiry(target.expires, target.expires - lineLife - 1));
  }
});

test('限制 240 个字符，非 UTF-8、控制字符和空白不能成为标记内容', async () => {
  const value = '问'.repeat(240);
  assert.equal(await readLine(lineFile(value)), value);
  assert.equal(await readLine(lineFile('  ' + sentence + '\n')), sentence);
  for (const bad of ['', ' \n ', '\u200b', 'a\u202eb', 'c\u0000', '\udfff', value + 'a']) {
    assert.throws(() => lineFile(bad));
    if (bad !== '\udfff') await assert.rejects(readLine(new File([bad], lineName, { type: 'text/plain' })));
  }
  await assert.rejects(readLine(new File([Uint8Array.of(255)], lineName, { type: 'text/plain' })));
});

test('补充不能伪装为自动接收的固定标记、照片、其他便笺或回传文件', async () => {
  const box = mailbox('offline', async () => assert.fail(), {
    change() {
      assert.fail();
    },
    askPhoto() {
      assert.fail();
    },
    arrived() {
      assert.fail();
    },
  });
  const { name, type, size } = lineFile(sentence);
  const meta: Offer = { id: uid(), name, type, size, kind: 'note', markFor: uid() };
  for (const changes of [
    { markFor: 'bad' },
    { kind: 'photo' },
    { photoFor: uid() },
    { replyTo: uid() },
    { mark: 'question', name: '没跟上.txt', size: utf8('随堂标记：没跟上').length },
    { name: '普通.txt' },
    { type: 'text/html' },
    { size: 721 },
  ]) {
    const body = JSON.stringify({ op: 'offer', item: { ...meta, ...changes } });
    await assert.rejects(box.handle(join(Uint8Array.of(1), utf8(body))));
  }
});

for (const mode of ['wifi', 'offline', 'bridge', 'bluetooth'] satisfies Transport[]) {
  test(mode + '：新回执只增加一次性标识，未同意不发正文，送达与确认已存分离', async () => {
    const key = uid(),
      received: File[] = [],
      saved: string[] = [],
      sent: FileState[] = [];
    const frames: Uint8Array[] = [];
    let win!: ReturnType<typeof mailbox>;
    const phone = mailbox(
      mode,
      async (data) => {
        frames.push(data);
        await win.handle(data);
      },
      {
        change(_, s) {
          sent.push(s);
        },
        arrived() {
          assert.fail();
        },
        askPhoto() {
          assert.fail();
        },
        added(id) {
          saved.push(id);
        },
      },
    );
    win = mailbox(
      mode,
      async (data) => {
        if (data[0] === 1) assert.ok(!stringOf(data.subarray(1)).includes('私密课堂'));
        await phone.handle(data);
      },
      {
        change() {},
        askPhoto() {
          assert.fail();
        },
        arrived(_, file) {
          received.push(file);
        },
        async mark() {
          return { page: 2, time: 22, textKey: key, title: '私密课堂' };
        },
      },
    );
    const mark = await phone.mark('question');
    await win.accept(mark);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(sent.at(-1)?.receipt, { page: 2, time: 22, textKey: key });
    frames.length = 0;
    await phone.addLine(sentence, key);
    assert.equal(frames.length, 1);
    const meta = JSON.parse(stringOf(frames[0].subarray(1)));
    assert.deepEqual(meta.item, {
      id: meta.item.id,
      kind: 'note',
      name: lineName,
      type: 'text/plain',
      size: utf8(sentence).length,
      markFor: key,
    });
    await win.stop('from', 'declined');
    assert.equal(received.length, 0);
    assert.equal(sent.at(-1)?.state, 'declined');
    const id = await phone.addLine(sentence, key);
    await win.accept(id);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(await readLine(received[0]), sentence);
    assert.equal(sent.at(-1)?.state, 'delivered');
    assert.deepEqual(saved, []);
    await win.added(id);
    assert.deepEqual(saved, [id]);
    win.close();
    phone.close();
  });
}
