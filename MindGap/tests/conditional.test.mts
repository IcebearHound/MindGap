import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import katex from 'katex';
import { defaults, newLesson, type Card, type Prefs, type Attempt } from '../studio/src/core/model.ts';
import { assess, challenge } from '../studio/src/core/practice.ts';
import { timeline } from '../studio/src/core/timeline.ts';
import { examplePrompt } from '../studio/src/intelligence/checked.ts';
import { guide } from '../studio/src/grounding/index.ts';
import { reply } from '../studio/src/grounding/reply.ts';
import { freshVariant, suggestQuestions } from '../studio/src/questions/index.ts';
import { resolveCitation } from '../studio/src/ui/citation.ts';

const source = readFileSync(new URL('./conditional/概率论课堂.md', import.meta.url), 'utf8')
  .replace(/\r/g, '')
  .trim();
const original = '看到小林带伞，推断下雨的概率为什么是 18/(18+12) 而不是 18/20？';
const fixture = (text = source) => {
  const slides = text.split(/\n\n/).map((s) => ({ title: s.split('\n')[0].replace(/^# /, ''), text: s }));
  return newLesson('自写例题', '小课', slides, 'iris', '2026-12-27');
};
function request(lesson = fixture(), question = original, profile: Partial<Prefs> = {}) {
  return { lesson, question, page: 1, hint: false, refs: [], profile: { ...defaults, ...profile } };
}

test('已知和目标互换：两组计数、方法、样本总量、算式都是能定位的原句', async () => {
  const args = request();
  const { lesson } = args;
  lesson.anchors = { '0': 0, '1': 22, '2': 63 };
  const preset = examplePrompt(undefined, lesson.slides[1].title, lesson.slides[1].text)!;
  assert.equal(preset.label, '分母为什么变');
  for (const question of [
    original,
    preset.question,
    '没跟上：' + lesson.slides[1].title,
    'P(A|B)的分母为什么是30而不是20？',
    '为什么是18/(18+12)而不是18/20？',
  ]) {
    const r = await reply({ ...args, question });
    assert.equal(r?.mode, '条件推演', question);
    assert.match(r.answer, /小林带伞.*分母/);
    assert.match(r.answer, /雨天.+18.+晴天.+12.+30/);
    assert.match(r.answer, /18\/\(18\+12\).+60%/);
    assert.match(r.answer, /下雨.+20.+18\/20.+90%/);
    assert.deepEqual(
      r.refs.map((s) => s.page),
      [1, 2, 0, 1],
    );
    assert.match(r.refs[0].quote, /小林有 18 天带伞/);
    assert.match(r.refs[1].quote, /先确认已知条件/);
    for (const s of r.refs) {
      assert.equal(s.time, timeline(lesson)[s.page].start);
      assert.equal(resolveCitation(lesson, s).state, 'found');
      assert.ok(lesson.slides[s.page].text.includes(s.quote));
    }
  }
  for (const question of ['P(B|A)怎么算？', '下雨时小林带伞的概率是多少？', '反过来呢？']) {
    const r = await reply({ ...args, question, context: original });
    assert.equal(r?.mode, '条件推演');
    assert.match(r.answer, /下雨.*分母/);
    assert.ok(r.answer.indexOf('90%') < r.answer.indexOf('60%'));
  }
  for (const question of ['小林没带伞时，下雨的概率是多少？', '如果小林没带伞呢？']) {
    const r = await reply({ ...args, question, context: original });
    assert.equal(r?.mode, '条件推演');
    assert.match(r.answer, /20 − 18 = 2.+80 − 12 = 68/);
    assert.match(r.answer, /70 天.+2\.86%/);
  }
  const follow = await reply({
    ...args,
    page: 2,
    question: '小林没带伞时，下雨的概率是多少？',
    refs: guide(args)!.refs,
  });
  assert.equal(follow?.mode, '条件推演');
  assert.match(follow.answer, /2\.86%/);
});

test('同题按类比、推导、案例讲，简短到详细逐步加深；启发和显式提示不含答案', async () => {
  const args = request();
  const voices = new Set<string>();
  for (const style of ['类比', '推导', '案例', '启发'] as const) {
    let length = 0;
    for (const depth of ['简短', '标准', '详细'] as const) {
      const r = await reply({ ...args, profile: { ...defaults, style, depth } });
      assert.equal(r?.mode, '条件推演');
      assert.ok(r.answer.length > length, style + depth);
      length = r.answer.length;
      voices.add(r.answer);
      if (style === '启发') {
        assert.doesNotMatch(r.answer, /\d|%|P\(/);
        assert.ok(r.refs.every((s) => !s.quote && /^课件 · P\d+$/.test(s.label)));
      } else {
        assert.match(r.answer, /60(?:\\)?%/);
        assert.match(r.answer, /90%/);
        if (style === '类比') assert.match(r.answer, /卡/);
        if (style === '推导') {
          assert.match(r.answer, /P\(A\\mid B\)/);
          for (const m of r.answer.matchAll(/\$+([^$]+)\$+/g))
            katex.renderToString(m[1], { throwOnError: true });
        }
        if (style === '案例') assert.match(r.answer, /晴天、带伞/);
      }
    }
  }
  assert.equal(voices.size, 12);
  assert.match(guide({ ...args, question: '请按步骤推导这页，说明每一步的条件。' })!.answer, /P\(A\\mid B\)/);
  const hint = guide({ ...args, question: '只给提示，' + original })!;
  assert.doesNotMatch(hint.answer, /\d|%/);
  assert.ok(hint.refs.every((s) => !s.quote));
});

test('不绑定人名、事件、字母和数值，用新的两行统计独立复算', async () => {
  const snow = fixture(
    [
      '# 雪地记录\n用 90 天的记录学习概率，其中 30 天下雪，60 天晴。设 X 表示下雪，Y 表示小顾穿靴。',
      '# 条件方向\n30 个雪天，小顾有 12 天穿靴。60 个晴天，她也有 3 天穿靴。\n已知小顾穿靴，推断下雪的概率 P(X|Y) = 12/(3+12) = 80%。\n下雪时穿靴的概率 P(Y|X) = 12/30 = 40%。',
    ].join('\n\n'),
  );
  const alt = await reply(request(snow, '看到小顾穿靴，推断下雪的概率是多少？'));
  assert.equal(alt?.mode, '条件推演');
  assert.match(alt.answer, /12\/\(12\+3\).+80%/);
  assert.match(alt.answer, /12\/30.+40%/);
  assert.doesNotMatch(alt.answer, /带伞|下雨|小林/);
  assert.equal(suggestQuestions(snow, 1)[0].kind, '迁移练习');
  const people = fixture(
    '# 名册\n\n# 样本\n３０名男生，其中有１２人戴眼镜；４０名女生，其中有３人戴眼镜。\n男生中，戴眼镜的概率 Ｐ（Ｘ｜Ｙ）＝１２／３０。\n已知戴眼镜，推断男生的概率 Ｐ（Ｙ｜Ｘ）＝１２／（１２＋３）。',
  );
  const other = await reply(request(people, 'P(Y|X) 与 P(X|Y) 有什么区别？'));
  assert.equal(other?.mode, '条件推演');
  assert.match(other.answer, /男生有 12 人戴眼镜，女生也有 3 人戴眼镜，共 15 人/);
  assert.equal(suggestQuestions(people, 1)[0].kind, '迁移练习');
  const equal = fixture(
    '# 名册\n\n# 样本\n30 名男生，其中有 12 人戴眼镜；40 名女生，其中有 18 人戴眼镜。\n男生中，戴眼镜的概率 P(X|Y)=12/30。\n已知戴眼镜，推断男生的概率 P(Y|X)=12/(12+18)。',
  );
  assert.match(guide(request(equal, 'P(Y|X) 的分母为什么变？'))!.answer, /两组大小恰好相等/);
  const split = fixture(source.replace('下雨时带伞的概率', '\n# 公式\n下雨时带伞的概率'));
  const cross = await reply({ ...request(split), page: 2 });
  assert.equal(cross?.mode, '条件推演');
  assert.ok(cross.refs.some((s) => s.page === 1) && cross.refs.some((s) => s.page === 2));
  assert.equal(suggestQuestions(split).filter((p) => p.kind === '迁移练习').length, 0);
});

test('人数、百分数、条件、语句、角色冲突或缺失时，拒绝演算和出题', async () => {
  for (const text of [
    source.replace('20 个雨天', '16 个雨天'),
    source.replace('80 个晴天', '81 个晴天'),
    source.replace('也有 12', '也有 13'),
    source.replace('他也有', '小周也有'),
    source.replace('B 表示小林带伞', 'B 表示小周带伞'),
    source.replace('P(B|A) =', 'P(A|B) ='),
    source.replace('= 60%', '= 70%'),
    source.replace('18/(18+12)', '18/(17+13)'),
    source.replace('推断下雨', '推断晴天'),
    source.replace('80 个晴天', '80 个雨天'),
    source.replace('条件换方向', '错误示例'),
    source.replace(/20 个雨天.+\n/, ''),
    source.replace('= 60%。', '= 60%。\nP(A|B) = 18/20。'),
  ]) {
    const lesson = fixture(text);
    assert.equal((await reply(request(lesson)))?.mode, '资料不足', text);
    assert.ok(!suggestQuestions(lesson).some((p) => p.kind === '迁移练习'), text);
    assert.ok(!suggestQuestions(lesson, 1).some((p) => p.kind === '迁移练习'), text);
  }
  for (const question of [
    '看到小周带伞，推断下雨的概率是多少？',
    '看到小林带伞，推断不下雨的概率是多少？',
    '看到小林带伞，推断下雨的概率为什么是 13/20？',
    'P(B|C)是多少？',
    '小林带伞的概率是多少？',
    '已知小林带伞，下雨的概率 P(B|A) 应该怎么算？',
    '如果明天小林带伞，推断下雨的概率是多少？',
    '假如晴天他有 14 天带伞，P(A|B)怎么算？',
  ]) {
    assert.equal((await reply(request(fixture(), question)))?.mode, '资料不足', question);
  }
});

test('迁移题只依赖本页连续原文：从印出的新情境独立解首题及 96 轮变式，提示不算独立答对', () => {
  const lesson = fixture();
  const [p] = suggestQuestions(lesson, 1);
  assert.deepEqual(suggestQuestions(lesson), [p]);
  assert.equal(p.page, 1);
  assert.ok(lesson.slides[p.page].text.includes(p.quote));
  assert.match(p.quote, /20 个雨天[\s\S]*P\(A\|B\)/);
  assert.doesNotMatch(p.question, /小林|带伞|下雨/);
  const { question, answer, page, time, ...derived } = p;
  const card: Card = {
    id: 'conditional',
    question,
    answer,
    page,
    time,
    derived,
    created: lesson.date,
    due: lesson.date,
    archived: false,
    step: 0,
  };
  lesson.cards.push(card);
  assert.deepEqual(suggestQuestions(lesson), []);
  const attempts: Attempt[] = lesson.attempts;
  const seen = new Set<string>();
  for (let round = 0; round <= 96; round++) {
    const task = challenge(lesson, card);
    assert.ok(task.options && task.key !== undefined);
    assert.equal(task.label, '迁移练习');
    const [a, left, b, right] = task.question.match(/\d+/g)!.map(Number);
    assert.ok(!seen.has([a, left, b, right].join('/')));
    seen.add([a, left, b, right].join('/'));
    assert.ok(left < a && right < b);
    const byGroup = /已知此人在(?:绘画组|上午场|合唱队)/.test(task.question);
    const sourceNumbers = new Set(p.quote.match(/\d+/g)!.map(Number));
    assert.ok([a, left, b, right, left + right, a + b].every((n) => !sourceNumbers.has(n)));
    assert.equal(byGroup, round % 2 === 1);
    const correct = (byGroup ? a : left + right) + ' 人';
    assert.equal(task.options[task.key], correct);
    assert.equal(new Set(task.options).size, 3);
    assert.deepEqual(new Set(task.options), new Set([a, left + right, a + b].map((x) => x + ' 人')));
    assert.ok(task.explanation.startsWith(correct + '。'));
    assert.doesNotMatch(task.hint, /\d/);
    const result = assess(card, task, correct, true, round === 0);
    assert.equal(result.passed, round > 0);
    assert.equal(result.attempt.self, false);
    attempts.push(result.attempt);
  }
  assert.equal(freshVariant({ ...card, answer: '换过答案' }, attempts), null);
  assert.equal(
    freshVariant({ ...card, derived: { ...derived, quote: derived.quote.replace('60%', '99%') } }, attempts),
    null,
  );
});
