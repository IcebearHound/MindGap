import {
  blank,
  newLesson,
  type Workspace,
  type Lesson,
  type Note,
  type Turn,
  type Card,
  type Activity,
} from './model.ts';
import { sample } from './engines.ts';
import { today as dayNow, shift, atTime } from './time.ts';

// The examples are an isolated, removable course collection. They use no invented
// mastery data, time-on-task or user history and are excluded from personal stats.
export function examples(start = dayNow()): Workspace {
  const today = (offset = 0) => shift(start, offset);
  const sql = newLesson(
    '数据库系统',
    '聚合与分组',
    [
      {
        title: '一行记录代表什么？',
        text: '选课表中，一行代表一次选课行为。允许重修时，同一个人可以在两个学期选择同一门课。\n先确定统计的对象，再写查询。在明细行上计数，不一定等于课程数。',
      },
      {
        title: 'COUNT 如何处理空值？',
        text: 'COUNT(*) 统计所有行，COUNT(course_id) 跳过课程号为 NULL 的行。\n如果三条记录中有一条的课程号为空，两个结果会差多少？',
      },
      {
        title: '重修一门课，该怎么数？',
        text: '同一学生在两个学期选择了同一门课。COUNT(*) 数选课记录，COUNT(DISTINCT course_id) 对非空课程号去重后计数。\n重复的对象只算一次。',
      },
      {
        title: '没选课，为什么还有一行？',
        text: '学生表 LEFT JOIN 选课表，没选课的同学也会保留一行。右侧的课程号为 NULL，此时 COUNT(*) 得到 1，COUNT(course_id) 得到 0。',
      },
      {
        title: '换到图书馆试一试',
        text: '每次续借都会写入一条新记录。按读者分组，如何统计每人借过的不同书目数？书目编号为 book_id。\n自己写出计数表达式，再对照选课表的例子。',
      },
    ],
    'iris',
    today(),
  );
  Object.assign(sql, {
    id: 'demo-sql',
    sample: 'sql',
    duration: sample.duration,
    anchors: Object.assign({}, sample.starts),
    cues: sample.cues,
    peaks: sample.peaks,
    page: 2,
    pos: sample.starts[2],
    audio: 'demo',
    updated: atTime(today(), '09:20'),
    pinned: true,
  });
  sql.terms = [
    ['COUNT(DISTINCT course_id)', '跳过课程号为空的记录，合并相同的课程号，再计算剩余课程号的数量。'],
    ['COUNT(course_id)', '统计课程号有值的行。重复值仍计入，NULL 不计入。'],
    ['COUNT(*)', '统计分组中的全部记录，包括包含空值的行。'],
    ['COUNT', 'SQL 的计数函数。括号里的内容决定统计对象。'],
    ['DISTINCT', '去重。同一个值无论出现多少次，只保留一次。'],
    ['LEFT JOIN', '左连接保留左表所有行，无匹配时右侧各列填 NULL。'],
    ['左连接', '保留左侧的每一条记录，没有匹配时用空值补齐右侧。'],
    ['NULL', '表示值未知或缺失。它不是 0，也不是空字符串。'],
    ['聚合', '把一组数据合并为统计结果，如求和、平均或计数。'],
    ['分组', '按相同的字段值将记录划分成若干组，再分别计算。'],
    ['去重', '将相同的值合并。关键在于先说清按哪个字段判断相同。'],
    ['课程号', '标识课程的编号。示例中同一门课在不同学期使用同一编号。'],
    ['重修', '再次修读同一门课。因此一门课程可以对应多次选课记录。'],
  ].map(([term, definition]) => ({ term, definition }));
  const n = (id: string, type: Note['type'], time: number, text: string): Note => ({
    id: 'demo-n' + id,
    type,
    time,
    text,
    created: today(),
    updated: sql.updated,
    star: false,
    sample: true,
  });
  sql.notes = [
    n('1', 'note', 6, '先区分“有几条记录”和“有几门课”。'),
    n('2', 'note', 29, '小林重修了数据库。课程号一样，选课记录却有两条。'),
    { ...n('3', 'ink', 36, '同一个课程号，去重后只算一次。'), star: true },
    n('4', 'question', 48, '没选过课的学生，为什么也会被 COUNT(*) 算进去？'),
  ];
  const ask = (
    id: string,
    parentId: string | null,
    page: number,
    time: number,
    question: string,
    answer: string,
  ): Turn => ({
    id,
    parentId,
    page,
    time,
    question,
    answer,
    day: today(),
    createdAt: new Date(sql.updated + time * 1000).toISOString(),
    mode: '讲解示例',
    sample: true,
    refs: [
      {
        lesson: sql.id,
        page,
        time,
        quote: sql.slides[page].text,
        kind: '课件',
        label: sql.slides[page].title,
      },
    ],
  });
  sql.history = [
    ask(
      'demo-1',
      null,
      1,
      14,
      'COUNT 到底在数什么？',
      '先看括号。放星号时数行，放列名时只数这一列有值的行。',
    ),
    ask(
      'demo-2',
      'demo-1',
      2,
      29,
      '重修为什么会多算？',
      '想象桌上有两张选课单。数纸张有两张，按课程号整理，却只对应一门课。',
    ),
    ask(
      'demo-3',
      'demo-1',
      3,
      48,
      '没选课会被统计吗？',
      '左连接会保留一行。COUNT(*) 能看到这行，COUNT(course_id) 则会跳过空的课程号。',
    ),
    ask(
      'demo-4',
      'demo-2',
      4,
      63,
      '借书续借和选课一样吗？',
      '关键是你要数借阅行为，还是不同书目。书目编号扮演课程号的角色。',
    ),
  ];
  const calc = newLesson(
    '高等数学',
    '导数的几何意义',
    [
      {
        title: '从平均变化率出发',
        text: '平均变化率是函数值的变化量与自变量变化量之比。在图像上，它等于连接两点的割线斜率。',
      },
      {
        title: '让两点无限靠近',
        text: '对于函数 $f(x)=x^2$，在 x 处计算差商。\n$f(x+h)-f(x)=2xh+h^2$，当 $h≠0$ 时，差商化为 $2x+h$。让 h 趋于 0，得到导数 $2x$。',
      },
      {
        title: '切线的斜率',
        text: '函数在一点可导时，导数等于该点的切线斜率。\n切线经过切点。知道斜率和切点坐标，就可以写出切线方程。',
      },
    ],
    'jade',
    today(-1),
  );
  Object.assign(calc, {
    id: 'demo-calc',
    sample: 'calc',
    updated: atTime(today(-1), '10:40'),
    page: 1,
    pos: 60,
  });
  calc.terms = [
    { term: '平均变化率', definition: '函数值的变化量除以自变量的变化量。' },
    { term: '割线', definition: '穿过曲线上两个不同点的直线。' },
    { term: '导数', definition: '差商在自变量增量趋于零时的极限（若存在），描述瞬时变化率。' },
    { term: '切线斜率', definition: '曲线上某点对应的瞬时变化率。' },
  ];
  const algo = newLesson(
    '数据结构',
    '二分查找的边界',
    [
      {
        title: '为什么可以排除一半？',
        text: '二分查找依赖有序性。在升序数组中，如果中间值小于目标，它左边的值也一定小于目标。',
      },
      {
        title: '闭区间的更新规则',
        text: '维护闭区间 [left, right]。比较后排除已检查的 mid，分别令 left = mid + 1 或 right = mid − 1。每一步都必须缩小搜索区间。',
      },
      {
        title: '如何判断查找失败？',
        text: '闭区间左右端点相等时还有一个元素需要检查。只有 left > right 时区间才为空，说明目标不存在。',
      },
    ],
    'peach',
    today(-2),
  );
  Object.assign(algo, { id: 'demo-algo', sample: 'search', updated: atTime(today(-2), '15:30') });
  algo.terms = [
    { term: '二分查找', definition: '在已排序序列里比较中间元素，每次将候选范围缩小约一半。' },
    { term: '闭区间', definition: '两端都包含在范围内。区间 [2,2] 仍有一个元素。' },
    { term: '有序性', definition: '数据满足给定的单调顺序。它是排除整段候选的依据。' },
  ];
  const make = (
    lesson: Lesson,
    topic: string,
    page: number,
    question: string,
    answer: string,
    due = 0,
  ): Card => ({
    id: 'demo-card-' + topic,
    topic,
    page,
    time: lesson.id === sql.id ? sample.starts[page] : page * 60,
    question,
    answer,
    due: today(due),
    step: 0,
    archived: false,
    created: lesson.date,
    sample: true,
  });
  sql.cards = [
    make(
      sql,
      'count',
      2,
      '计数之前，先看重复值',
      '先判断要数记录条数还是不同的对象。后者需要在标识列上去重。',
    ),
    {
      ...make(sql, 'join', 3, '左连接留下的空值', '没有匹配时左表的行仍保留，右表列为空。', 1),
      note: 'demo-n4',
    },
  ];
  calc.cards = [
    make(calc, 'slope', 1, '割线如何变成切线？', '当两点的横坐标差趋近 0 时，差商的极限是切线斜率。'),
  ];
  algo.cards = [make(algo, 'mid', 1, '二分查找的区间更新', '排除已检查的中点，保证区间严格减小。', 2)];
  const event = (
    id: string,
    l: Lesson,
    kind: Activity['kind'],
    title: string,
    d: number,
    time: string,
    end: string,
    location: string,
  ): Activity => ({
    id: 'demo-evt' + id,
    lesson: l.id,
    course: l.course,
    title,
    date: today(d),
    time,
    end,
    kind,
    location,
    detail: '',
    sample: true,
  });
  return {
    ...blank(),
    active: sql.id,
    lessons: [sql, calc, algo],
    events: [
      event('1', sql, '课程', '数据库系统', 0, '08:00', '09:40', '明德楼 A203'),
      event('2', algo, '实验', '查找算法实验', 0, '14:00', '15:40', '计算机中心 302'),
      event('3', calc, '复习', '导数与切线', 0, '19:00', '19:20', '图书馆'),
      event('4', sql, '实验', '选课表查询实验', 1, '14:00', '15:40', '计算机中心 302'),
      event('5', sql, '考试', '数据库系统期末考试', 5, '09:00', '11:00', '明德楼 B101'),
      event('6', calc, '课程', '高等数学', 2, '10:00', '11:40', '致远楼 202'),
    ],
  };
}
