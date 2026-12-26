import { type Example, readExample, conditional } from '../conditional/frequencies.ts';
import {
  direction,
  pageRequest,
  percentage,
  reversed,
  selection,
  type Direction,
} from '../conditional/direction.ts';
import { citation } from '../intelligence/search/passages.ts';
import type { GuideInput, Request } from './ask.ts';

function explain(x: Example, d: Direction, q: Request) {
  const { first, second, unit, actor, event } = x;
  const r = selection(x, d),
    swap = selection(x, reversed(d));
  const { given, goal, both, extra, total, column } = r;
  const brief = q.depth === '简短',
    detail = q.depth === '详细';
  if (q.hint || q.style === '启发') {
    const firstStep = '把题目读成「已经知道＿＿，想求＿＿」。交换这两处，哪些记录还会留下？';
    if (brief) return firstStep;
    return [
      firstStep,
      '把「' +
        first.name +
        '」和「' +
        second.name +
        '」写成两行。每行再按是否' +
        event +
        '分成两格。先用已知条件圈出一整行或一整列。',
      detail && '圈内哪一格还符合目标？如果先按目标圈，回答的会是同一个问题吗？',
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  const rate = percentage(both, total);
  const fraction = both + '/' + (d.givenGroup ? total : '(' + both + '+' + extra + ')') + ' ' + rate;
  const answer = '其中有 ' + both + ' ' + unit + '符合「' + goal + '」，所以是 **' + fraction + '**。';
  const other = both + '/' + swap.total + ' ' + percentage(both, swap.total);
  const equal =
    '已知「' + swap.given + '」时也有 ' + swap.total + ' ' + unit + '。两组大小恰好相等，但不是同一组记录。';
  const reverse =
    total === swap.total
      ? equal
      : '**反过来**，已知「' +
        swap.given +
        '」时，分母才是 ' +
        swap.total +
        ' ' +
        unit +
        '。这时求的是「' +
        swap.goal +
        '」的概率：' +
        other +
        '。';
  const group = d.givenGroup
    ? first.name + '共 ' + total + ' ' + unit + '，不论是否' + event + '都要算进分母'
    : first.name +
      '有 ' +
      both +
      ' ' +
      unit +
      column +
      '，' +
      second.name +
      '也有 ' +
      extra +
      ' ' +
      unit +
      column +
      '，共 ' +
      total +
      ' ' +
      unit;
  const why = d.givenGroup
    ? second.name + '的记录即使符合「' + goal + '」，也不符合已知条件「' + given + '」，不能算进分母。'
    : second.name +
      '的这 ' +
      extra +
      ' ' +
      unit +
      '也符合「' +
      given +
      '」，所以要进分母；它们不符合「' +
      goal +
      '」，所以不进分子。';
  const complement =
    d.absent &&
    [
      '先在各组里减去「' + actor + event + '」的记录：',
      first.name +
        ' ' +
        first.total +
        ' − ' +
        first.hits +
        ' = ' +
        both +
        ' ' +
        unit +
        '，' +
        second.name +
        ' ' +
        second.total +
        ' − ' +
        second.hits +
        ' = ' +
        extra +
        ' ' +
        unit +
        '。',
    ].join('');
  const lens =
    q.level === '入门'
      ? '分母看已经知道什么，分子看其中有多少还符合目标。'
      : q.level === '进阶'
        ? '已知条件限定样本范围，再从中找出与目标相交的那一部分。'
        : '若记已知事件为 $C$、目标为 $T$，则 $P(T\\mid C)=P(T\\cap C)/P(C)$，前提是 $P(C)>0$。';
  const focus = '已知「' + given + '」，求「' + goal + '」';
  const lead = {
    类比: '把每条记录当成一张卡，只留下标有「' + given + '」的卡。',
    案例: extra
      ? '看一条「' + second.name + '、' + column + '」的记录。它算进分母吗？'
      : '「' + second.name + '」中有几条记录符合「' + given + '」？',
    推导: '$' + r.formula + '$：' + focus + '。',
  }[q.style];
  if (brief) {
    const contrast =
      total === swap.total
        ? equal
        : '已知「' + swap.given + '」才用 ' + swap.total + ' ' + unit + '作分母：' + other + '。';
    return [
      lead,
      complement,
      (q.style === '案例' && extra ? (d.givenGroup ? '不算。' : '算。') : '') + group + '。' + answer,
      contrast,
    ]
      .filter(Boolean)
      .join('\n');
  }
  const lines: (string | false)[] = [];
  if (q.style === '类比') {
    lines.push(lead + '**分母就是留下的卡片数。**', complement, group + '。' + answer, why);
  } else if (q.style === '案例') {
    lines.push(
      lead,
      complement,
      extra ? (d.givenGroup ? '不算。' : '算。') + why : '没有符合条件的记录。',
      '把两组数清楚：' + group + '。' + answer,
    );
  } else {
    const denominator = d.givenGroup ? String(total) : both + '+' + extra;
    const middle = denominator === String(total) ? '' : '=\\frac{' + both + '}{' + total + '}';
    lines.push(
      lead + '竖线右边给出已知条件。',
      complement,
      '**定分母**　' + group + '。',
      '**取分子**　同时符合两个条件的有 ' + both + ' ' + unit + '。',
      '$$' +
        r.formula +
        '=\\frac{' +
        both +
        '}{' +
        denominator +
        '}' +
        middle +
        rate.replace('≈', '\\approx ').replace('%', '\\%') +
        '$$',
      detail && why,
    );
  }
  lines.push(reverse + (detail ? '' : q.level !== '入门' ? lens : ''));
  if (detail)
    lines.push(
      lens + '两次的分子都是同一批 ' + both + ' ' + unit + '记录。',
      '**自测**　遮住算式，只看题干。把「' + given + '」和「' + goal + '」换个位置时，哪一组记录要移出分母？',
    );
  return lines
    .filter(Boolean)
    .join('\n\n')
    .replace(/\n\n(?=\$\$)|(?<=\$\$)\n\n/g, '\n');
}

export function conditionalReply(input: GuideInput, q: Request) {
  if ((q.wanted && q.wanted !== '课件') || input.material || q.counter || q.step) return;
  const { lesson, page, question } = input;
  const pages = new Set([
    page,
    ...input.refs
      .slice(0, 8)
      .filter(
        (s) =>
          s.lesson === lesson.id &&
          s.kind === '课件' &&
          s.quote &&
          lesson.slides[s.page]?.text.includes(s.quote),
      )
      .map((s) => s.page),
  ]);
  const current = pageRequest(question, lesson.slides[page].title);
  const candidates = [];
  let uncertain = false;
  for (const index of pages) {
    if (index !== page && (current || /这页|本页/.test(question))) continue;
    const slide = lesson.slides[index];
    if (!conditional.test(slide.text)) continue;
    const x = readExample(lesson.slides, index);
    if (!x) {
      if (/(?:分母|概率|P\s*[(（])/.test(question) && /[=＝]\s*[0-9０-９]/.test(slide.text)) uncertain = true;
      continue;
    }
    const d = direction(x, current ? '分母为什么变？' : question, input.context);
    if (!d) continue;
    if (d === 'uncertain') uncertain = true;
    else candidates.push({ x, d });
  }
  if (candidates.length !== 1) {
    if (!uncertain && !candidates.length) return;
    return {
      mode: '资料不足' as const,
      refs: [],
      answer:
        '还不能把这道题唯一对应到课件中的两组记录。请核对已知条件、统计对象和两组计数，再检查两个方向的算式是否一致。',
    };
  }
  const { x, d } = candidates[0];
  const refs = [x.records, x.method, x.population, x.formulas]
    .filter((s) => !!s)
    .map((s) => {
      const { text, title } = lesson.slides[s.page];
      const ref = citation({ lesson, page: s.page, title, text }, s.quote);
      return q.hint ? { ...ref, label: '课件 · P' + (s.page + 1), quote: '' } : ref;
    });
  return { mode: '条件推演' as const, answer: explain(x, d, q), refs };
}
