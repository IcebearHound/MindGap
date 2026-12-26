import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMarker } from '../studio/src/core/markers.ts';
import { newLesson } from '../studio/src/core/model.ts';
import { mailbox, type FileState, type Offer, type Press, type Receipt } from '../studio/src/link/files.ts';
import { stringOf, type Bytes } from '../studio/src/network/codec.ts';

test('疑问从本次翻页边界回退，重点保留实际位置，回到同页不跳往首次出现', () => {
  const l = newLesson(
    '离散数学',
    '关系',
    [
      { title: '关系', text: '' },
      { title: '对称', text: '' },
    ],
    'iris',
    '2026-12-01',
  );
  l.audio = crypto.randomUUID();
  l.projection = [
    { page: 0, start: 0 },
    { page: 1, start: 20 },
    { page: 0, start: 38.375 },
  ];
  const at = { page: 0, time: 39.75 };
  const q = makeMarker(l, at, false, 'question');
  assert.deepEqual(
    [q.pinnedPage, q.time, q.type, q.star, q.text],
    [0, 38.375, 'question', false, '没跟上：关系'],
  );
  const k = makeMarker(l, at, false, 'keypoint');
  assert.deepEqual([k.pinnedPage, k.time, k.type, k.star, k.text], [0, 39.75, 'note', true, '重点：关系']);
  assert.equal(makeMarker(l, { page: 0, time: 51 }, false, 'question').time, 47);
  delete l.audio;
  assert.equal(makeMarker(l, at, true, 'question').time, 38.375);
  assert.equal(makeMarker(l, at, false, 'question').time, 39.75);
  assert.equal(l.notes.length, 0);
});

function channel(mark?: (o: Offer, k: Press) => Promise<Receipt>) {
  const wires: Bytes[][] = [[], []],
    states: FileState[][] = [[], []],
    ordinary: File[] = [];
  const sides = [0, 1].map((i) =>
    mailbox(
      'bluetooth',
      async (b) => {
        wires[i].push(b);
      },
      {
        change(_, s) {
          states[i].push(s);
        },
        arrived(_, f) {
          ordinary.push(f);
        },
        askPhoto() {},
        mark: i === 1 ? mark : undefined,
      },
    ),
  );
  const pass = async (i: number) => {
    const b = wires[i].shift();
    if (!b) throw Error('缺少传送帧');
    await sides[1 - i].handle(b);
  };
  async function begin() {
    const id = await sides[0].mark('keypoint');
    await pass(0);
    assert.equal(wires[1].length, 0);
    assert.equal(states[1].at(-1)?.state, 'waiting');
    await sides[1].accept(id);
    await pass(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    return id;
  }
  return { sides, wires, states, ordinary, pass, begin };
}
test('未接受不写入；标记入库才回执，只发页和秒', async () => {
  let called = 0;
  let resume!: (where: Receipt) => void;
  const c = channel(async (o, k) => {
    assert.equal(k, 'keypoint');
    assert.equal(o.kind, 'note');
    called++;
    return new Promise((resolve) => {
      resume = resolve;
    });
  });
  const id = await c.begin();
  assert.equal(called, 0);
  const finished = c.pass(0);
  assert.equal(called, 1);
  assert.equal(c.wires[1].length, 0);
  resume({ page: 5, time: 6, unrelated: '不应回传' } as Receipt);
  await finished;
  assert.deepEqual(JSON.parse(stringOf(c.wires[1][0].subarray(1))), {
    op: 'done',
    id,
    receipt: { page: 5, time: 6 },
  });
  await c.pass(1);
  assert.equal(c.ordinary.length, 0);
  assert.deepEqual(c.states[0].at(-1)?.receipt, { page: 5, time: 6 });
});
test('未启用此功能的接收端仍收到一份普通便笺，不会给出虚假入课确认', async () => {
  const c = channel();
  await c.begin();
  await c.pass(0);
  await c.pass(1);
  assert.equal(await c.ordinary[0].text(), '随堂标记：记重点');
  assert.equal(c.states[0].at(-1)?.state, 'delivered');
  assert.equal(c.states[0].at(-1)?.receipt, undefined);
});
test('拒绝、错误的标记内容和写入失败都不报告已保存', async () => {
  let saved = false;
  for (const how of ['decline', 'wrongBody', 'saveFail']) {
    const c = channel(async () => {
      if (how === 'saveFail') throw Error('未能写入');
      saved = true;
      return { page: 0, time: 0 };
    });
    if (how === 'decline') {
      await c.sides[0].mark('question');
      await c.pass(0);
      await c.sides[1].stop('from', 'declined');
    } else {
      await c.begin();
      if (how === 'wrongBody') c.wires[0][0][37] = 0;
      await c.pass(0);
    }
    await c.pass(1);
    assert.equal(saved, false);
    assert.equal(c.states[0].at(-1)?.state, how === 'decline' ? 'declined' : 'failed');
    assert.equal(c.states[0].at(-1)?.receipt, undefined);
    assert.equal(c.ordinary.length, 0);
  }
});
