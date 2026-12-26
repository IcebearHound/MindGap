import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { limitOf, mailbox, type Transport, type FileState } from '../studio/src/link/files.ts';
import { secureLink, type PrivateEvents } from '../studio/src/link/private.ts';
import type { Wire } from '../studio/src/link/wire.ts';
import { fresh } from '../studio/src/network/codec.ts';
async function until(predicate: () => unknown, ms = 5000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > ms) throw Error('连接未进入预期状态。');
    await wait(3);
  }
}
function duo(mode: Transport = 'wifi') {
  const wires: Wire[] = [],
    rx: ((packet: Uint8Array) => void)[] = [],
    close: ((s?: string) => void)[] = [];
  const logs: Uint8Array[][] = [[], []];
  let dead = false;
  for (let i = 0; i <= 1; i++)
    wires.push({
      subscribe(onData, onEnd) {
        rx[i] = onData;
        close[i] = onEnd;
        return () => {
          rx[i] = () => {};
          close[i] = () => {};
        };
      },
      async send(data) {
        if (dead) throw Error('disconnected');
        assert.ok(data.length > 0 && data.length <= 16384);
        logs[i].push(data.slice());
        queueMicrotask(() => rx[1 - i]?.(data.slice()));
      },
      close() {
        if (!dead) {
          dead = true;
          close[1 - i]?.();
        }
      },
    });
  const codes: string[] = [],
    confirm: (() => Promise<void>)[] = [],
    end: string[] = [],
    letters: File[][] = [[], []],
    lanes: FileState[][] = [[], []];
  const calls = [0, 0];
  const mail: ReturnType<typeof mailbox>[] = [];
  const events = (i: number): PrivateEvents => ({
    verify(code, tap) {
      codes[i] = code;
      confirm[i] = tap;
    },
    ready(send) {
      mail[i] = mailbox(mode, send, {
        change(_, s) {
          lanes[i].push(s);
        },
        arrived(_, f) {
          letters[i].push(f);
        },
        askPhoto() {
          calls[i]++;
        },
      });
    },
    message: (packet) => mail[i].handle(packet),
    closed(reason) {
      end[i] = reason;
      mail[i]?.close();
    },
  });
  const stops = wires.map((w, i) => secureLink(w, !i, events(i)));
  async function pair() {
    await until(() => confirm[0] && confirm[1]);
    assert.match(codes[0], /^\d{6}$/);
    assert.equal(codes[0], codes[1]);
    await confirm[1]();
    await wait(8);
    assert.equal(mail.length, 0);
    await confirm[0]();
    await until(() => mail[0] && mail[1]);
  }
  return { rx, logs, mail, pair, codes, letters, calls, end, lanes, stops };
}
test('双屏确认后才可看到邀请；接收前无文件本体；双向同时传大图、资料，均获对端回执', async () => {
  const { logs, mail, pair, letters, lanes, stops, calls } = duo();
  await pair();
  const left = new File([fresh(16000), new Uint8Array(5198800), fresh(2400)], '课堂照片.jpg', {
    type: 'image/jpeg',
  });
  const right = new File([new Uint8Array(1900102), fresh(321)], '测验.pptx');
  await Promise.all([mail[0].offer(left, 'photo'), mail[1].offer(right, 'file')]);
  await until(() => lanes.every((l) => l.length === 2));
  assert.ok(lanes.flat().every((s) => s.state === 'waiting' && s.bytes === 0));
  assert.equal(logs[0].length + logs[1].length, 7);
  for (const list of logs) for (const packet of list) assert.ok(!Buffer.from(packet).includes('课堂照片'));
  await Promise.all([mail[1].accept(lanes[0][0].file.id), mail[0].accept(lanes[1][0].file.id)]);
  await until(() => letters[0].length && letters[1].length);
  await until(() => lanes.every((l) => l.filter((s) => s.state === 'delivered').length === 2));
  assert.deepEqual(await letters[1][0].arrayBuffer(), await left.arrayBuffer());
  assert.deepEqual(await letters[0][0].arrayBuffer(), await right.arrayBuffer());
  assert.equal(letters[1][0].name, left.name);
  await mail[0].askCamera();
  await until(() => calls[1] === 1);
  stops[0]();
});
test('拒绝和中途断开不会产生残件，再次可发；重复的受保护消息不被接纳', async () => {
  const { rx, logs, mail, pair, letters, lanes, end } = duo();
  await pair();
  const text = new File(['我有一个问题'], '提问.txt');
  await mail[1].offer(text, 'note');
  await until(() => lanes[0].length);
  await mail[0].stop('from', 'declined');
  await until(() => lanes[1].at(-1)?.state === 'declined');
  assert.equal(letters[0].length, 0);
  await mail[1].offer(text, 'note');
  await until(() => lanes[0].at(-1)?.state === 'waiting');
  rx[0](logs[1].at(-1)!);
  await until(() => end[0] && end[1]);
  assert.equal(letters[0].length, 0);
});
test('直传和中转各有上限；跨网大文件在本机停止，不触发对方邀请', async () => {
  const mb = 1024 * 1024;
  assert.equal(limitOf('library', 'wifi'), 512 * mb);
  assert.equal(limitOf('photo', 'offline'), 50 * mb);
  assert.equal(limitOf('photo', 'bluetooth'), 6 * mb);
  assert.equal(limitOf('photo', 'bridge'), 16 * mb);
  assert.equal(limitOf('sync', 'bridge'), 16 * mb);
  assert.equal(limitOf('note', 'bridge'), 64000);
  const testPair = duo('bridge');
  await testPair.pair();
  const before = testPair.logs.map((x) => x.length);
  const file = new File([new Uint8Array(16 * mb + 1)], 'large.jpg');
  await assert.rejects(testPair.mail[0].offer(file, 'photo'), /16 MB/);
  assert.deepEqual(
    testPair.logs.map((x) => x.length),
    before,
  );
  assert.equal(testPair.lanes[1].length, 0);
  testPair.stops[0]();
});

test('未配对时断开不传输数据，超限或空文件不会发出邀请', async () => {
  const a = duo();
  a.stops[1]();
  await until(() => a.end[0] && a.end[1]);
  assert.equal(a.mail.length, 0);
  const b = duo();
  await b.pair();
  await assert.rejects(b.mail[0].offer(new File([], 'empty'), 'file'), /空文件/);
  await assert.rejects(b.mail[0].offer(new File([new Uint8Array(65000)], 'huge.txt'), 'note'), /文字过长/);
  b.stops[0]();
});
