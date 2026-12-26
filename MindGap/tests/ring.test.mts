import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import katex from 'katex';
import { defaults, newLesson, type Lesson, type Turn } from '../studio/src/core/model.ts';
import { ringReply } from '../studio/src/ring/reply.ts';
import { advance, occupied, status } from '../studio/src/ring/queue.ts';
import { challenge, restore } from '../studio/src/ring/practice.ts';
import { resolveCitation } from '../studio/src/ui/citation.ts';

const board = '板书一开始有多少个任务？按出队次序列出下标。';
const replay = '演示的三步做完，front 和 rear 各是多少？';
const judge = '看投影判断题，改过以后队空还是队满？';
const read = (ext: string) =>
  readFileSync(new URL('./ring/缓冲区.' + ext, import.meta.url), 'utf8')
    .replace(/\r/g, '')
    .trim();

function fixture() {
  const slides = read('md')
    .split('\n\n---\n\n')
    .map((text) => ({ title: text.split('\n')[0].slice(2), text }));
  const l = newLesson('合成例题', '打印机', slides, 'sky', '2026-12-27');
  l.duration = 30;
  l.anchors = { 0: 0, 1: 10, 2: 20 };
  l.cues = read('srt')
    .split('\n\n')
    .map((s) => {
      const [, range, text] = s.split('\n');
      const [start, end] = range.match(/\d+(?=,)/g)!.map(Number);
      return { start, end, text, origin: 'import' };
    });
  return l;
}

function ask(lesson: Lesson, question: string, profile = defaults) {
  return ringReply({ lesson, page: 0, question, profile, refs: [], hint: false });
}

test('板书按指针而非行文顺序排列；反向操作、越界回绕和只看队首', () => {
  const l = fixture();
  const initial = ask(l, board)!;
  assert.equal(initial.mode, '队列推演');
  assert.match(initial.answer, /2 个元素.*5 → 6/);
  assert.match(initial.answer, /R1 → R2/);
  assert.doesNotMatch(initial.answer, /R3|R4/);
  const first = ask(l, '第 1 步之后指针在哪？')!;
  assert.match(first.answer, /front = 5，rear = 0/);
  assert.match(first.answer, /R3 写入 7 号格/);
  assert.doesNotMatch(first.answer, /R4|第 2 步/);
  const second = ask(l, '做完两步后队头是谁？')!;
  assert.match(second.answer, /R2.*6 号格.*front = 6，rear = 0/);
  assert.doesNotMatch(second.answer, /R4/);
  const result = ask(l, replay)!;
  assert.match(result.answer, /R2.*6 号格.*front = 6，rear = 1/);
  assert.match(result.answer, /R3 写入 7 号格[\s\S]*R1 从 5 号格离开[\s\S]*R4 写入 0 号格/);
  assert.match(result.answer, /R2 → R3 → R4（6 → 7 → 0）/);
  assert.deepEqual(
    result.refs.map((r) => [r.kind, r.page, r.time]),
    [
      ['课件', 2, 20],
      ['转写', 2, 22],
      ['转写', 2, 25],
      ['转写', 2, 28],
      ['课件', 0, 0],
    ],
  );
  for (const r of [initial, first, second, result, ask(l, judge)!]) {
    for (const ref of r.refs) assert.equal(resolveCitation(l, ref).state, 'found');
  }
});

test('同页明确改口覆盖题面，改动对象与时间生效；三种结论独立复算', () => {
  const l = fixture();
  const r = ask(l, judge)!;
  assert.match(r.answer, /front = 1，rear = 0.*队满/);
  assert.match(r.answer, /原值是 front = 0，rear = 0/);
  assert.match(r.answer, /\(0\+1\) \\bmod 8=1/);
  assert.equal(r.refs[1].time, 13);
  assert.equal(r.refs[1].quote, l.cues[2].text);
  assert.doesNotMatch(r.answer, /R1|R2/);
  l.cues[3].text = '最后 front 改为三。';
  assert.match(ask(l, judge)!.answer, /front = 3，rear = 0.*非空且未满/);
  l.cues[3].text = '队尾指针 rear 改成一。';
  assert.match(ask(l, judge)!.answer, /front = 1，rear = 1.*队空/);
  l.cues = [];
  assert.equal(ask(l, judge), undefined);
  assert.match(ask(l, '判断题队空还是队满？')!.answer, /front = 0，rear = 0.*队空/);
});

