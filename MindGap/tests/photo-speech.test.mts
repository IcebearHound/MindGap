import test from 'node:test';
import assert from 'node:assert/strict';
import { newLesson, type Lesson } from '../studio/src/core/model.ts';
import { photoPoints } from '../studio/src/photo/anchors.ts';
import { photoSpeech } from '../studio/src/photo/speech.ts';

const again = 36.125;
const header = '运动状态的观测与记录';
type Trial = {
  name: string;
  photo: string;
  speech: string;
  quote?: string;
  first?: string;
  same?: string;
  other?: string;
  repeat?: boolean;
  slide?: string;
};
function lecture(t: Trial): Lesson {
  const body = '支架校准，记录原始读数';
  return {
    ...newLesson(
      '科学课',
      '测量与误差分析',
      [
        { title: header, text: body },
        { title: header, text: t.repeat ? '支架校 准\n记录原始读数' : (t.slide ?? '绘出折线图') },
        { title: '补充材料', text: '' },
      ],
      'jade',
      '2026-12-27',
    ),
    duration: 60,
    projection: [
      { page: 0, start: 0 },
      { page: 1, start: 16.25 },
      { page: 0, start: again },
      { page: 1, start: 50.25 },
    ],
    cues: [
      { start: 2, end: 7, text: t.first ?? '把仪器从盒子里拿出来。' },
      { start: 17, end: 25, text: t.other ?? '画出折线图。' },
      { start: again, end: 42, text: t.speech, origin: 'asr' },
      { start: 43.5, end: 48, text: t.same ?? '把草稿收好。' },
      { start: 52, end: 58, text: '今天到这里。' },
    ],
  };
}

const phrase = '换用更细的刻度尺';
const examples: Trial[] = [
  {
    name: '分行、空格、原标点',
    photo: '玻 璃表面的 水雾\n逐渐消散',
    speech: '看，玻璃表面的水雾，逐渐消散。',
    quote: '玻璃表面的水雾，逐渐消散',
  },
  {
    name: '识字错一字',
    photo: '弹簧测力汁读数应归零',
    speech: '检查弹簧测力计读数应归零。',
    quote: '弹簧测力计读数应归零',
  },
  {
    name: '少一字',
    photo: '塑料齿轮带传送带',
    speech: '塑料齿轮带动传送带。',
    quote: '塑料齿轮带动传送带',
  },
  {
    name: '多一字',
    photo: '选取测量的的参考平面',
    speech: '先选取测量的参考平面',
    quote: '选取测量的参考平面',
  },
  {
    name: '混排，保留原大小写与全角',
    photo: '相机跟踪 gps 坐标跳变',
    speech: '🔍 相机跟踪 ＧＰＳ 坐标跳变。',
    quote: '相机跟踪 ＧＰＳ 坐标跳变',
  },
  {
    name: '英文整词',
    photo: 'Spring tension changes rapidly',
    speech: 'Spring tension changes rapidly!',
    quote: 'Spring tension changes rapidly',
  },
  {
    name: '有共用页眉也有实质内容',
    photo: header + '\n轨迹半径随速率变化',
    speech: '注意，轨迹半径随速率变化。',
    first: header,
    quote: '轨迹半径随速率变化',
  },
  { name: '保留重复词尾', photo: '反射角等于入射角', speech: '反射角等于入射角', quote: '反射角等于入射角' },
  {
    name: '小数相同',
    photo: '横向阻尼系数取值 0.75',
    speech: '横向阻尼系数取值０．７５。',
    quote: '横向阻尼系数取值０．７５',
  },
  {
    name: '公式相同',
    photo: '单位时间速度变化量 a = Δv / Δt',
    speech: '单位时间速度变化量，a=Δv/Δt。',
    quote: '单位时间速度变化量，a=Δv/Δt',
  },
  { name: '跨页同句', photo: phrase, speech: phrase, other: '最后换用更细的刻 度尺。' },
  { name: '不同访次同句', photo: phrase, speech: phrase, first: phrase },
  { name: '同访次复述', photo: phrase, speech: phrase, same: '再次' + phrase },
  {
    name: '接近的复述',
    photo: '俯身观察烧杯中的液面',
    speech: '俯身观察烧杯中的液面',
    other: '俯身观察烧杯里的液面',
  },
  {
    name: '两个短词组相差一分',
    photo: '滑轮绕线方式\n海湾盐度差',
    speech: '滑轮绕线方式',
    other: '海湾盐度差',
  },
  { name: '另一页更像', photo: phrase, speech: '换用更细的刻度', other: phrase },
  { name: '另一页有相同正文', photo: phrase, speech: phrase, slide: phrase },
  { name: '重复页', photo: phrase, speech: phrase, repeat: true },
  { name: '跨页共用标题', photo: header, speech: '本节讲' + header },
  { name: '课名', photo: '测量与误差分析', speech: '欢迎来到测量与误差分析' },
  { name: '课堂套话', photo: '下面大家一起来看看这个问题', speech: '下面大家一起来看看这个问题' },
  { name: '短词', photo: '刻度尺', speech: phrase },
  { name: '纯公式', photo: 'z = 2*y + 3*x', speech: '代入 z=2*y+3*x' },
  { name: '无关', photo: '蜡烛的颜色和气味', speech: phrase },
  { name: '错位词组', photo: '受力分析变化方向轨道形状', speech: '轨道形状变化方向受力分析' },
  { name: '两个讲解点', photo: phrase + '\n光斑扩散幅度较大', speech: phrase, same: '光斑扩散幅度较大' },
  { name: '否定', photo: '表面划痕影响测量结果', speech: '表面划痕不影响测量结果' },
  { name: '相反变化', photo: '固定杆的长度增加', speech: '固定杆的长度减少' },
  { name: '方向相反', photo: '转轴按顺时针方向旋转', speech: '转轴按逆时针方向旋转' },
];

