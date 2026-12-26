import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newLesson, type Cue, type Anchor, type Lesson } from '../studio/src/core/model.ts';
import { compareRecall, type RecallItem } from '../studio/src/recall/index.ts';
import { sql } from '../tools/perception/course.ts';

const seed = readFileSync(new URL('../studio/src/core/seed.ts', import.meta.url), 'utf8');
const sample = JSON.parse(
  readFileSync(new URL('../sample.js', import.meta.url), 'utf8')
    .split(' = ')[1]
    .trim()
    .replace(/;$/, ''),
) as { starts: number[]; duration: number; cues: Cue[] };
function course(...texts: string[]) {
  return newLesson(
    '课程',
    '章节',
    texts.map((text) => ({ title: '这一页', text })),
    'iris',
    '2026-12-01',
  );
}
function rows(times: number[], duration: number): Anchor[] {
  return times.map((start, i) => ({ start, end: times[i + 1] ?? duration, confidence: 1, method: 'manual' }));
}
function check(l: Lesson, answer: string, page = 0, anchors = rows([2.25], l.duration)) {
  const r = compareRecall(l, page, answer, anchors);
  assert.ok(r.items.length <= 4);
  for (const item of r.items) {
    assert.ok(item.title && item.detail && item.quote && item.student && answer.includes(item.student));
    if (item.source === '课件') {
      assert.ok(l.slides[page].text.includes(item.quote));
      assert.equal(item.time, anchors[page].start);
    } else
      assert.ok(
        l.cues.some((c) => c.text.includes(item.quote) && c.start === item.time && c.origin !== 'asr'),
      );
    assert.doesNotMatch(item.title + item.detail, /答错|正确率|掌握度|扣分|判错/);
  }
  return r;
}
function single(source: string, answer: string) {
  return check(course(source), answer);
}
const expect = (source: string, answer: string, kind: RecallItem['kind']) => {
  const r = single(source, answer);
  assert.deepEqual(
    r.items.map((it) => it.kind),
    [kind],
    JSON.stringify({ source, answer, r }),
  );
  return r.items[0];
};
const none = (source: string, answer: string) => {
  const r = single(source, answer);
  assert.deepEqual(r.items, [], JSON.stringify({ source, answer, r }));
};

test('内置数据库课：按表达式而非数字出现顺序定位，保留两个计数的完整上下文', () => {
  const l = { ...course(''), slides: sql, cues: sample.cues, duration: sample.duration };
  const anchors = rows(sample.starts, l.duration);
  const run = (answer: string, page = 3) => check(l, answer, page, anchors);
  const source = sql[3].text.split('。')[1] + '。';
  assert.ok(seed.includes(source));
  const original = structuredClone(l);
  const reversed = run('没选课时，COUNT(course_id) 得 1，COUNT(*) 得 0。');
  assert.deepEqual(
    reversed.items.map((it) => it.kind),
    ['数值', '数值'],
  );
  assert.ok(reversed.items.every((it) => it.quote === source));
  assert.ok(reversed.covered.includes('COUNT(*)'));
  assert.ok(reversed.covered.includes('COUNT(course_id)'));
  assert.deepEqual(run('COUNT(course_id) 为零，COUNT(*) 为一。').items, []);
  assert.equal(run('COUNT(course_id) 会统计课程号为 NULL 的行。', 1).items[0]?.kind, '方向');
  assert.equal(run('COUNT(DISTINCT course_id) 不会去重。', 2).items[0]?.kind, '方向');
  assert.deepEqual(run('COUNT(*) 数所有行，COUNT(course_id) 不计入课程号为空的行。', 1).items, []);
  assert.deepEqual(l, original);
});