test('中文数词和不同容量：先出再入；rear 更正到末格要对模数回绕', () => {
  const l = fixture();
  l.slides[0].text =
    '下标从零到四的五个格子。front 指向队头，rear 指向下一次写入的空格。两指针相等表示队空。始终留出一格不用。';
  l.slides[1].text = 'rear 向前走一格对五取余，碰到 front 就队满。判断题：front = 0，rear = 0。';
  l.slides[2].text =
    '初始 front = 4，rear = 1。雪梨在4号格，桃子在0号格。每次出队后 front 前进一格，入队后 rear 前进一格。从4走一步回到0。';
  l.cues[2].text = '队头还是零，队尾指针 rear 改成四。';
  l.cues[5].text = '演示第一步，移走队头的雪梨。';
  l.cues[6].text = '第二步，让刚到的柚子排到队尾。';
  l.cues[7].text = '停在这里。';
  const result = ask(l, '演示完两步，队头是谁？')!;
  assert.match(result.answer, /桃子.*front = 0，rear = 2/);
  assert.match(result.answer, /柚子写入 1 号格/);
  assert.match(ask(l, judge)!.answer, /front = 0，rear = 4.*队满[\s\S]*\(4\+1\) \\bmod 5=0/);
});

test('翻到同一页两次不自动拼接演示，指针改口被撤回不能继续当题设', () => {
  const l = fixture();
  l.cues[5].end = 24;
  l.projection = [
    { page: 0, start: 0 },
    { page: 1, start: 10 },
    { page: 2, start: 20 },
    { page: 0, start: 24 },
    { page: 2, start: 25 },
  ];
  assert.equal(ask(l, replay), undefined);
  assert.ok(ask(l, '第一步后指针是多少？'));
  l.cues[3].text = '刚才的修改撤回，以原题为准。';
  assert.equal(ask(l, judge), undefined);
  l.cues[3].text = '写出算式。';
  l.cues[2].origin = 'asr';
  assert.equal(ask(l, judge), undefined);
});

test('未核定的口述、指针矛盾、不同题混合和证据缺失不能启用推演', () => {
  for (const text of [
    '可能改成一',
    'rear 改成 8。',
    'front 改为一或二。',
    'front 改成一，rear 还是二。',
    'front 改成一？',
    'rear 不要改成三。',
  ]) {
    const l = fixture();
    l.cues[2].text = text;
    assert.equal(ask(l, judge), undefined, text);
  }
  const changes: ((l: Lesson) => void)[] = [
    (l) => {
      l.cues[5].origin = 'asr';
    },
    (l) => {
      l.cues[5].start = 19;
    },
    (l) => {
      l.cues[6].text = '第二步：R2 出队。';
    },
    (l) => {
      l.cues[6].text = '第二步：R1 不出队。';
    },
    (l) => {
      l.cues[6].text = '第二步：R1 出队再入队。';
    },
    (l) => {
      l.cues[6].text = '第三步：R1 出队。';
    },
    (l) => {
      l.cues[6].text = '第二步：R4 入队，R5 入队。';
    },
    (l) => {
      l.cues[6].start = 23;
    },
    (l) => {
      l.slides.push({ ...l.slides[2] });
    },
    (l) => {
      l.slides[0].text = l.slides[0].text.replace('七项', '八项');
    },
    (l) => {
      l.slides[0].text = l.slides[0].text.replace('下一个空位', '队尾元素');
    },
    (l) => {
      l.slides[0].text = l.slides[0].text.replace('预留', '不预留');
    },
    (l) => {
      l.slides[2].text = l.slides[2].text.replace('5 号格', '6 号格');
    },
    (l) => {
      l.slides[2].text = l.slides[2].text.replace('加一', '加二');
    },
    (l) => {
      l.slides[2].text = l.slides[2].text.replace('回到 0', '回到 1');
    },
  ];
  for (const change of changes) {
    const l = fixture();
    change(l);
    assert.equal(ask(l, replay), undefined, change.toString());
  }
  for (const question of [
    '第四步以后队头是谁？',
    '一开始和演示完的队列状态分别是什么？',
    '黑板判断题队满吗？',
    '为什么要预留一个空格？',
    '改完后的笔记哪句记错了？',
    '如果再出队一步，队头是谁？',
    '演示结束时 front 改成 3，rear 是多少？',
    '演示的步骤和上机作业要求是什么？',
  ])
    assert.equal(ask(fixture(), question), undefined, question);
});

