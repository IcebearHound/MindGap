import assert from 'node:assert/strict';
import test from 'node:test';
import { newLesson } from '../studio/src/core/model.ts';
import { definitionFor, termAt, termsIn } from '../studio/src/grounding/definitions.ts';

function lesson(...texts: string[]) {
  return newLesson(
    '同步课堂',
    '自带资料',
    texts.map((text, page) => ({ text, title: '资料 ' + (page + 1) })),
    'iris',
    '2026-12-26',
  );
}

const speed = '平均速率是路程与时间的比值。';
const velocity = '平均速度是位移与时间的比值。';

test('跨页整词、最长匹配、点击偏移，提取不修改词库或输入', () => {
  const text = '比较平均速率和平均速度。';
  const l = lesson(text, velocity + speed);
  l.terms = [{ term: '速率', definition: '已保存短词' }];
  const before = structuredClone(l);
  assert.deepEqual(Array.from(termsIn(l, text, true)), [
    { at: 2, term: '平均速率' },
    { at: 7, term: '平均速度' },
  ]);
  assert.deepEqual(Array.from(termsIn(l, text, false)), [{ at: 4, term: '速率' }]);
  for (const offset of [2, 3, 4, 5, 6]) assert.equal(termAt(l, text, offset), '平均速率');
  assert.equal(termAt(l, text, 9), '平均速度');
  assert.deepEqual(definitionFor(l, '平均速率'), [{ page: 1, quote: speed }]);
  assert.deepEqual(definitionFor(l, '平均速度'), [{ page: 1, quote: velocity }]);
  assert.deepEqual(l, before);
});

test('多学科、反向命名及英文短语保留原句，英文不从长标识符中截词', () => {
  for (const [term, quote] of [
    ['蒸腾作用', '蒸腾作用是水分以气态从植物体内散失到体外的过程。'],
    ['二叉树', '二叉树是每个节点至多有两棵子树的树结构。'],
    ['众数', '把样本中出现次数最多的数叫做众数。'],
    ['中位数', '中位数指的是一组数据从小到大排列后位于中间位置的数。'],
    ['折射率', '**折射率**定义为真空中光速与介质中光速的比值。'],
    ['数据结构', '数据结构是指数据元素之间的组织形式。'],
    ['mean speed', 'Mean speed is defined as total distance divided by elapsed time.'],
  ]) {
    const l = lesson('# 导读\n' + quote + '\n补充材料。');
    assert.deepEqual(definitionFor(l, term), [{ page: 0, quote }], term);
  }
  const l = lesson('HTTP refers to the Hypertext Transfer Protocol.');
  assert.deepEqual(Array.from(termsIn(l, 'ahttp https http_2 HTTP', true)), [{ at: 19, term: 'HTTP' }]);
});

test('不同说法和否定并列核对，重复原句只用一处，不跨课补写', () => {
  const contrary = '平均速率是位移与时间的比值。';
  for (const other of [contrary, '平均速率不是路程与时间的比值。', '平均速率并非路程与时间的比值。']) {
    const l = lesson(speed, speed, other);
    assert.deepEqual(definitionFor(l, '平均速率'), [
      { page: 0, quote: speed },
      { page: 2, quote: other },
    ]);
  }
  const l = lesson(speed + speed, speed);
  assert.deepEqual(definitionFor(l, '平均速率'), [{ page: 0, quote: speed }]);
  assert.equal(definitionFor(lesson('只讨论平均速率。'), '平均速率'), undefined);
});

test('题干、误区、否定、缺损、未确认言论、笔记和标题不是定义', () => {
  for (const text of [
    '误区：' + speed,
    speed + '以上说法错误。',
    speed + '但是这个说法不对。',
    speed + '可是这句话是错的。',
    '平均速率是不是路程与时间的比值？',
    '平均速率不一定是路程与时间的比值。',
    '平均速率并不是路程与时间的比值。',
    '假设平均速率是路程与时间的比值。',
    '平均速率是\n路程与时间的比值。',
    '平均速率是路□与时间的比值。',
    '平均速率可能是路程与时间的比值。',
    '可能平均速率是路程与时间的比值。',
    '平均速率是 3 米每秒。',
    '平均速率是什么。',
    'A. 平均速率是路程与时间的比值。',
    '同学们说平均速率是路程与时间的比值。',
    '这页提到了平均速率。',
    '',
  ]) {
    const l = lesson(text);
    l.slides[0].title = speed;
    l.cues = [{ start: 0, end: 5, text: speed }];
    assert.deepEqual(Array.from(termsIn(l, text, true)), [], text);
    assert.equal(definitionFor(l, '平均速率'), undefined, text);
  }
});

test('长课件重用索引，校订或移除后不能复用失效的来源', () => {
  const l = lesson('其他背景。'.repeat(80000) + speed, velocity);
  const picked = definitionFor(l, '平均速率');
  assert.deepEqual(picked, [{ page: 0, quote: speed }]);
  assert.equal(definitionFor({ ...l, pos: 5 }, '平均速率'), picked);
  assert.equal(termAt(l, l.slides[0].text, 400003), '平均速率');
  l.slides = [{ ...l.slides[0], text: '删去了原句。' }, l.slides[1]];
  assert.equal(definitionFor(l, '平均速率'), undefined);
  assert.deepEqual(definitionFor(l, '平均速度'), [{ page: 1, quote: velocity }]);
  l.slides = l.slides.slice(1);
  assert.deepEqual(definitionFor(l, '平均速度'), [{ page: 0, quote: velocity }]);
  l.slides[0].text = '';
  assert.equal(definitionFor(l, '平均速度'), undefined);
});

test('示例课不额外加词，保留词典里的代码和括号', () => {
  const l = lesson(speed);
  l.sample = 'sql';
  l.terms = ['COUNT', 'COUNT(*)', 'COUNT(DISTINCT course_id)'].map((term) => ({ term, definition: '计数' }));
  assert.equal(definitionFor(l, '平均速率'), undefined);
  assert.deepEqual(
    Array.from(termsIn(l, 'COUNT(*)，COUNT(DISTINCT course_id)。' + speed, true), (m) => m.term),
    ['COUNT(*)', 'COUNT(DISTINCT course_id)'],
  );
});