for (const [name, a, b] of [
  ['符号', '-20', '20'],
  ['小数点', '1.05', '105'],
  ['单位', '30毫米', '30厘米'],
  ['中文数', '三百', '四百'],
  ['数值对调', '起点5终点9', '起点9终点5'],
  ['不等号', 'p≥0', 'p<0'],
  ['减号', 'X−Y', 'X+Y'],
  ['上下标', 'x²', 'x₂'],
  ['公式变量', 'A=πr²', 'A=πd²'],
  ['分式倒置', 'x=\\frac{a}{b}', 'x=\\frac{b}{a}'],
  ['希腊字母', 'θ', 'ρ'],
  ['分组标志', 'A组', 'B组'],
  ['中文表达式', 'x=根号甲', 'x=根号乙'],
]) {
  const intro = '请标记本次实验的参考值';
  examples.push({ name, photo: intro + a, speech: intro + b });
}

// Baseline: longest continuous common string after width/case folding and
// punctuation removal. Require six characters, unique across the whole class.
function baseline(l: Lesson, photo: string) {
  const fold = (v: string) =>
    v
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
  const q = fold(photo);
  const scores = l.cues.map(({ text }) => {
    const s = fold(text);
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      while (i + n < s.length && q.includes(s.slice(i, i + n + 1))) n++;
    }
    return n;
  });
  const best = Math.max(...scores);
  if (best < 6 || scores.indexOf(best) !== scores.lastIndexOf(best)) return;
  return photoPoints(l, 0).find((p) => p.cue === l.cues[scores.indexOf(best)])?.time;
}
const report = process.env.PHOTO_SPEECH_REPORT === '1';
test('合成正反例：比较全课最长连续匹配和板书讲解推荐', () => {
  const rows = examples.map((t) => {
    const l = lecture(t);
    const before = baseline(l, t.photo);
    const result = photoSpeech(l, 0, t.photo);
    if (result) {
      assert.ok(result.point.cue);
      assert.ok(result.point.cue.text.includes(result.excerpt));
      assert.ok(result.excerpt.length > 0 && result.excerpt.length <= 32);
      assert.ok(photoPoints(l, 0).some((p) => p.cue === result.point.cue && p.time === result.point.time));
    }
    return {
      name: t.name,
      expected: t.quote,
      baseline: before,
      point: result?.point,
      quote: result?.excerpt,
    };
  });
  if (report) {
    console.table(rows.map(({ point, ...r }) => ({ ...r, at: point?.time })));
    console.table(
      ['baseline', 'speech'].map((method) => {
        const time = (r: (typeof rows)[number]) => (method === 'baseline' ? r.baseline : r.point?.time);
        const yes = rows.filter((r) => !!r.expected);
        const no = rows.filter((r) => !r.expected);
        return {
          method,
          positive: yes.length,
          correct: yes.filter((r) => time(r) === again).length,
          wrong: yes.filter((r) => time(r) != null && time(r) !== again).length,
          negative: no.length,
          falseSuggestion: no.filter((r) => time(r) != null).length,
        };
      }),
    );
  }
  for (const r of rows) {
    assert.equal(r.quote, r.expected, r.name);
    assert.equal(r.point?.time, r.expected ? again : undefined, r.name);
    if (r.expected) assert.equal(r.point?.visit, 1, r.name);
  }
});

test('换页、换访次：不靠首句、锚点或当前位置猜', () => {
  const l = lecture({ name: '', photo: phrase, speech: '再听一遍' });
  for (const [index, page, visit] of [
    [0, 0, 0],
    [1, 1, 0],
    [3, 0, 1],
    [4, 1, 1],
  ]) {
    const cues = l.cues.map((c, i) => (i === index ? { ...c, text: phrase } : c));
    const cue = cues[index];
    assert.deepEqual(photoSpeech({ ...l, cues }, page, phrase)?.point, { time: cue.start, visit, cue });
  }
});

