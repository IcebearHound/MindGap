import type { Slide } from '../../studio/src/core/model.ts';

// Frozen SQL example from studio/src/core/seed.ts. No expected timestamps.
export const sql: Slide[] = [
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
];
