import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectArithmetic } from '../studio/src/arithmetic/check.ts';
import { calculate } from '../studio/src/arithmetic/evaluate.ts';

function one(text: string) {
  const results = inspectArithmetic(text);
  assert.equal(results.length, 1, text);
  return results[0];
}

test('小数与高位整数直接比较精确值；不以误差阈值放过差异', () => {
  for (const s of [
    '0.1 + .2 = 0.30',
    '9007199254740992 + 1 = 9007199254740993',
    '0.000000000000000000000000001×3=0.000000000000000000000000003',
    '−0.00 = 0.35 − 0.7 ÷ 2',
    '7÷21 = 1÷3 = 2÷6',
    '1÷3 × 3=1',
  ])
    assert.equal(one(s).status, 'match', s);
  for (const s of ['0.1 + 0.2 = 0.30000000000000004', '9007199254740992+1=9007199254740992']) {
    assert.equal(one(s).status, 'different', s);
  }
});

test('小括号、负数、四则优先级和同级从左至右；按运算顺序留下复算过程', () => {
  const result = one('先算：−5 − (−8) = 3 = 4 − 1。');
  assert.equal(result.status, 'match');
  assert.deepEqual(result.sides[0].steps, ['−5 − (−8) = −5 + 8 = 3']);
  for (const s of [
    '（－２．３）－（－５．４）＝３．１',
    '-7--4=-3',
    '代入：- 5 − (-2) = -3',
    '-(8-2) * -3 = 18',
    '8/2/2=2',
    '12 ÷ 2 × 3 + 1 − 4 = 15',
    '8−1−2=5',
    '1÷(-2)=-.5',
    '1000÷2=500',
    '2025÷2=1012.5',
    '1. **计算：** 15 − 25 − 12 = −22',
    '5·(2+3)=25',
  ])
    assert.equal(one(s).status, 'match', s);
  const discount = one('因此，80 × (1 − 25%) = 65 元。');
  assert.equal(discount.unit, '元');
  assert.equal(discount.status, 'different');
  assert.deepEqual(discount.sides[0].steps, ['25% = 0.25', '1 − 0.25 = 0.75', '80 × 0.75 = 60']);
});

test('连等式比较到第一处不等；不把后面的数当作新的题目', () => {
  const result = one('代入后 9 − 3 × 2 = 9 − 6 = 4 = 2 + 2。');
  assert.equal(result.index, 2);
  assert.equal(result.status, 'different');
  assert.deepEqual(
    result.sides.map((s) => s.value),
    ['3', '3', '4', '4'],
  );
  assert.deepEqual(one('2+1=3=3÷(2−2)').sides.at(-1)?.steps, ['2 − 2 = 0', '3 ÷ 0：除数不能为 0']);
  assert.equal(one('1÷0+8=0').status, 'undefined');
  assert.equal(one('1÷0=1÷0').status, 'undefined');
  assert.equal(one('5=(8-3)÷0').index, 1);
});

test('保留精确分数；区分四舍五入和截位，近似不能变成相等', () => {
  for (const [text, note] of [
    ['1÷3=0.33', '四舍五入'],
    ['2÷3=0.66', '截去'],
    ['-1 / 6 = -0.17', '四舍五入'],
    ['-1 / 6 = -0.16', '截去'],
    ['1/3=33.33%', '四舍五入'],
    ['-1/8=-12.5%', ''],
    ['-1/8=-13%', '四舍五入'],
  ]) {
    const res = one(text);
    assert.equal(res.status, note ? 'precision' : 'match', text);
    assert.ok((res.note ?? '').includes(note), text);
  }
  assert.equal(one('1/3=0.33').sides[0].value, '1/3');
  assert.equal(one('1/3=0.34').status, 'different');
});

test('识别整段行内式、独立式、简单分数和末尾单位，保留先后顺序', () => {
  const results = inspectArithmetic(String.raw`先算：$-2 - \left(-5\right) = 3$，再继续。
- $$\frac{3-5}{2}=-1$$
**\(5 \times 40\% = 2\)**（个）。
\[\dfrac{1}{\frac{3}{2}} = 2 \div 3\]
总计：$20 \cdot (1 - 15\%) = 17\,\text{元}$。
所以，\(10 \times 2 = 20\;\mathrm{km/h}\)。`);
  assert.deepEqual(
    results.map((r) => r.sides[0].value),
    ['3', '−1', '2', '2/3', '17', '20'],
  );
  assert.ok(results.every((r) => r.status === 'match'));
  assert.deepEqual(
    results.map((r) => r.unit),
    ['', '', '个', '', '元', 'km/h'],
  );
});