test('内置微积分和二分查找：识别前提、边界与更新方向，不把等价表达当差异', () => {
  const slope = '函数在一点可导时，导数等于该点的切线斜率。';
  const derivative = '$f(x+h)-f(x)=2xh+h^2$，当 $h≠0$ 时，差商化为 $2x+h$。';
  const empty = '只有 left > right 时区间才为空，说明目标不存在。';
  const update = '比较后排除已检查的 mid，分别令 left = mid + 1 或 right = mid − 1。';
  for (const q of [slope, derivative, empty, update]) assert.ok(seed.includes(q));
  expect(slope, '导数就是切线的斜率。', '条件');
  none(slope, '在可微的点上，导数就是切线斜率。');
  assert.equal(expect(derivative, '差商为 $2x+h$。', '条件').quote, derivative);
  expect(derivative, '当 h=0 时，差商为 2x+h。', '方向');
  none(derivative, '当 h=0 时，差商无意义。');
  none(derivative, 'h=0 时不能直接约分。');
  none(derivative, '只有在 h != 0 时，差商才是 2x+h。');
  expect(empty, 'left >= right 时区间为空。', '方向');
  none(empty, 'left ≤ right 时区间不为空。');
  none(empty, '右端点小于左端点时，区间为空。');
  expect(update, '令 left = mid - 1。', '方向');
  none(update, 'right=mid-1 或 left=mid+1。');
});

test('其他学科：单位换算、阈值、必要条件、否定与显式枚举', () => {
  expect('采样率至少为 44.1 kHz。', '采样率至少为 44.1 Hz。', '数值');
  expect('采样率不得低于 44.1 kHz。', '采样率应大于 44100 Hz。', '方向');
  expect('曝光时间为 8 ms。', '曝光时间为 0.08 秒。', '数值');
  expect('适宜温度为 20 至 25 ℃。', '适宜温度为 20～35 ℃。', '数值');
  expect('在标准大气压下，水的沸点为 100 ℃。', '水的沸点是 100 ℃。', '条件');
  expect('只有入射角大于临界角，才可能发生全反射。', '只要入射角大于临界角，就可能发生全反射。', '方向');
  expect('入射光线不经过焦点。', '入射光线经过焦点。', '方向');
  expect('容器内的气体压强升高。', '容器内的气体压强降低。', '方向');
  expect('地图三要素包括方向、比例尺和图例。', '地图三要素包括方向和图例。', '要点');
});

test('等价、不同对象、存在多个解释或只改写措辞时不做片面推断', () => {
  for (const [source, answer] of [
    ['采样频率不低于 44.1 kHz。', '采样频率 ≥ 44100 Hz。'],
    ['周期为 0.25 秒。', '周期等于 250 ms。'],
    ['线路长度为 2.5 km。', '线路长度为 2500 米。'],
    ['测试速度为 36 km/h。', '测试速度为 10 m/s。'],
    ['透过率为 25%。', '透过率为 0.25。'],
    ['缓冲区大小为 8 KiB。', '缓冲区大小为 8192 B。'],
    ['光速约为 3×10^8 m/s。', '光速约为 300000 km/s。'],
    ['音频采样频率为 44.1 kHz。', '视频采样频率为 30 Hz。'],
    ['甲组曝光时间为 4 秒，乙组曝光时间为 6 秒。', '乙组曝光时间为 6 秒，甲组曝光时间为 4 秒。'],
    ['室温为 20 ℃。室温为 30 ℃。', '室温为 25 ℃。'],
    ['室温为 20 ℃。', '室温为 30 ℃。室温为 20 ℃。'],
    ['在标准大气压下，水的沸点为 100 ℃。', '在高海拔地区，水的沸点为 90 ℃。'],
    ['只有当队列非空时，才能执行出队操作。', '若能执行出队操作，队列就非空。'],
    ['在标准大气压下，水的沸点为 100 ℃。', '水的沸点为100℃。前提是标准大气压。'],
    ['地图三要素包括方向、比例尺和图例。', '地图包括图例、比例尺以及方向。'],
    ['入射光线不经过焦点。', '入射光线并非不经过焦点。'],
  ])
    none(source, answer);
});

test('题干、反例、引述、引用后的否定及学生自我修正不当作独立断言', () => {
  const wrong = '采样率为 8 Hz。',
    other = '采样率为 16 Hz。';
  for (const source of [
    '判断题：' + wrong,
    '下面是错误示范。\n' + wrong,
    '反例：' + wrong,
    '采样率为 8 Hz 吗？',
    '有人认为“' + wrong + '”其实不是。',
    wrong + '（错误）',
    wrong + '这句话并不成立。',
    '假如采样率为 8 Hz，周期是多少？',
    '采样率为 8 Hz 的一半。',
    '采样率为 8 Hz\n的说法是不对的。',
  ])
    none(source, other);
  for (const text of ['采样率为 16 Hz 吗？', '不是 8 Hz，而是 16 Hz。', other + '不对，我记错了。'])
    none(wrong, text);
});

