import { type Workspace, type Lesson, type Activity } from '../core/model.ts';
import { eventStart, eventEnd, shift, onDay, dayOf, week, dateLabel } from '../core/time.ts';
import { isClassPhoto, photoTerm, photoHit, photoSearch } from './photos.ts';
import { defaultDeck, dueCards, isObjective } from '../core/practice.ts';
import { records, passed, support } from '../journal/evidence.ts';

export const titles = {
  agenda: '日程',
  homework: '作业',
  classes: '课堂',
  review: '复习',
  mastery: '掌握情况',
  quiz: '出题',
} as const;
export type Module = keyof typeof titles;
export const modules = Object.keys(titles) as Module[];
export type Period = '今天' | '明天' | '后天' | '本周' | '未来七天' | '下周' | '上周' | '昨天' | '前天';
export type Request = {
  panels: Module[];
  period?: Period;
  course?: string;
  lesson?: string;
  create?: boolean;
  pendingOnly?: boolean;
  photos?: true;
  phrase?: string;
};
const intents: Record<Module, RegExp> = {
  agenda:
    /日程|安排|课表|上课时间|几点|哪天|哪节课|什么课|有课|有[哪几]些?课|要上|考试|急事|什么时候上|今天的课|明天的课|有什么事|待办|schedule/i,
  homework: /作业|要交|得交|待提交|截止|逾期|没交|提交|待交|报告交|任务|待办|ddl|homework/i,
  classes: /课堂|课件|学过|上次学|学到哪|最近的课|回放|录音|笔记|讲义|上过的课|资料库/,
  review: /复习|复测|重做|错题|温习|背卡|到期卡|再练|巩固/,
  mastery: /掌握|学得|学的怎么样|薄弱|弱项|正确率|错在哪|进步|学情|学习情况|练习记录|成绩|短板|学会|练得/,
  quiz: /出.{0,6}题|考考|考我|来.{0,5}题|做.{0,4}题|测一测|测试我|练一练|随堂测|小测|自测|刷题|生成.{0,5}练习|quiz/i,
};
const periods: Period[] = ['后天', '明天', '昨天', '前天', '未来七天', '下周', '本周', '上周', '今天'];
export function requestFor(text: string, lessons: Lesson[], previous?: Request): Request {
  const input = text.trim();
  // The shortcut searches across all classes. A pasted excerpt can contain
  // line breaks or commands like “帮我记明天的作业”; never interpret it as a request.
  if (input.startsWith(photoSearch)) {
    const raw = input.slice(photoSearch.length).trim();
    const quoted = /^[「“"『]([^”」"』]+)[」”"』]$/.exec(raw);
    return { panels: ['classes'], photos: true, phrase: quoted?.[1].trim() || raw };
  }
  const term = photoTerm(input);
  const q = (term?.rest ?? text).normalize('NFKC').trim().replace(/高数/g, '高等数学');
  const named = lessons
    .flatMap((l) =>
      [l.title, l.course]
        .filter((x) => x.trim().length >= 2 && q.toLowerCase().includes(x.toLowerCase()))
        .map((x) => ({ l, x })),
    )
    .sort((a, b) => b.x.length - a.x.length)
    .at(0);
  const inferred =
    !named &&
    lessons.find(
      (l) =>
        [l.course, l.title].some((x) => x.length >= 3 && q.includes(x.slice(0, 3))) ||
        l.terms.some(({ term }) => term.length >= 2 && q.toLowerCase().includes(term.toLowerCase())),
    );
  const same = /同样|这门|这节|它的|接着|那门|同一|再来|换一|^那|呢[？?]?$/.test(q);
  const subject = named
    ? named.l.course === named.x
      ? { course: named.x }
      : { lesson: named.l.id }
    : inferred
      ? { lesson: inferred.id }
      : same
        ? { lesson: previous?.lesson, course: previous?.course }
        : {};
  let period = periods.find((p) => q.includes(p));
  if (!period && /这周|本星期/.test(q)) period = '本周';
  if (!period && /接下来|未来|最近几天/.test(q)) period = '未来七天';
  if (!period && /明早|明晚/.test(q)) period = '明天';
  let panels = modules.filter((k) => intents[k].test(q));
  const create = /添加|新增|新建|帮我记|记一条|创建|登记|帮我安排/.test(q);
  // Looking up a classroom photo is local. Don't ask the tutor to
  // retrieve a stored image, or submit the note to an external model.
  const photo = /板书|黑板照|上课拍|拍的(?:图|投影|黑板)|拍下的投影|照片/.test(q);
  const followPhoto =
    previous?.photos &&
    !photo &&
    period &&
    !panels.length &&
    /^(?:那|换成)?(?:前天|昨天|今天|上周|这周|本周|本星期|明天|后天|下周)(?:的)?(?:呢|也看看)?[?？]?$/.test(
      q,
    );
  if ((photo && !create && !/原理|解释|为什么|怎么解|讲解|帮我做/.test(q)) || followPhoto)
    return {
      panels: ['classes'],
      photos: true,
      period,
      ...(followPhoto
        ? { lesson: previous.lesson, course: previous.course, phrase: previous.phrase }
        : { ...subject, phrase: term?.value }),
    };
  if (
    /(为什么|怎么|解释|如何|讲解|解答|原理|区别)/.test(q) &&
    /作业题|第.{1,4}题|这[道个]题|这页|这段|这句话/.test(q) &&
    !create
  )
    panels = [];
  if (!panels.includes('agenda') && period && /有.*课|上什么|第几节|去哪上/.test(q)) panels.unshift('agenda');
  if (
    !panels.length &&
    period &&
    previous?.panels.some((p) => p === 'agenda' || p === 'homework') &&
    q.length < 10
  )
    panels = previous.panels.filter((k) => k === 'agenda' || k === 'homework');
  if (!panels.length && ((period && /课|做什么|有什么|干什么|^[今明后昨]天[呢？?]*$/.test(q)) || create))
    panels = ['agenda'];
  if (!panels.length && (named || inferred) && /打开|查看|找出|展示/.test(q)) panels = ['classes'];
  if (/日报|今日概览|今天先做什么/.test(q) && !panels.length) panels = modules.slice();
  if (!panels.length && same && previous && !/讲|解释|为什么|怎么|如何|是什么|举例/.test(q))
    panels = previous.panels;
  if (!period && same && previous?.period && panels.some((k) => k === 'agenda' || k === 'homework'))
    period = previous.period;
  const pendingOnly =
    /没交|待交|未交|没完成|待办|还没|未提交/.test(q) ||
    !!(same && previous?.pendingOnly && !intents.homework.test(q));
  return { panels, period, ...subject, create, pendingOnly };
}
export function rangeFor(today: string, p: Period | undefined) {
  if (p === '本周' || p === '下周' || p === '上周') {
    const days = week(shift(today, p === '下周' ? 7 : p === '上周' ? -7 : 0));
    return [days[0], days[6]];
  }
  const day = shift(today, p === '明天' ? 1 : p === '后天' ? 2 : p === '昨天' ? -1 : p === '前天' ? -2 : 0);
  return [day, p === '未来七天' ? shift(day, 6) : day];
}
export const byDeadline = (a: Activity, b: Activity) =>
  Number(!!a.completed) - Number(!!b.completed) || eventEnd(a) - eventEnd(b);
