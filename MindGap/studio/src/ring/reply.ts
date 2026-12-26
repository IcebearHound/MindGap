import { ask, type GuideInput, type Guide, type Request } from '../grounding/ask.ts';
import { readExample, type Example } from './read.ts';
import { next, occupied, status, type Ring, type Step } from './queue.ts';

const pointers = ({ front, rear }: Ring) => 'front = ' + front + '，rear = ' + rear;
const lines = (...parts: (string | false)[]) => parts.filter(Boolean).join('\n\n');

function hints(x: Example, q: Request) {
  const prompts =
    x.kind === 'judge'
      ? [
          x.corrected
            ? '把题面和口头更正分成两行。哪些数该沿用，哪些该替换？'
            : '先把题面的两个指针抄到同一行。',
          '先比较两个指针，再在草稿上把 rear 试着往前移一格，碰到末端就绕回开头。',
          '试走前和试走后，哪一次和 front 重合？如果都不重合，又意味着什么？',
        ]
      : x.steps.length
        ? [
            '每做一步，只圈出这一步要移动的那个指针。',
            '按演示顺序列表。每行先填读或写的格子，再填操作后的两个指针。',
            '停在题目问的那一步。看下一项和取走下一项，哪种操作才会移动 front？',
          ]
        : [
            '从 front 指向的格子开始，沿下标的前进方向一个个圈。',
            '遇到末尾就绕回开头。想一想，rear 指向的格子里已经有队员了吗？',
            '把圈出的下标连起来，再数一遍。这个顺序和从小到大排序一样吗？',
          ];
  return prompts.slice(0, q.depth === '简短' ? 1 : q.depth === '标准' ? 2 : 3).join('\n\n');
}

function lengthCheck(r: Ring, q: Request) {
  const { front, rear, size } = r;
  const count = occupied(r).length;
  if (q.level === '入门' && q.style !== '推导')
    return (
      '从 front 开始数，数到 rear 之前，共 ' +
      count +
      ' 格；再加 ' +
      (size - count) +
      ' 个空格，正好 ' +
      size +
      ' 格。'
    );
  return (
    '用长度复核：$(' +
    rear +
    '-' +
    front +
    '+' +
    size +
    ') \\bmod ' +
    size +
    '=' +
    count +
    '$，最多能放 ' +
    (size - 1) +
    ' 项。'
  );
}

function judgement(x: Example & { kind: 'judge' }, q: Request) {
  const { state, original, corrected } = x;
  const { size, front, rear } = state;
  const value = next(rear, size);
  const lead =
    (corrected ? '更正后，' : '题面给出 ') + '**' + pointers(state) + '**，判为**' + status(state) + '**。';
  const source = corrected && '课件原值是 ' + pointers(original) + '。';
  const brief = q.depth === '简短';
  const picture =
    q.style === '类比' ? '把下标围成一圈，' : q.style === '案例' ? '先盯住 ' + rear + ' 号格，' : '';
  const check =
    front === rear
      ? '两个指针已经重合，队列里没有元素。'
      : lines(
          !brief && picture + '两个指针不重合，先排除队空。',
          '试算 rear 的下一格：$(' +
            rear +
            '+1) \\bmod ' +
            size +
            '=' +
            value +
            '$，' +
            (value === front ? '正好碰到 front。留一格的约定下，不能再写入。' : '还没碰到 front，仍可入队。'),
        );
  return lines(
    lead,
    (source || '') + check,
    q.depth === '详细' && lengthCheck(state, q) + '试算不会真的移动 rear。',
  );
}

function describe(step: Step, i: number, q: Request) {
  const { op, slot, name, after } = step;
  const add = op === '入队';
  const label = /[a-z0-9]$/i.test(name) ? name + ' ' : name;
  const action = add ? label + '写入 ' + slot + ' 号格' : label + '从 ' + slot + ' 号格离开';
  const end = add ? after.rear : after.front;
  const moved = (add ? 'rear' : 'front') + ' 从 ' + slot + ' 移到 ' + end;
  const math = q.style === '推导' || (q.level !== '入门' && q.depth === '详细');
  const why = math
    ? '，$(' + slot + '+1) \\bmod ' + after.size + '=' + end + '$'
    : end === 0
      ? '，绕回开头'
      : '';
  return '第 ' + (i + 1) + ' 步 · ' + op + '：' + action + '，' + moved + why + '。';
}

function explain(x: Example & { kind: 'board' }, q: Request, question: string) {
  const { initial, steps, state } = x;
  const { items } = steps.at(-1)?.after ?? initial;
  const people = /人|排队|叫号|叫谁|轮到|谁|同学|下一位/.test(question);
  const slots = items.map(({ slot }) => slot).join(' → ');
  const names = items.map(({ name }) => name).join(' → ');
  const count = items.length + (people ? ' 人' : ' 个元素');
  const check = /队满|队空|状态|空满/.test(question) ? '当前' + status(state) + '。' : '';
  const brief = q.depth === '简短';
  const detail = q.depth === '详细';
  const lens =
    q.style === '类比'
      ? '把格子围成一圈，从 front 开始，走到 rear 就停。'
      : q.style === '案例'
        ? '从 ' + initial.front + ' 号格的' + initial.items[0].name + '开始，按队头到队尾的方向看。'
        : '从 front 起，每步加一，对 ' + initial.size + ' 取余，直到 rear。';
  if (!steps.length) {
    const lead =
      '**初始有 ' + count + '**，' + (people ? '叫号' : '出队') + '顺序对应的下标是 **' + slots + '**。';
    return lines(
      lead + check,
      (brief ? '' : lens) +
        names +
        '。' +
        pointers(initial) +
        '。' +
        (brief ? '' : 'rear 指的是下次写入的空格，不算在队里。'),
      detail && lengthCheck(state, q),
    );
  }
  const head = items.length
    ? (people ? '下一位是' : '队头是 ') + '**' + items[0].name + '**（' + items[0].slot + ' 号格）。'
    : '此时队空，没有下一项。';
  const ending =
    items.length && !brief ? '从队头起：' + names + '（' + slots + '）。只看队头，不再出队。' : '';
  return lines(
    head + '**' + pointers(state) + '**。' + check,
    !brief && '起点：' + pointers(initial) + '。' + lens,
    steps.map((s, i) => describe(s, i, q)).join('\n'),
    ending,
    detail && lengthCheck(state, q),
  );
}

export function ringReply(input: GuideInput): (Guide & { mode: '队列推演' }) | undefined {
  if (input.material || !input.lesson.slides[input.page]) return;
  const x = readExample(input.lesson, input.question, input.context, input.page);
  if (!x) return;
  const q = ask(input);
  if (q.wanted || q.counter) return;
  if (q.hint || q.style === '启发') {
    const refs = x.refs.map((r) => ({ ...r, quote: '', label: r.kind + ' · P' + (r.page + 1) }));
    return { mode: '队列推演', refs, answer: hints(x, q) };
  }
  const answer = x.kind === 'judge' ? judgement(x, q) : explain(x, q, input.question);
  return { mode: '队列推演', answer, refs: x.refs };
}