test('讲法与详略生效；只给提示不暴露答案、引文或带答案的标签', () => {
  const l = fixture();
  for (const question of [board, judge, replay]) {
    for (const style of ['类比', '推导', '案例', '启发'] as const) {
      let length = 0;
      for (const depth of ['简短', '标准', '详细'] as const) {
        const r = ask(l, question, { ...defaults, depth, style })!;
        assert.ok(r.answer.length > length, style + depth);
        length = r.answer.length;
        if (style === '启发') {
          assert.doesNotMatch(r.answer, /[0-9]|队空|队满|非空且未满/);
          assert.ok(r.refs.every((ref) => ref.quote === '' && /^(?:转写|课件) · P\d+$/.test(ref.label)));
        }
        for (const [, formula] of r.answer.matchAll(/\$([^$]+)\$/g))
          katex.renderToString(formula, { throwOnError: true });
      }
    }
    assert.doesNotMatch(ask(l, '只给提示，' + question)!.answer, /[0-9]|队空|队满/);
  }
});

test('重开讲解必须还能回到原证据，字幕已更正、引用缺失或纯提示时隐藏入口', () => {
  const l = fixture();
  const t = { ...ask(l, replay)!, mode: '队列推演 · 类比 · 标准', question: replay, parentId: null } as Turn;
  assert.equal(restore(l, t)?.rear, 1);
  assert.equal(restore(l, { ...t, mode: '队列推演 · 启发 · 标准' }), undefined);
  assert.equal(restore(l, { ...t, refs: t.refs.slice(1) }), undefined);
  l.cues[7].text = '第三步：入队 R8。';
  assert.equal(restore(l, t), undefined);
});

test('指「这题」就核本页，不偷换成上文或另一页题面；练习也按原提问页重新核对', () => {
  const lesson = fixture();
  const base = {
    lesson,
    profile: defaults,
    refs: [],
    hint: false,
    context: '演示的三步做完，front 和 rear 各是多少？',
  };
  const question = '按老师更正后的数据，这道题是队空还是队满？';
  for (const wording of [
    question,
    '本页改完，指针现在是队满吗？',
    '这题是空还是满？',
    '老师订正后，这一页是队空还是队满？',
  ]) {
    const result = ringReply({ ...base, question: wording, page: 1 })!;
    assert.ok(result, wording);
    assert.match(result.answer, /front = 1，rear = 0.*队满/);
    assert.equal(result.refs[0].page, 1);
    const turn = {
      ...result,
      page: 1,
      question: wording,
      mode: '队列推演 · 类比 · 标准',
      parentId: null,
    } as Turn;
    assert.equal(restore(lesson, turn)?.front, 1);
    assert.equal(restore(lesson, { ...turn, page: 2 }), undefined);
    assert.equal(ringReply({ ...base, question: wording, page: 2, context: judge }), undefined);
  }
  for (const q of ['如果这道题的 front 为 4，队满吗？', '本页演示后是队空吗？', '这道题的标准答案是？'])
    assert.equal(ringReply({ ...base, question: q, page: 1 }), undefined);
  lesson.cues = [];
  assert.equal(ringReply({ ...base, question, page: 1 }), undefined);
  assert.equal(ringReply({ ...base, question: '本页改完，队空还是队满？', page: 1 }), undefined);
});

test('小容量穷举：空不能出、满不能入；换条件每个目标只有一解', () => {
  for (let size = 2; size <= 16; size++)
    for (let front = 0; front < size; front++)
      for (let n = 0; n < size; n++) {
        const slots = Array.from({ length: n }, (_, i) => (front + i) % size);
        const items = slots.map((slot) => ({ name: String(slot), slot }));
        const r = { size, front, rear: (front + n) % size, items };
        assert.deepEqual(occupied(r), slots);
        assert.equal(status(r), n === 0 ? '队空' : n === size - 1 ? '队满' : '非空且未满');
        const out = advance(r, { op: '出队', name: '' });
        const add = advance(r, { op: '入队', name: 'X' });
        assert.equal(!!out, n > 0);
        assert.equal(!!add, n < size - 1);
        if (out) assert.deepEqual(occupied(out.after), slots.slice(1));
        if (add) assert.deepEqual(occupied(add.after), [...slots, r.rear]);
        const goals = new Set<number>();
        for (let round = 0; round < size; round++) {
          const goal = challenge(r, round);
          if (!round) assert.notEqual(goal.count, n);
          goals.add(goal.count);
          const answers = Array.from({ length: size }, (_, rear) => rear).filter(
            (rear) => occupied({ ...goal, rear }).length === goal.count,
          );
          assert.deepEqual(answers, [(goal.front + goal.count) % size]);
        }
        assert.equal(goals.size, size);
      }
});