test('拒绝歧义片段：不拆日期、列表、带分隔符数字或代码，不把赋值和公式局部当完整等式', () => {
  for (const s of [
    '1、2、3+4=7',
    '1，2，3+4=7',
    '2+3=5，6，7',
    '2+3=5、6、7',
    '1 234+5=1239',
    '1,234+5=1239',
    '2+3=5,000',
    '2025-10-01=2014',
    '12/31/2025=0',
    '2026年2月1日',
    '2025/12/25=3',
    '2:3+4=7',
    '２０２６－１０－０５＝０',
    '2024 - 3 - 9 = 2012',
    '日期：3-12=-9',
    '单位换算：1 + 2 = 300厘米',
    '- \\frac{1}{2} + 1 = 0.5',
    '3=3',
    'x=1+2=3',
    'x + 2 + 3=5',
    '4+3=7x',
    '2+3=5 m',
    'a_1 + 2=3',
    'a₂ + 3=5',
    'f(2)+3=5',
    '±2 + 3 = 5',
    '1.2e-3+2=2',
    '3×10⁻² + 1=4',
    '1×10^2+3=103',
    '4²+1=5',
    '1 + 2 = 3 ± 0.01',
    '1+2=3+/-0.2',
    '1+2=3+-0.1',
    '3+4=7-+0.1',
    '1 / 3 ≈ 0.33',
    '1 / 3 = 0.333…',
    '1/3=0.33...',
    '1.2 + 3.4 = 4.',
    '2+3=5=4+',
    '÷ 3+2=5',
    'x +\n2+3=5',
    '2+3=5\n+ x',
    '1+2==3',
    '2+3=5!',
    '1+2=3%4',
    '3+1=4 (mod 7)',
    '4 + 1 = 5 ≈ 5.1',
    '2(1+2)=6',
    '1 + 2 = 3，000 元',
    '5 m × 2 = 1000 cm',
    '2千米+500米=2.5千米',
    '2+3=5米=500厘米',
    '100 cm + 1 m = 2 m',
    '4 + 1=5mm+3',
    '$a_1 + 3 = 4$',
    '$ 2 + 3 = 5',
    '$$3+2=5$',
    '3 + 2 = 5\\times',
    '3+4=\\frac{7}{1',
    'alert(1)=2+3',
    '\x60\x60\x60js\n3+4=7\n\x60\x60\x60',
    'globalThis.call(1+2=3)',
    '2+3=5 <script>',
    '5%2=1',
  ])
    assert.deepEqual(inspectArithmetic(s), [], s);
});

test('对独立整数网格检查负数减法、十进制分母和近邻反例', () => {
  for (let a = -9; a <= 9; a++)
    for (let b = -9; b <= 9; b++) {
      const left = '(' + a + '−(' + b + '))×0.1';
      assert.equal(one(left + '=' + (a - b) / 10).status, 'match');
      assert.equal(one(left + '=' + (a - b + 1) / 10).status, 'different');
    }
});

test('限制答案、候选、运算、嵌套及数值规模；无效试算不产生旧值', () => {
  for (const text of [
    '3'.repeat(33),
    '('.repeat(9) + '1' + ')'.repeat(9),
    '1+'.repeat(13) + '1',
    '9'.repeat(25) + '×' + '9'.repeat(25),
    '1'.repeat(100000),
    '1.3.4',
    '35%4',
    '2+3=5',
    '300元',
    '1+',
    '',
    '2^9',
    '1÷0+q',
  ]) {
    assert.equal(calculate(text), undefined, text.slice(0, 64));
  }
  assert.equal(calculate('1/(4-4)')?.value, null);
  assert.equal(calculate('0.1+0.2')?.value, '0.3');
  assert.equal(inspectArithmetic('1+2=3。'.repeat(100)).length, 6);
  assert.deepEqual(inspectArithmetic('1=2=3=4=5=6=3+4'), []);
  assert.deepEqual(inspectArithmetic('1+2=3。' + '='.repeat(20000)), []);
  assert.deepEqual(inspectArithmetic(('1+'.repeat(119) + '1=0。').repeat(48)), []);
});
