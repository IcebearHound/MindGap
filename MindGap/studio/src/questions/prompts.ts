/** Prompts are separate from their evidence. In particular, cleanup for
 * recognition is NEVER applied to the quote that the user will verify. */
export type Prompt = {
  kind: '原文回忆' | '条件辨析' | '迁移练习';
  question: string;
  answer: string;
  hint: string;
  options?: string[];
  key?: number;
};
export type Draft = Prompt & { topic: string; quality: number };

export function normalized(text: string) {
  return text
    .replace(/\s+/gu, ' ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\x60([^\x60]+)\x60/g, '$1')
    .replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu, '')
    .trim()
    .replace(/[。.]$/u, '');
}

// A quiz answer or counterexample can be grammatical and still be wrong.
const disputed =
  /错误(?:的|示例|说法|选项|判断)|误区|错误[:：]|反例|判断题|(?:以下|下列|下面)(?:哪|说法|描述)|选择题|[（(【](?:错误|错|×)[)）】]|[×✘✗]\s*$|^\s*[A-D][.、)）]\s*/mu;
const noise =
  /[?？!！…�□]|\.{2,}|_{2,}|[\u0000-\u0008]|https?:|www\.|待核|听不清|待补|图中|所示|此处|如上|如前|下页|如图|上图|下图|上表|下表|下列|以下|容易误以为|错误示例|反例|习题|选项|答案|作业|考试时间|同学们|大家看|我们来看|就是说|是不是|对不对|是不是说|如何|为什么|什么是|多少|怎么样|是否|请问|请看|这个|那个|我觉得|可能是|也许|好像|[\uE000-\uF8FF]/i;
const unfinished =
  /[，,、：:；;……~～=+\-*/→]$|(?:的|及其|以及|或者|而且|可以|包括|例如|比如|其中|用于|称为|定义为|之一是|是指|需要|表示|因此|因为|根据|通过|具有|(?<![之总求的])和|与|或|在|从|把|将|被|为|是|使|若|吗|呢|指的是)$/u;
const generic =
  /^(?:该|此|这|那|它|他|她|其|我|你|所以|那么|假设|考虑|关于|例如|因为|如果|只有|若|然后|当然|什么|怎么|第[一二三四五六七八九十0-9]|今天|明天|后天|昨天|今晚|下周|本周|本月|这里|我们|大家|老师|课程|本章|本节|本页|本课|本题|本文|接下来|注意|关键在|所谓的|请|步骤|图[0-9]|表[0-9])|^(?:定义|示例|思考|题目|问题|介绍|小结|知识点|总结|复习|重点|作用|说明|结论|原理|公式|概念|特点|意义|要求|例子|原因|方法|数据|结果|实验|条件|证明|时间|日期|页码|序号|编号|学号|姓名|标题|目录|课后|解答|目标|备注)$/u;

function balanced(text: string) {
  const pairs = ['()', '（）', '[]', '【】', '“”', '「」', '{}'];
  return (
    pairs.every((pair) => text.split(pair[0]).length === text.split(pair[1]).length) &&
    text.split('$').length % 2 === 1
  );
}

export function usable(text: string) {
  return (
    (text.length >= 5 || /^(?:后进先出|先进后出|先进先出|lifo|fifo|u=ir|u=ri)$/i.test(text)) &&
    text.length <= 180 &&
    !disputed.test(text) &&
    !noise.test(text) &&
    !/^(?:(?:栈|堆栈)(?!.*队列).{0,24}(?:先进先出|fifo)|队列(?!.*栈).{0,24}(?:后进先出|lifo))/iu.test(text) &&
    !/(?:[，,]则|则应|则当)$/u.test(text) &&
    !unfinished.test(text) &&
    !/([^\d])\1{3}|(?:^|[，,])\s*(?:嗯|呃|啊)|^(?:注|例题|例子|小结|举例|错误|注意|答案|提示|反例)[：:]/u.test(
      text,
    ) &&
    /[\p{Script=Han}A-Za-z]/u.test(text) &&
    balanced(text)
  );
}
export function label(text: string) {
  return (
    text.length <= 32 &&
    (text.length >= 2 || /^[栈树图域表堆边点力功熵场环集根弧角]$/.test(text)) &&
    /[\p{Script=Han}A-Za-z]/u.test(text) &&
    !generic.test(text) &&
    !noise.test(text) &&
    !/[，,；;：:。=<>]|(?:不|并非|也|才|还|只是|都|就是|则|因此|并|通常|可以|应该|必须|一定|往往|和|与|或|而|的|了|时|中|下)$/u.test(
      text,
    ) &&
    balanced(text)
  );
}

