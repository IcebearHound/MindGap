import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Cue, Slide } from '../studio/src/core/model.ts';
import { blankIn } from '../studio/src/core/voice.ts';
import { characters, point, range } from '../studio/src/voice/phrase.ts';
import { aroundCue, suggestions } from '../studio/src/voice/cue.ts';

test('点首尾可正选、倒选、选单字，共用现有挖空规则', () => {
  const chars = characters('晴天看山，雨天听雨。');
  assert.equal(range(chars), undefined);
  const a = point(undefined, 1);
  assert.deepEqual(range(chars, a)?.result, {
    answer: '天',
    count: 2,
    question: '补全原句 · 晴【　】看山，雨【　】听雨。',
  });
  const b = point(a, 3);
  assert.equal(range(chars, b)?.result?.answer, '天看山');
  assert.deepEqual(range(chars, b), range(chars, point(point(undefined, 3), 1)));
  assert.deepEqual(point(b, 2), { start: 2 });
  assert.deepEqual([...(range(chars, a)?.other ?? [])], [6]);
  assert.equal(range(chars, { start: 8, end: 8 })?.result?.count, 2);
  assert.equal(range(chars, { start: -1 }), undefined);
  assert.equal(range(chars, { start: chars.length }), undefined);
});

test('下划线和实际被遮住的字对应，重复片段重叠时不悄悄改选前一处', () => {
  const chars = characters('𝑥+𝑦 和 𝑥+𝑦 相同。');
  const repeated = range(chars, { start: 8, end: 6 })!;
  assert.equal(repeated.result?.count, 2);
  assert.deepEqual([...repeated.other], [0, 1, 2]);
  const overlap = range(characters('ababab 是交替形式'), { start: 2, end: 5 })!;
  assert.equal(overlap.result, undefined);
  assert.match(overlap.problem, /重叠/);
});

test('数字、空格和标点保持原样，只遮同一段文字', () => {
  const amount = '3.5 m/s';
  const text = '速率 3.5 m/s，方向相反时仍为 3.5 m/s。';
  const pair = range(characters(text), { start: 9, end: 2 });
  assert.equal(pair?.word, amount);
  assert.deepEqual(pair?.result, blankIn(text, amount));
  assert.equal(pair?.result?.count, 2);
  assert.equal(pair?.from, 3);
  assert.equal(pair?.to, 9);
  assert.equal(range(characters('X = e²'), { start: 2 })?.result, undefined);
  assert.match(range(characters(text), { start: 2 })!.problem, /文字或数字/);
  assert.match(range(characters('好。'), { start: 0 })!.problem, /保留/);
  assert.match(range(characters('好'.repeat(64) + '啊'), { start: 1, end: 63 })!.problem, /缩短/);
});

test('超长题目、复合字符和整句挖空提供不同的修正办法', () => {
  assert.match(range(characters('甲'.repeat(920) + '乙'), { start: 0 })!.problem, /题目过长/);
  assert.match(range(characters('e 和 e\u0301'), { start: 0 })!.problem, /复合字符/);
  assert.match(range(characters('公开发表'), { start: 0, end: 3 })!.problem, /保留/);
  assert.equal(range(characters('原文'), { start: 0 })?.result?.question, '填写空缺 · 【　】文');
});

test('已选范围来自可见字符，复合字符不能被逐次替换拆断', () => {
  const chars = ['分', '析', '🧑🏽‍🏫', '和', '𝑥', '，', 'e\u0301', '与', '🇨🇳', '。'];
  const sentence = chars.join('');
  const compare = () => {
    assert.deepEqual(characters(sentence), chars);
    assert.equal(range(characters(sentence), { start: 6 })?.result?.answer, 'e\u0301');
    assert.equal(range(characters(sentence), { start: 4 })?.result?.answer, '𝑥');
    assert.equal(range(characters(sentence), { start: 2, end: 3 })?.result?.answer, '🧑🏽‍🏫和');
    assert.equal(blankIn('e\u0301 和 e', 'e'), undefined);
    assert.equal(blankIn('式子为 𝑥 + 2', '𝑥'.slice(0, 1)), undefined);
  };
  compare();
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter')!;
  try {
    Object.defineProperty(Intl, 'Segmenter', { value: undefined, configurable: true });
    compare();
  } finally {
    Object.defineProperty(Intl, 'Segmenter', descriptor);
  }
});

test('提示语本身不包含待回忆的文字', () => {
  for (const word of ['原', '句', '补全', '补全原句', '填写']) {
    const value = blankIn('试着填写这道补全原句的练习。', word);
    assert.equal(value?.answer, word);
    assert.ok(!value?.question.includes(word));
  }
});