test('按页取可追溯的转写，自动误识别、跨页、相邻页及弱匹配不独立触发提示', () => {
  const l = course('', '', '');
  const anchors = rows([0, 33, 84], l.duration);
  const timed = (text: string, start: number, end: number, origin: Cue['origin'] = 'manual') => ({
    text,
    start,
    end,
    origin,
  });
  l.cues = [
    timed('电阻为 4 Ω。', 30, 33),
    timed('电流为 7 A。', 32, 34),
    timed('曝光时间为 18 ms。', 42, 49, 'asr'),
    timed('像距为 20 cm。', 55.5, 61),
    timed('焦距为 12 cm。', 83, 85),
    timed('物距为 90 cm。', 84, 90),
  ];
  const answer = '曝光时间为 10 ms。像距为 30 cm。电流为 3 A。焦距为 9 cm。电阻为 2 Ω。物距为 50 cm。';
  const r = check(l, answer, 1, anchors);
  assert.deepEqual(
    r.items.map((x) => [x.source, x.time, x.quote]),
    [['转写', 55.5, '像距为 20 cm。']],
  );
  assert.deepEqual(
    check(
      l,
      answer,
      1,
      anchors.map((a) => ({ ...a, method: 'estimate' })),
    ).items,
    [],
  );
  l.cues = l.cues.filter((c) => c.origin === 'asr');
  const absent = check(l, answer, 1, anchors);
  assert.deepEqual(absent.items, []);
  assert.match(absent.limited || '', /转写/);
  l.slides[1].text = '曝光时间为 10 ms。';
  assert.deepEqual(check(l, answer, 1, anchors).items, []);
  const claim = '曝光时间为 18 ms。';
  const whenDifferent = check(l, claim, 1, anchors);
  assert.deepEqual(
    whenDifferent.items.map((x) => x.source),
    ['课件'],
  );
  l.cues[0].origin = 'manual';
  assert.deepEqual(check(l, claim, 1, anchors).items, []);
});

test('输入边界、重复提示、长材料及无材料', () => {
  const l = course('曝光时间为 10 ms。');
  for (const r of [
    check(l, '   '),
    check(course(''), '镜头'),
    check(l, '镜头', 3),
    check(l, '镜头', 0, []),
  ]) {
    assert.deepEqual(r.items, []);
    assert.ok(r.limited);
  }
  const many = single('曝光时间为 10 ms。'.repeat(15), '曝光时间为 20 ms。');
  assert.equal(many.items.length, 1);
  assert.ok(single('光'.repeat(500000), '光'.repeat(6000)).limited);
});

test('换主题验证：多个独立量、换算后的差值、边界方向与保留问题', () => {
  const source = '周期为 500 ms，波长为 2 m。';
  const switched = single(source, '波长为 500 m，周期为 2 ms。');
  assert.deepEqual(
    switched.items.map((x) => x.kind),
    ['数值', '数值'],
  );
  none(source, '波长为 200 厘米，周期为 0.5 秒。');
  const amount = expect('收音时长为 2 小时。', '收音时长为 90 分钟。', '数值');
  assert.match(amount.detail, /7200 秒.*5400 秒/);
  none('收音时长为 2 小时。', '收音时长为 120 分钟。');
  expect('光速约为 3×10^8 m/s。', '光速约为 3000 km/s。', '数值');
  expect('采集区间为 [100,200]。', '采集区间为 [100,200)。', '方向');
  expect('只有当队列非空时，才能执行出队操作。', '只要队列非空，就可以执行出队操作。', '方向');
  expect('二分查找依赖有序性。', '二分查找不需要有序数组。', '方向');
  none('二分查找依赖有序性。', '二分查找作用于排好序的序列。');
  none('当水温达到上限时，提示灯亮起。若电量不足，提示灯亮起。', '提示灯亮起。');
  none('水的沸点为 100 ℃。', '在高海拔地区，水的沸点为 90 ℃。');
  none('甲组，室温为 20 ℃。', '乙组，室温为 24 ℃。');
  none('$x \\geq y$。', 'y ≤ x。');
  expect('$x \\geq y$。', 'y < x。', '方向');
});