// A physical line break can be a new bullet or a different column. Never join
// lines, different cues or separate pages in order to invent a complete thought.
export function* sentences(text: string) {
  if (disputed.test(text)) return;
  for (const line of text.matchAll(/[^\r\n]+/gu)) {
    const s = line[0];
    const next = text.slice(line.index + s.length, line.index + s.length + 24);
    const continued =
      /^[\r\n\s]+(?:的|与|和|而|但|或|且|并且|以及|及其|原则|规则|方法|结构|特点|线性表|数据结构)/u.test(
        next,
      );
    let offset = 0;
    for (const stop of s.matchAll(/[。！？!?]+|(?<!\.)\.+(?=\s|$)|$/gu)) {
      const end = stop.index + stop[0].length;
      const part = s
        .slice(offset, end)
        .trim()
        .replace(/^(?:(?:[•●◆■▪►➤]|[-*#]+\s)|(?:\d{1,2}[、.]\s+))\s*/u, '');
      offset = end;
      if ((!stop[0] && continued) || part.length < 5 || part.length > 180) continue;
      const body = normalized(part);
      if (usable(body)) yield { quote: part, body, closed: /[。.]$/u.test(part) };
    }
  }
}

const measurement =
  /^(.{2,42}?)(保持在|应在|等于|为|约为|应为|是|达到|不超过|不能超过|不得低于|不低于|不少于|至少为|至少|大于|小于|高于|低于|[=≥≤:：])\s*([+−-]?\d{1,8}(?:\.\d{1,6})?(?:(?:\s*[×x]\s*10\^|[eE])[+−-]?\d{1,2})?(?:\s*(?:–|至|~|～|-)\s*[+−-]?\d{1,8}(?:\.\d{1,6})?)?\s*(?:%|％|‰|°|℃|°C|毫秒|微秒|秒|分钟|小时|千米|公里|米|厘米|毫米|微米|纳米|千克|克|毫升|升|吉字节|千字节|字节|比特|位|赫兹|千赫兹|兆赫兹|伏特|瓦特|安培|牛顿|焦耳|帕斯卡|米\/秒|米每秒|[kmcμµn]?m(?:[²³]|\/s[²2]?)?|km\/h|[munμµ]?s|min|kg|[μm]?g|[mμ]?L|[KMGk]?i?[Bb](?:\/s|ps)?|bit|[kMG]?Hz|[mkM]?[AVW]|[kM]?Pa|kWh|[kM]?J|[kM]?Ω|N|dB|fps))$/u;

function quantity(body: string): Draft | undefined {
  const m = measurement.exec(body);
  if (!m) return;
  const [, subject, , value] = m;
  const context = subject.trim();
  const metric = context.replace(/^[^，,]{1,18}(?:时|中|下)[，,]\s*/, '');
  if (
    !label(metric) ||
    /时长|学分|页数|完成率|得分|座位|截止|课时|作业|第几|作答|姓名|电话|人数|学费|学号/.test(context)
  )
    return;
  const prompt = body.slice(0, -value.length).trimEnd();
  return {
    kind: '原文回忆',
    topic: '量:' + context,
    quality: 6,
    question: '补全数值和单位：' + prompt + ' ＿＿。',
    answer: value,
    hint: '先确定要填写的物理量或指标，再检查单位、量级和小数点。',
  };
}

function condition(body: string, quote: string): Draft | undefined {
  // Ask in the direction actually stated. In particular, “only if” does
  // not entail that satisfying that condition is enough.
  let m = /^只有(?:当)?(.{2,52}?)(?:时)?[，,]\s*(.{0,24}?才.{2,75})$/.exec(body);
  if (m) {
    return {
      kind: '条件辨析',
      topic: '必要:' + m[2],
      quality: 8,
      question: '补全原文的必要条件：只有＿＿，' + m[2] + '。',
      answer: quote,
      hint: '找出缺少它就不行的前提。先不要判断这个前提是否已经足够。',
    };
  }
  m = /^(.{2,32})的(前提|必要条件|充分条件|充要条件)是(.{3,72})$/.exec(body);
  if (m && label(m[1].trim()))
    return {
      kind: '条件辨析',
      topic: '前提:' + m[1],
      quality: 8,
      question: '原文给出的“' + m[1] + '”的' + m[2] + '是什么？',
      answer: quote,
      hint: '按原文里的条件类型回答。必要和充分是两个方向，不要交换。',
    };
  m =
    /^(若|如果|只要|当且仅当|当)(.{2,55}?)[，,]\s*(?:则|那么|就)(.{3,82})$/.exec(body) ??
    /^(若|如果|只要|当且仅当|当|(?=[^，,]{3,55}时[，,]))([^，,]{2,55}?)[，,]\s*([^，,]{3,82})$/.exec(body);
  if (
    !m ||
    /(?:否则|除非|反之)|^(?:它|这|该|此|他|因此|上述|你|我)/.test(m[2]) ||
    /^(?:且|并且|或)|(?:以下|参见|如下|如前|另见|否则|可见|除非|再说|接着|继续看|要注意|请|我们)/.test(m[3])
  )
    return;
  return {
    kind: '条件辨析',
    topic: '条件:' + m[2],
    quality: 7,
    question: '“' + m[1] + m[2] + '，……” 按原文，接下来能得出什么结论？',
    answer: quote,
    hint: '保留原文的限定词，只说在给定条件下能推出的结论。',
  };
}

function compare(body: string, quote: string): Draft | undefined {
  const halves = body.split(/\s*[，,；;]\s*/u);
  if (halves.length !== 2) return;
  const halvesParsed = halves.map((part) =>
    /^(.{1,26}?)(?:则)?(遵循|采用|适用于|用于|要求|允许|保留|表示|统计|跳过|忽略|按|负责|处理|属于|使用|具有|是|为|指)(.{2,72})$/u.exec(
      part.replace(/^而\s*/, ''),
    ),
  );
  const [a, b] = halvesParsed;
  if (!a || !b) return;
  const first = a[1].trim(),
    second = b[1].trim();
  if (!label(first) || !label(second) || first === second || a[3] === b[3]) return;
  if (a[2] !== b[2] && !/^(?:而|[^，,]{1,26}则)/.test(halves[1]) && !/^COUNT\(/i.test(first)) return;
  return {
    kind: '条件辨析',
    topic: '比较:' + first + '|' + second,
    quality: 8,
    question: '对照“' + first + '”和“' + second + '”，原文分别强调了什么区别？',
    answer: quote,
    hint: '沿着同一个角度，分别说出两者的特点，别只解释其中一个。',
  };
}

function definition(body: string, quote: string, closed: boolean, term?: string): Draft | undefined {
  let title = term;
  if (!title) {
    const reverse = /^(?:把|将)(.{6,90}?)(?:称为|叫作|叫做)(.{1,26})$/.exec(body);
    const m =
      /^(.{1,30}?)(是指|指的是|定义为|就是|是|[:：]|\s+(?:is defined as|refers to|is an?)\s+)(.{5,128})$/iu.exec(
        body,
      ) ?? /^(.{1,30}?)(指)(?!针|数|标|令|南|向|定|代)(.{5,128})$/iu.exec(body);
    if (reverse) title = reverse[2].trim();
    else if (m) {
      title = m[1].trim();
      const meaning = m[3].trim();
      if (
        !label(title) ||
        meaning.length < 5 ||
        /^(?:[+−\d-]|否|因为|否定|什么|怎么|哪|很|非常|一个例|不是|第\d|一样|正确|错误|这个|上面|这|它|指的是)/.test(
          meaning,
        )
      )
        return;
      if (
        /[:：]/.test(m[2]) &&
        !/^(?:指|是|用于|用来|由|一种|一类|一个|将|把|在|描述|表示)|的[\p{Script=Han}]{1,9}$/u.test(meaning)
      )
        return;
      // An unpunctuated slide bullet needs a concrete definition ending.
      if (
        !closed &&
        !/(?:的[\p{Script=Han}]{1,9}|方法|过程|算法|技术|规则|方式|协议|关系|集合|单位|属性|特性|功能|状态|形式|指标|现象|结构|系统|操作|对象|原理|数据类型)$/u.test(
          meaning,
        )
      )
        return;
      if (/(?:的前提|的条件|的必要条件|的充分条件|的充要条件)$/.test(title)) return;
      if (
        m[2] === '是' &&
        !/^(?:一|指|由|用|按|能|在|对|把|将|为)|的[\p{Script=Han}]{1,9}$|性$|原理$|过程$|现象$/u.test(meaning)
      )
        return;
    }
  }
  if (!title || !label(title) || body === title || /^第[一二三四五六七八九十\d]+[章节]/.test(body)) return;
  return {
    kind: '原文回忆',
    topic: '定义:' + title,
    quality: term ? 7 : 5,
    question: '什么是「' + title + '」？',
    answer: quote,
    hint: '先说它描述的对象，再补上能与相近概念区分开的限定词。',
  };
}

export function review(body: string, quote: string, closed: boolean, term?: string) {
  if (term) return definition(body, quote, closed, term);
  return quantity(body) ?? condition(body, quote) ?? compare(body, quote) ?? definition(body, quote, closed);
}
