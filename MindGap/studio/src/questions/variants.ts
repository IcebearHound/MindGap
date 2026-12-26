import type { Draft } from './prompts.ts';
import { sourceRule, type Rule } from './rules.ts';
import { exercise, scenario } from './scenarios.ts';

/** Keep the original first exercise stable: it is persisted in accepted cards. */
function container(stack: boolean, seed: number) {
  const a = 12 + (seed % 23),
    b = a + 7,
    c = b + 15,
    d = c + 11;
  const initial = [a, b, c];
  const order = initial.join('、');
  const pending = [...initial];
  const take = () => (stack ? pending.pop()! : pending.shift()!);
  const first = take();
  pending.push(d);
  const state = pending.join('、');
  const pair = (x: number, y: number) => x + '、' + y;
  const result = pair(take(), take());
  const question = stack
    ? `编辑器的撤销栈最初为空。依次压入操作 ${order}，弹出一次，再压入 ${d}。接下来连续两次弹出的编号依次是什么？`
    : `打印队列最初为空。任务 ${order} 依次入队，取走一项，再让 ${d} 入队。接下来连续取走两项，编号依次是什么？`;
  return exercise(
    stack ? '栈' : '队列',
    seed,
    question,
    result,
    stack ? [pair(b, c), pair(d, c)] : [pair(d, b), pair(a, b)],
    (stack ? '栈按后进先出取元素' : '队列按先进先出取元素') +
      `，第一次取走 ${first}。加入 ${d} 后，` +
      (stack ? '从栈底到栈顶' : '从队首到队尾') +
      `为 ${state}。最后两次应从${stack ? '右' : '左'}侧依次取。`,
    '每次取出后都划掉对应编号。加入新编号后，重新标出取出端。',
  );
}

function count(distinct: boolean, skipsNull: boolean, seed: number) {
  // If the lesson only established distinctness, use a non-null dataset.
  const base = 11 + (seed % 32);
  const ids = Array.from({ length: 3 + (seed % 3) }, (_, i) => String(base + 3 * i));
  const rows = [ids[1], ...ids, ids[0]];
  if (skipsNull) rows.splice(2, 0, 'NULL');
  const nonNull = rows.filter((id) => id !== 'NULL');
  const unique = Array.from(new Set(nonNull));
  const expression = distinct ? 'COUNT(DISTINCT zone_id)' : 'COUNT(zone_id)';
  const result = distinct ? unique.length : nonNull.length;
  const question = `巡检表中，整列 zone_id 依次为 ${rows.join('、')}。对全表计算 ${expression}，结果是多少？`;
  const steps =
    (skipsNull ? `先跳过 NULL，剩下 ${nonNull.length} 个非空值。` : '') +
    (distinct
      ? `合并相同的区域号后，只剩 ${unique.join('、')}。`
      : '没有写 DISTINCT，相同的区域号每出现一次都要计入。');
  return exercise(
    distinct ? '去重计数' : '列计数',
    seed,
    question,
    String(result),
    [String(rows.length), String(distinct ? nonNull.length : unique.length), String(result + 1)],
    steps,
    '先看括号里统计的是哪一列，再看相同的区域号是否合并。',
  );
}

function rate(seed: number) {
  const start = 1 + (seed % 4),
    end = start + 3 + (seed % 5);
  const before = 80 + (seed % 9),
    after = before - (end - start) * (2 + (seed % 5));
  const dt = end - start,
    change = after - before,
    r = change / dt;
  const unit = (v: number) => v + ' L/min';
  return exercise(
    '平均变化率',
    seed,
    `水箱在第 ${start} 分钟有 ${before} L 水，第 ${end} 分钟有 ${after} L 水。此间水量关于时间的平均变化率是多少？`,
    unit(r),
    [unit(-r), unit(change)],
    `水量变化为 ${after} − ${before} = ${change} L，经过 ${end} − ${start} = ${dt} 分钟。用 ${change} 除以 ${dt} 得到 ${r}，负号表示水量净减少。`,
    '两个变化量都按“终点减起点”计算，注意时间从哪一分钟开始。',
  );
}

function binary(seed: number) {
  const base = 10 + (seed % 13);
  const codes = [0, 2, 7, 13, 15, 21, 25, 29, 32, 38, 43]
    .slice(0, 7 + (seed % 3) * 2)
    .map((delta) => base + delta);
  const mid = Math.floor((codes.length - 1) / 2),
    target = codes[mid + 1 + (seed % mid)];
  const right = codes.length - 1;
  return exercise(
    '升序二分',
    seed,
    `书架编号升序排列为 ${codes.join('、')}，下标从 0 开始。用闭区间二分查找 ${target}。第一次检查正中间的元素后，只按这次比较排除不可能的位置，剩下的候选下标范围是？`,
    `[${mid + 1}, ${right}]`,
    [`[${mid}, ${right}]`, `[0, ${mid - 1}]`],
    `中间下标是 ${mid}，对应编号 ${codes[mid]}，小于 ${target}。升序保证它左边的编号也小于目标，所以中点及其左边都可以排除。`,
    '先区分下标与书架编号，再判断已比较过的中点还可能是目标吗？',
  );
}

export function firstDraft(rule: Rule, seed: number): Draft | undefined {
  switch (rule) {
    case 'stack':
    case 'queue':
      return container(rule === 'stack', seed);
    case 'column':
    case 'distinct':
    case 'distinct-nonnull':
      return count(rule !== 'column', rule !== 'distinct-nonnull', seed);
    case 'rate':
      return rate(seed);
    case 'binary':
      return binary(seed);
    default:
      return scenario(rule, seed, 0, seed % 3);
  }
}

export function transfer(body: string, page: number, term?: string) {
  const plan = sourceRule(body, term);
  return plan && firstDraft(plan.rule, plan.length + page * 7);
}