export function storedPhotos(lessons: Lesson[], from?: string, to?: string, phrase?: string) {
  return lessons
    .flatMap((l) =>
      l.notes
        .filter((n) => isClassPhoto(n) && (!from || n.created >= from) && (!to || n.created <= to))
        .map((n) => ({ l, n, hit: phrase ? photoHit(n, phrase) : undefined }))
        .filter(({ hit }) => !phrase || !!hit),
    )
    .sort((a, b) => b.n.created.localeCompare(a.n.created) || b.n.updated - a.n.updated);
}

export function dataset(w: Workspace, now: number, req?: Request) {
  const day = dayOf(new Date(now));
  const [from, to] = rangeFor(day, req?.period);
  const lessons = w.lessons
    .filter((l) => (!req?.course || l.course === req.course) && (!req?.lesson || l.id === req.lesson))
    .sort((a, b) => b.updated - a.updated);
  const selected = lessons.find((l) => l.id === w.active) ?? lessons[0];
  const ids = new Set(lessons.map((l) => l.id));
  const events = w.events.filter(
    (e) =>
      !(req?.course || req?.lesson) ||
      (!!e.lesson && ids.has(e.lesson)) ||
      (!!req.course && e.course === req.course),
  );
  const assigned = events.filter((e) => e.kind === '作业');
  const homework = assigned
    .filter((e) => {
      const date = e.endDate || e.date;
      if (req?.pendingOnly && e.completed) return false;
      if (req?.period) return date >= from && date <= to;
      return !e.completed || date === day;
    })
    .sort(byDeadline);
  const agenda =
    from === to
      ? onDay(events, from)
      : events
          .filter((e) => e.date <= to && eventEnd(e) > +new Date(from + 'T00:00:00'))
          .sort((a, b) => eventStart(a) - eventStart(b));
  const next = agenda.find((e) => !e.completed && eventEnd(e) > now);
  const deck = defaultDeck(w.lessons);
  const due = dueCards(lessons, day, deck);
  const days = records({ ...w, lessons }, day, 7);
  const answers = days.flatMap((d) => d.attempts).sort((a, b) => b.a.answerAt - a.a.answerAt);
  const objective = answers.filter((x) => !x.a.self);
  const independent = objective.filter((x) => passed(x.a));
  const latest = new Set<string>();
  const recent = objective.filter(({ a }) => {
    if (latest.has(a.card)) return false;
    latest.add(a.card);
    return true;
  });
  const weak = recent.filter(({ a }) => !passed(a));
  const strong = recent.filter(({ a }) => passed(a));
  const focus = weak
    .map(({ l, a }) => ({ l, c: l.cards.find((c) => c.id === a.card && !c.archived) }))
    .find((x) => x.c);
  const first = due.find((x) => isObjective(x.c)) || due[0];
  const topic = focus?.l ?? first?.l ?? selected;
  const pending = homework.filter((e) => !e.completed);
  const near = pending.filter((e) => !e.sample && eventEnd(e) - now <= 24 * 60 * 60 * 1000);
  const urgent = near.find((e) => eventEnd(e) > now) ?? near.at(-1);

  return {
    day,
    from,
    to,
    agenda,
    homework,
    pending,
    urgent,
    next,
    lessons,
    photos: req?.photos
      ? storedPhotos(lessons, req.period ? from : undefined, req.period ? to : undefined, req.phrase)
      : undefined,
    selected,
    topic,
    due,
    focus,
    deck,
    days,
    answers,
    independent,
    objective,
    weak,
    strong,
    assisted: answers.filter((x) => support(x.a)).length,
  };
}
export type Daily = ReturnType<typeof dataset>;
export function priority(d: Daily, now: number) {
  const actual = d.agenda.find((e) => !e.sample && !e.completed && eventEnd(e) > now);
  const imminent = actual && eventStart(actual) <= now + 3600000 ? actual : undefined;
  const event = d.urgent ?? imminent;
  if (event) {
    const due = event.endDate || event.date;
    return {
      key: d.urgent ? 'homework' : 'agenda',
      title: event.title,
      why: d.urgent
        ? (eventEnd(event) < now ? '已过截止时间 · ' : '待交作业 · ') + dateLabel(due) + ' ' + event.end
        : (eventStart(event) <= now ? '正在进行' : '即将开始') + ' · ' + event.time + ' ' + event.location,
      event,
    } as const;
  }
  if (d.focus?.c)
    return {
      key: 'review',
      title: d.focus.c.question,
      why:
        (d.focus.c.sample ? '示例卡 · ' : '') + '上次未独立答对 · ' + (d.focus.l.course || d.focus.l.title),
      card: d.focus.c,
      lesson: d.focus.l,
    } as const;
  if (d.due.length && d.deck === '我的卡')
    return {
      key: 'review',
      title: '今天有 ' + d.due.length + ' 张卡要复习',
      why: '从「' + d.due[0].c.question + '」开始',
      card: d.due[0].c,
      lesson: d.due[0].l,
    } as const;
  if (actual)
    return {
      key: 'agenda',
      title: actual.title,
      why: '下一项 · ' + actual.time + ' ' + actual.location,
      event: actual,
    } as const;
  if (d.pending.length)
    return {
      key: 'homework',
      title: d.pending[0].title,
      why: '作业截止 · ' + dateLabel(d.pending[0].endDate || d.pending[0].date) + ' ' + d.pending[0].end,
      event: d.pending[0],
    } as const;
  if (d.selected) {
    const l = d.selected,
      slide = l.slides[l.page];
    return {
      key: 'classes',
      title: slide.title.trim() || l.title,
      why: (l.sample ? '示例课 · ' : '') + (l.course || l.title) + ' · 第 ' + (l.page + 1) + ' 页',
      lesson: l,
    } as const;
  }
  return { key: 'classes', title: '今天想学什么？', why: '导入课件，或先记下这周的课表。' } as const;
}