test('没有词库时也能用本页和邻句定位原词，不能凭空生成术语', () => {
  const cues: Cue[] = ['只核对第一次出现的发票号。', '先按发票号去重，再按月汇总。', '每组单独去重。'].map(
    (text, i) => ({ text, start: i * 4, end: (i + 1) * 4 }),
  );
  const slide: Slide = { title: '票据核对', text: '将发票号去重后汇总金额，再和流水比对。' };
  const nearby = aroundCue(cues, cues[1]);
  assert.equal(nearby, cues[0].text + '\n' + cues[2].text);
  assert.equal(aroundCue(cues, { ...cues[1] }), '');
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter')!;
  try {
    Object.defineProperty(Intl, 'Segmenter', { value: undefined, configurable: true });
    const words = suggestions(cues[1].text, [], slide, nearby);
    assert.ok(words.includes('发票号') && words.includes('去重'));
    const bothEnds = suggestions('讨论和平、存在与总和。', [], { title: '和平', text: '存在。总和。' });
    assert.ok(['和平', '存在', '总和'].every((w) => bothEnds.includes(w)));
    assert.ok(words.every((w) => !!blankIn(cues[1].text, w)));
    assert.ok(!words.includes('汇总金额'));
    assert.deepEqual(
      suggestions('这里没有专名。', [], { title: '小节', text: '这是一堂音乐课。' }, nearby),
      [],
    );
  } finally {
    Object.defineProperty(Intl, 'Segmenter', descriptor);
  }
});

test('候选保留术语、函数和单位，不截断大段原文，邻句只读附近', () => {
  const text = 'For each cell, COUNT(*) 算总数，NULL 表示空值。';
  const terms = [
    { term: '总数', definition: '' },
    { term: '不存在', definition: '' },
  ];
  const words = suggestions(text, terms, { title: '总表', text: '以 COUNT(*) 核对总数。' });
  assert.equal(words[0], '总数');
  assert.ok(words.includes('COUNT(*)'));
  assert.ok(words.includes('NULL'));
  assert.ok(!words.includes('For'));
  assert.ok(words.length <= 5 && words.every((w) => !!blankIn(text, w)));
  const cues = Array.from({ length: 31 }, (_, i) => ({
    text: '第' + i + '节' + '甲'.repeat(400),
    start: i * 2,
    end: (i + 1) * 2,
  }));
  const nearby = aroundCue(cues, cues[15]);
  assert.ok(nearby.includes('第9节') && !nearby.includes('第8节') && !nearby.includes('第22节'));
  assert.ok(nearby.length <= 12 * 241);
  assert.deepEqual(suggestions('字'.repeat(1801), terms), []);
});

test('混合文本的正选和倒选一致，预告遮住的每个位置都能由答案还原', () => {
  let seed = 20261229;
  function index(size: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % size;
  }
  const runs = [
    '课',
    '𝑥',
    ' ',
    'A',
    '。',
    '3',
    '课',
    '课',
    '号',
    '程',
    '3.5 m/s',
    '，',
    '👩🏽‍🏫',
    '。',
    'e\u0301',
    'é',
    '课',
    '。',
    '𝑥',
    '号',
    '（',
    '）',
    '👟',
    '\n',
    ' ',
    '₁',
    '🇨🇳',
    '卜',
    '学',
    'e',
    '写',
    '📖',
    '·',
    '✋🏽',
    '课程',
    '去重',
    '课',
    '第',
    '数',
    '\t',
    '!',
    '\u200b',
  ];
  let accepted = 0,
    repeated = 0,
    blocked = 0;
  for (let i = 0; i < 300; i++) {
    const text = Array.from({ length: 10 + index(47) }, () => runs[index(runs.length)]).join('');
    const chars = characters(text);
    assert.equal(chars.join(''), text);
    for (let j = 0; j < 40; j++) {
      const start = index(chars.length);
      const end = j < 10 ? start : j < 20 ? Math.min(chars.length - 1, start + 2) : index(chars.length);
      const picked = range(chars, { start, end })!;
      assert.deepEqual(picked, range(chars, { start: end, end: start }));
      if (!picked.result) {
        assert.ok(picked.problem);
        blocked++;
        continue;
      }
      accepted++;
      const { question, answer, count } = picked.result;
      if (count > 1) repeated++;
      assert.ok(!question.includes(answer));
      assert.equal(chars.slice(picked.from, picked.to + 1).join(''), answer);
      const parts = question.replace(/^(补全原句|填写空缺) · /, '').split('【　】');
      assert.equal(parts.length, count + 1);
      assert.equal(parts.join(answer), text.trim());
      const preview = chars
        .map((c, k) =>
          picked.other.has(k) || (k >= picked.from && k <= picked.to) ? '×'.repeat(c.length) : c,
        )
        .join('');
      assert.equal(preview, text.split(answer).join('×'.repeat(answer.length)));
    }
  }
  assert.ok(accepted > 0 && blocked > 0 && repeated > 0);
});
