import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newLesson, type Cue, type Lesson } from '../studio/src/core/model.ts';
import { timeline } from '../studio/src/core/timeline.ts';
import { prepare, recommend } from '../studio/src/proofing/matcher.ts';
import { keyOf, mergeProofs, overlaps, search } from '../studio/src/proofing/patches.ts';
import { sql } from '../tools/perception/course.ts';

const readings = JSON.parse(
  readFileSync(new URL('../studio/public/models/perception/readings.json', import.meta.url), 'utf8'),
);
// Local ASR output of assets/lecture.wav, captured with course hints. See
// docs/ALIGNMENT.md. Not manually corrected subtitles from sample.js.
const heard: Cue[] = [
  { start: 0, end: 1.48, text: '先看选课表' },
  { start: 2.12, end: 6.44, text: '设学校允许重修一行记录代表一次选课' },
  { start: 7.32, end: 12.0881875, text: '请想一想记录条数就等于学生选过的课程数吗' },
  { start: 12.9681875, end: 18.0081875, text: '聚合函数里的抗统计的是行数还是非空值' },
  { start: 18.8663125, end: 20.9063125, text: '星号统计所有行' },
  { start: 21.3063125, end: 25.4263125, text: '指定一列时这一列为空的行不计入结果' },
  { start: 26.2263125, end: 28.386312500000003, text: '小林重修了数据库' },
  { start: 28.674125, end: 31.954125, text: '两条记录算几门不同的课程' },
  { start: 32.83412500000001, end: 34.754125, text: '按行技术是两次' },
  { start: 35.034125, end: 38.994125, text: '先对课程号去重才知道是同一门课' },
  { start: 39.87412500000001, end: 44.598125, text: '试着把第二条改成另一门课两个数字会怎么变' },
  { start: 45.358125, end: 50.958125, text: '如果某位学生一门课也没有选左连接仍会保留这个学生' },
  { start: 51.713375000000006, end: 54.953375, text: '这时选课表一侧的课程号为空' },
  { start: 55.31337500000001, end: 59.833375000000004, text: '用星号计数会得到一用课程号计数得到零' },
  { start: 60.66375000000001, end: 63.143750000000004, text: '现在来做一个迁移练习' },
  { start: 63.58375000000001, end: 66.66375000000001, text: '图书馆允许同一本书续借多次' },
  { start: 67.50375, end: 72.38375, text: '查询每位读者借过多少种书时应该按捺一列去重' },
  { start: 72.66375, end: 74.34375, text: '先不要看提示' },
].map((c) => ({ ...c, origin: 'asr' as const }));
const demo = () => ({
  ...newLesson('', '', sql, 'iris', '2026-12-01'),
  duration: 75.3766893424,
  cues: structuredClone(heard),
});
function lesson(text: string, lines: string[], words: [string, string][] = []): Lesson {
  const l = newLesson('', '', [{ title: '', text }], 'iris', '2026-12-01');
  l.cues = lines.map((text, i) => ({ start: 3 * i, end: 3 * i + 2, text, origin: 'asr' }));
  l.terms = words.map(([term, definition]) => ({ term, definition }));
  return l;
}
function run(l: Lesson) {
  const result = recommend(prepare(l, timeline(l)), readings);
  for (const r of result.rows) {
    const c = l.cues[r.cue];
    assert.equal(c.origin, 'asr');
    assert.equal(r.from, c.text.slice(r.offset, r.offset + r.from.length));
    assert.equal(c.start, r.stamp);
    assert.ok(r.evidence?.quote && r.evidence?.reason);
    assert.ok(
      [
        ...l.slides.map((s) => s.text),
        ...l.terms.map((t) => t.definition),
        ...l.cues.filter((c) => c.origin === 'manual').map((c) => c.text),
      ].some((x) => x.includes(r.evidence!.quote)),
    );
  }
  return result.rows;
}
test('合成录音真实 ASR：自动对齐和固定页首均只建议一处带调同音，原句和时间可回查', () => {
  for (const anchors of [
    {},
    Object.assign({}, [0, 13.067709750566893, 26.345532879818595, 45.54643990929705, 60.840045351473925]),
  ]) {
    const l: Lesson = { ...demo(), anchors };
    const before = structuredClone(l);
    const hits = run(l);
    assert.deepEqual(
      hits.map((h) => [h.cue, h.offset, h.from, h.to]),
      [[8, 2, '技术', '计数']],
    );
    const edit = hits[0];
    assert.match(edit.evidence!.label, /P3/);
    assert.match(edit.evidence!.reason, /记录.*课程号去重/);
    const saved = mergeProofs(l.cues, hits);
    assert.deepEqual(saved[8], { ...heard[8], text: '按行计数是两次', original: '按行技术是两次' });
    assert.deepEqual(run({ ...l, cues: saved }), []);
    assert.deepEqual(l, before);
  }
});
test('词条定义和课件短语必须支持候选，不只凭同音', () => {
  for (const [phrase, heard, from, to] of [
    ['光纤通信依靠全反射', '光先通信依靠全反射', '光先', '光纤'],
    ['测量焦距大小', '请测量焦具大小', '焦具', '焦距'],
    ['比较矩阵的特征值', '比较矩阵的特征直', '特征直', '特征值'],
    ['音频的频率', '音频的频绿', '频绿', '频率'],
    ['向量内积运算过程', '记录向量内机运算过程', '内机', '内积'],
  ]) {
    const l = lesson(phrase, [heard], [[to, phrase]]);
    assert.deepEqual(
      run(l).map((r) => [r.from, r.to]),
      [[from, to]],
    );
  }
  const gloss = lesson('', ['光先可利用全反射原理传送信号'], [['光纤', '利用全反射原理传送信号。']]);
  assert.match(run(gloss)[0].evidence!.label, /词条/);
});
test('反例：材料也教原词、语境无关、相邻术语碰巧出现、同音多解、没有其他佐证时不猜', () => {
  for (const [text, transcript, words] of [
    ['计算机技术与计数方法。', '计数和技术是两回事', []],
    ['按行计数。', '讨论技术创新', []],
    ['按行计数。', '按行技术。', [['记述', '详细记录。']]],
    ['核对焦距大小。', '请听焦具是什么。', []],
    ['按字节计数。', '这里是计数。', []],
    ['核对空值计数。', '核对空值计术。', [['技术', '方法。']]],
    ['信号估计为 32 Hz。', '信号估计为 23 Hz。', []],
    ['并非所有行都有值。', '所有行都有值。', []],
    ['音频的频率', '音频的频吕', []],
  ] as [string, string, [string, string][]][])
    assert.deepEqual(run(lesson(text, [transcript], words)), [], transcript);
  const l = demo();
  l.cues[8].text = '网络技术很重要';
  assert.deepEqual(run(l), []);
  l.cues[8] = heard[8];
  l.cues[13].text = '其他的对象另算';
  assert.deepEqual(run(l), []);
  const edited = lesson('光纤通信依靠全反射', ['光先通信依靠全反射']);
  edited.cues[0].original = '光纤通信依靠全反射';
  assert.deepEqual(run(edited), []);
});
test('人工历史对需原词、替换词、相邻原话均匹配；未核定改词不作为可靠配对', () => {
  const l = lesson('聚合函数 COUNT 可用于计数。', [
    '调用COUNT统计结果',
    '本次用抗统计结果',
    '电路的阻抗发生变化',
  ]);
  l.cues[0].origin = 'manual';
  l.cues[0].original = '调用抗统计结果';
  const hits = run(l);
  assert.deepEqual(
    hits.map((h) => [h.cue, h.from, h.to]),
    [[1, '抗', 'COUNT']],
  );
  assert.match(hits[0].evidence!.label, /已校订/);
  l.cues[0].origin = 'asr';
  assert.deepEqual(run(l), []);
  l.cues[0].origin = 'manual';
  l.cues.push({ start: 12, end: 14, origin: 'manual', text: '这里用SUM统计', original: '这里用抗统计' });
  assert.deepEqual(run(l), []);
  l.cues[2] = { ...l.cues[0], start: 6, end: 8 };
  l.cues[0] = { ...l.cues.pop()!, start: 0, end: 2 };
  assert.deepEqual(run(l), []);
});
test('字面查词：逐处取舍，重复词不合并；少量改字保留来源和最早转写', () => {
  const cues: Cue[] = [
    { start: 0, end: 3, text: '抗统计抗', origin: 'asr', original: '抗统一抗' },
    { start: 3, end: 6, text: '抗', origin: 'import' },
    { start: 6, end: 7, text: '抗', origin: 'manual' },
    { start: 8, end: 9, text: '含有 [abc]* 的句子。' },
  ];
  const { rows } = search(cues, '抗', 'COUNT');
  assert.equal(rows.length, 3);
  assert.equal(new Set(rows.map(keyOf)).size, 3);
  const only = mergeProofs(cues, [rows[1]]);
  assert.equal(only[0].text, '抗统计COUNT');
  assert.equal(only[0].origin, 'asr');
  assert.equal(only[0].original, '抗统一抗');
  assert.equal(only[1], cues[1]);
  assert.equal(only[2], cues[2]);
  const both = mergeProofs(cues, [rows[0], { ...rows[1], to: 'A' }, rows[2]]);
  assert.equal(both[0].text, 'COUNT统计A');
  assert.deepEqual(both[1], { ...cues[1], text: 'COUNT', original: '抗' });
  assert.equal(mergeProofs(cues, search(cues, '[abc]*', '集合').rows)[3].text, '含有 集合 的句子。');
  assert.equal(search(cues, '抗', 'a', 1).more, true);
  assert.deepEqual(search(cues, ' ', 'b').rows, []);
});
test('时间或文本已变、空词、已人工校订或同一句有重叠修改时拒绝写入', () => {
  const l = lesson('', ['原句原句']);
  const a = search(l.cues, '原句', '听校').rows[0],
    b = search(l.cues, '句原', '另词').rows[0];
  assert.ok(overlaps(a, b));
  assert.throws(() => mergeProofs(l.cues, [a, b]), /重叠/);
  assert.throws(() => mergeProofs(l.cues, [{ ...a, to: ' ' }]), /不同/);
  assert.throws(() => mergeProofs(l.cues, [{ ...a, from: '别词' }]), /变化/);
  assert.throws(() => mergeProofs(l.cues, [{ ...a, stamp: 0.25 }]), /变化/);
  assert.throws(() => mergeProofs([{ ...l.cues[0], origin: 'manual' }], [a]), /变化/);
  assert.equal(l.cues[0].text, '原句原句');
});