test('整句扰动：每个字位分别错字、缺字和重字', () => {
  const phrases = [
    '画出木片沉入水底的路径',
    '摆锤经过刻线的时刻',
    '测量光斑直径',
    '水面重新恢复平静',
    '涂层颜色发生改变',
    '轴承在空载时的噪声',
    '峰值的位置',
    '沿长轴方向移动支点',
  ];
  const rows = ['替换', '删除', '重复'].map((op, n) => {
    let count = 0,
      before = 0,
      after = 0;
    for (const speech of phrases) {
      const l = lecture({ name: '', photo: '', speech });
      for (let i = 0; i < speech.length; i++) {
        const photo = speech.slice(0, i) + ['末', '', speech[i].repeat(2)][n] + speech.slice(i + 1);
        count++;
        if (baseline(l, photo) === again) before++;
        const result = photoSpeech(l, 0, photo);
        if (!result) continue;
        assert.equal(result.point.time, again);
        assert.ok(speech.includes(result.excerpt));
        after++;
      }
    }
    return { op, count, before, after };
  });
  if (report) console.table(rows);
  assert.ok(rows.every((r) => r.after >= r.before));
  assert.ok(rows.every((r) => r.after >= 0.75 * r.count));
});

test('只给原句的时间，保留小数和校订稿，不读取原转写或当前播放位置', () => {
  const l = lecture({ name: '', photo: phrase, speech: phrase });
  const cue = l.cues[2];
  cue.original = '旧的识别结果文字完全不同';
  l.pos = 54;
  l.page = 1;
  const before = structuredClone(l);
  assert.deepEqual(photoSpeech(l, 0, phrase), { point: { time: again, visit: 1, cue }, excerpt: phrase });
  assert.equal(photoSpeech(l, 0, cue.original), undefined);
  assert.equal(photoSpeech(l, 1, phrase), undefined);
  assert.equal(photoSpeech(l, 2, phrase), undefined);
  assert.equal(photoSpeech(l, -1, phrase), undefined);
  assert.equal(photoSpeech(l, 0, ''), undefined);
  assert.equal(photoSpeech({ ...l, cues: [] }, 0, phrase), undefined);
  assert.deepEqual(l, before);
});

test('转写含换行、补充平面汉字，直接使用原文偏移；不拼接相邻字幕', () => {
  const speech = '看𠮷字标记的\n圆柱形水桶';
  const l = lecture({ name: '', photo: '', speech });
  assert.equal(photoSpeech(l, 0, '𠮷字标记的圆柱形水桶')?.excerpt, speech.slice(1));
  const split = lecture({ name: '', photo: '', speech: '圆柱底面', same: '横截面积' });
  assert.equal(photoSpeech(split, 0, '圆柱底面横截面积'), undefined);
});

test('保留共有词的完整开头，不带上前一句的标题尾字', () => {
  const target = '照相机焦距随光圈标识变化';
  const speech = header + '：' + target;
  const l = lecture({ name: '', photo: speech, speech, slide: '照相机光圈大小' });
  assert.equal(photoSpeech(l, 0, speech)?.excerpt, target);
  const next = lecture({ name: '', photo: '', speech: header + '：气压决定液柱高度' });
  assert.equal(photoSpeech(next, 0, header + '\n气压决定液柱高度')?.excerpt, '气压决定液柱高度');
});

test('跨页句、长段、同刻的发言、只能按时长推断的内页不猜', () => {
  const l = lecture({ name: '', photo: phrase, speech: phrase });
  const edit = (start: number, end: number) => ({
    ...l,
    cues: [{ start, end, text: phrase }],
  });
  assert.equal(photoSpeech(edit(35, 40), 0, phrase), undefined);
  assert.equal(photoSpeech(edit(45, 52), 0, phrase), undefined);
  assert.equal(photoSpeech(edit(43, 43), 0, phrase), undefined);
  assert.equal(photoSpeech({ ...edit(2, 29), projection: undefined }, 0, phrase), undefined);
  const same = { ...l, cues: [l.cues[2], { ...l.cues[2], text: '另一句话' }] };
  assert.equal(photoSpeech(same, 0, phrase), undefined);
  const estimated = { ...edit(34, 36), projection: undefined };
  assert.ok(photoPoints(estimated, 1).some((p) => p.cue));
  assert.equal(photoSpeech(estimated, 1, phrase), undefined);
  const pinned = { ...estimated, anchors: { 1: 31 } };
  assert.equal(photoSpeech(pinned, 1, phrase)?.point.time, 34);
});

test('长课末尾的同一句仍能否决推荐，不截断超长资料后假定唯一', () => {
  const l = lecture({ name: '', photo: phrase, speech: phrase });
  const n = report ? 3600 : 360;
  l.duration = 2 * n;
  for (let i = 30; i < n; i++)
    l.cues.push({ start: 2 * i, end: 2 * i + 2, text: '请看这条曲线的弯曲方向，记录位置变化。' });
  const start = performance.now();
  assert.equal(photoSpeech(l, 0, phrase)?.point.time, again);
  if (report) console.log('长课，秒 / 句 / 毫秒', l.duration, l.cues.length, performance.now() - start);
  const other = (text: string) => ({ ...l, cues: [...l.cues.slice(0, -1), { ...l.cues.at(-1)!, text }] });
  assert.equal(photoSpeech(other(phrase), 0, phrase), undefined);
  assert.equal(photoSpeech(other('啊'.repeat(33000) + phrase), 0, phrase), undefined);
  assert.equal(photoSpeech(l, 0, phrase + '啊'.repeat(6200)), undefined);
});
