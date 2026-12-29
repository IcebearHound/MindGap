import { key, type Request } from './ask.ts';
import { measurement } from './measure.ts';

// A matching topic is not an answer to "how much?". Find a value in the
// requested unit, and bind it to the requested property in the same clause.
// If there is no such value, show the gap instead of the nearest number.
export type Need = {
  label: string;
  supports: (text: string) => boolean;
  namedOrder?: true;
  parts?: Need[];
  due?: 'both' | 'day' | 'clock' | 'any';
  boundUnit?: string;
  distance?: { origin: string; unit: string };
};
const number = /(?:[+-]?\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万亿]+(?:点[零一二三四五六七八九]+)?)/;
// In "最多借几本" the classifier is part of the constraint. A classifier
// outside the usual list still requires a real bound in the same clause.
const lowerLimit = /最低|至少|最少|下限|不(?:得|能)?(?:低于|少于|小于)/;
const upperLimit = /最高|最多|至多|上限|不(?:得|能)?(?:超过|高于|多于)/;
const distanceUnit = /^(?:毫米|厘米|米|千米|公里|英寸|英尺|拳|指|掌|臂|步|[mck]?m(?![a-z]))/;
const classifier = /^(?:人次|学分|课时|[本册箱盒卷支瓶辆株朵棵包盆幅枚杯根])/;
// For countable items the classifier can be shared across unrelated
// objects. In “几盒彩笔”, a quantity for “粉笔” doesn't settle the question.
function countedItem(u: string | undefined, suffix: string) {
  if (!u || !/^[本册箱盒卷支瓶辆株朵棵包盆幅枚杯根个份台张件套场组门段项块]$/.test(u)) return;
  const item = /^([\p{Script=Han}]{1,10}?)(?:呢|吗|呀|啊)?[?。]?$/u.exec(suffix.slice(u.length))?.[1];
  if (!item || /^(?:的|才|就|能|要|可|够|为|算|时|和|或|再|还|呢|吗|啊|呀)|是否|怎么|怎样|如何/.test(item))
    return;
  return item;
}

function inPeriod(span?: string) {
  if (!span) return;
  const period = /^(天|日)$/.test(span) ? '[天日]' : /^(周|星期)$/.test(span) ? '(?:周|星期)' : span;
  return new RegExp('(?:每(?:一)?(?:个)?|/|每隔一)' + period);
}
const countMethod =
  /(?:多少|几)[^?。;,]{0,10}(?:怎么|怎样|如何)(?:来)?(?:统计|计算|计数|核算)|(?:怎么|怎样|如何)(?:来)?(?:统计|计算|计数|核算)[^?。;,]{0,25}(?:多少|几)/;
function asksForMethod(q: string) {
  return countMethod.test(q) && !lowerLimit.test(q) && !upperLimit.test(q);
}
const unit =
  /^(?:摄氏度|小时|分钟|毫秒|微秒|天|周|个月|月|年|秒|米|厘米|毫米|千米|公里|千克|公斤|克|毫升|升|元|度|次|个人|个?单词|个?字符|人|位|名|个|份|台|层|组|张|件|页|项|条|门|字节|字|拍|题|圈|套|段|遍|行|块|步|节|分贝|分|像素|帧|赫兹|千赫兹|兆赫兹|(?:[kmgt]?(?:hz|b|w)|[cmk]?m|px|fps|dpi|ppi|db|ms|kg|g|ml)(?![a-z])|°c?|%)/i;
const properties = [
  /间隔|间距|距离|相距|间空|隔开|每隔|隔多|隔为|间的?距离/,
  /边长|宽度|长度|长为|宽为|高为|高度|直径|半径|厚度/,
  /总价|金额|费用|价格|价钱|预算|花费|成本|收费|售价/,
  /时长|时间|用时|耗时|用多久|持续|限时|为期|历时|需要多久/,
  /角度|夹角|倾角|摆角|转角|仰角|旋转/,
  /比例|占比|百分比|百分之|比率|占到/,
  /温度|气温|升温|降温|加热到|冷却到/,
];
const measures: Record<string, RegExp> = {
  位: /^(?:位|名|个人|人)/,
  名: /^(?:位|名|人|个人)/,
  人: /^(?:位|名|人|个人)/,
  个人: /^(?:位|名|人|个人)/,
  度: /^(?:°|度|摄氏度)/,
  摄氏度: /^(?:°c|度|摄氏度)/,
  '%': /^%/,
  单词: /^个?单词/,
  个单词: /^个?单词/,
  字符: /^个?字符/,
  个字符: /^个?字符/,
  字: /^字(?!节|符|母)/,
};
for (const names of [
  '毫米 mm',
  '厘米 cm',
  '千米 公里 km',
  '米 m',
  '千克 公斤 kg',
  '克 g',
  '毫升 ml',
  '毫秒 ms',
  '像素 px',
  '赫兹 hz',
  '千赫兹 khz',
  '兆赫兹 mhz',
  '字节 b',
  '分贝 db',
]) {
  const choices = names.split(' ');
  const pattern = new RegExp('^(?:' + choices.slice(0, -1).join('|') + '|' + choices.at(-1) + '(?![a-z]))');
  for (const choice of choices) measures[choice] = pattern;
}

// An example date, a cue's timestamp or a duration isn't a due date. A
// request for both day and time needs both facts about the same event.
function schedule(q: string): Need | undefined {
  const day =
    /(?:周|星期|礼拜)几|几号|哪(?:几|一)?(?:个星期|一周的?)?(?:号|天|日)|几月几[日号]|具体日期/.test(q);
  const time = /(?<!这|那|有|哪|分|说|列|提)几点(?!建议|要求|原因|注意|区别|问题|体会)|具体时刻/.test(q);
  const handIn = /(?<!社|相|公|立)交(?!流|互|通|叉|替|换|易)|上传|递交|交齐|收齐|收件/.test(q);
  const due = handIn || /截止|期限|最迟|最晚|到期/.test(q);
  if (!day && !time && !(due && /截止|期限|到期|什么时候|何时/.test(q))) return;
  const date =
    /(?:\d{4}[/-])?\d{1,2}[/-]\d{1,2}(?!\d)|[零〇一二三四五六七八九十\d](?:日|号)(?!码|楼|线|牌|表)|(?:周|星期|礼拜)[一二三四五六日天]/;
  const hour =
    /(?:[01]?\d|2[0-3]):[0-5]\d|[一二两三四五六七八九十\d](?:点(?![一二三四五六七八九零\d]+(?:米|秒|克))|时(?:整|前|后|\d+分))/;
  const match = (d: boolean, t: boolean) => (text: string) =>
    key(text)
      .split(/[,;。]/)
      .some((s) => {
        if (
          due &&
          (!/截止|最迟|最晚|到期|(?<!社|公|相|立)交(?!流|互|通|叉|替|换|易)|收齐|上传|期限/.test(s) ||
            /例如|比如|假如|上次|上周|原定|待定|尚未|还没|示例|取消|作废|预计/.test(s) ||
            (handIn && /报名|预约|签到|入场|开会|考试|开课/.test(s) && !/交|上传/.test(s)))
        )
          return false;
        return d || t ? (!d || date.test(s)) && (!t || hour.test(s)) : date.test(s) || hour.test(s);
      });
  const label = due ? '截止' : '具体';
  return {
    label: label + (day && time ? '日期和时刻' : day ? '日期' : time ? '时刻' : '时间'),
    due: due ? (day && time ? 'both' : day ? 'day' : time ? 'clock' : 'any') : undefined,
    supports: match(day, time),
    parts:
      day && time
        ? [
            { label: label + '日期', due: due ? 'day' : undefined, supports: match(true, false) },
            { label: label + '时刻', due: due ? 'clock' : undefined, supports: match(false, true) },
          ]
        : undefined,
  };
}

// A classifier like “个” is not a quantity name. Keep the kind of count
// rather than making a partial subject ("…最高个要求") look like a rule.
function boundLabel(unit: string, lower: boolean, subject?: string) {
  if (unit === '像素' || unit === 'px') return (subject ?? '') + (lower ? '最低' : '最高') + '像素要求';
  const limit = lower ? '下限' : '上限';
  if (/^(?:人|个人|位|名)$/.test(unit)) return '人数' + limit;
  if (/^(?:本|册)$/.test(unit)) return '册数' + limit;
  if (unit === '个') return '数量' + limit;
  if (
    /^(?:份|台|层|组|张|件|页|项|条|门|字|字节|拍|题|圈|套|段|遍|行|块|步|节|帧|次|个?单词|个?字符)$/.test(
      unit,
    )
  )
    return unit.replace(/^个(?=单词|字符)/, '') + '数' + limit;
  return '所问的' + limit + '（' + unit + '）';
}

export function namedAmount(question: string): Need | undefined {
  const q = key(question);
  const when = schedule(q);
  if (when) return when;
  if (
    asksForMethod(q) ||
    /(?:怎么|怎样|如何)(?:看|算|计算|确定|知道|判断|求得|得出)[^?。;]{0,18}多少(?:的|呢|啊)?[?。]?$/.test(q)
  )
    return;
  const lower = lowerLimit.test(q);
  const upper = upperLimit.test(q);
  const constrained = lower || upper;
  const measure = (rest: string, allowClassifier: boolean) =>
    classifier.exec(rest)?.[0] ??
    unit.exec(rest)?.[0] ??
    (constrained && allowClassifier
      ? /^(?!何|个|点|十|百|千|万|呢|吗|啊)\p{Script=Han}/u.exec(rest)?.[0]
      : undefined);
  const m = [
    ...q.matchAll(/多少|百分之几|多久|多长时间|多远|(?<!哪|这|那|第|前|好|多做|再做|多试|再试|有这么)几/g),
  ].find(
    (x) =>
      x[0] !== '几' ||
      measure(q.slice(x.index + 1), true) ||
      (constrained && /^[?。]?$/.test(q.slice(x.index + 1))),
  );
  if (!m) return;
  const suffix = q.slice(m.index + m[0].length);
  const u = m[0] === '百分之几' ? '%' : measure(suffix, m[0] === '几');
  const far = m[0] === '多远';
  // Bind a single-character endpoint but don't treat 是 in 间距是多少
  // as a location. A trailing qualifier belongs to the measurement.
  const before = q.slice(0, m.index).replace(/(?:约为|大约|应该|需要|应为|要|约|是|为)$/, '');
  const origin = /(?:距离|(?<![间相])距|(?<!距)离)([\p{Script=Han}]{1,12})$/u.exec(before)?.[1];
  const bound = lower
    ? /最低|至少|最少|下限|不(?:得|能)?(?:低于|少于|小于)|起步|以上|≥|>=/
    : upper
      ? /最高|最多|至多|上限|不(?:得|能)?(?:超过|高于|多于)|以内|以下|≤|<=/
      : undefined;
  const period = /每(?:一)?(秒钟?|分钟?|小时|天|日|周|星期|个?月|年)[^，,。；;?]{0,9}$/.exec(
    q.slice(0, m.index),
  )?.[1];
  const span = inPeriod(period?.replace('钟', '').replace('个', ''));
  // "每个账号每天" names both an owner and a period. Strip the temporal
  // qualifier before binding the owner so a daily visitor rule can't win.
  const subject = q.replace(
    /每(?:一)?(?:秒钟?|分钟?|小时|天|日|周|星期|个?月|年)|同时|同一时刻|同一时间/g,
    '',
  );
  const named =
    bound &&
    /([\p{Script=Han}]{2,12}?)(?:的)?(?:最低|至少|最少|最高|最多|至多|上限|下限)/u
      .exec(subject)?.[1]
      ?.slice(-2);
  const attached =
    named && !/老师|说过|规定|没有|要求|这个|这次|建议|应该|需要|说$/.test(named) ? named : undefined;
  const item = bound && countedItem(u, suffix);
  const concurrent = !!bound && /同时|同一时刻|同一时间/.test(q);
  const metric = !origin && !far ? measurement(before, suffix, u) : undefined;
  const role = !metric && properties.find((r) => r.test(q));
  const limit = lower ? '下限' : '上限';
  const spanLabel = concurrent ? '同一时间的' : period ? '每' + period + '的' : '';
  const targetLabel =
    item && item.length > 1 && (u === '个' || spanLabel)
      ? item + (item.endsWith('次') ? '' : '数量') + limit
      : undefined;
  const label =
    origin && u
      ? '距「' + origin + '」的直接数值（' + u + '）'
      : metric
        ? metric.name + (bound ? limit : '')
        : bound && u
          ? spanLabel + (targetLabel || boundLabel(u, lower, attached))
          : period && u === '拍'
            ? '每' + period + '的拍数'
            : period
              ? '每' + period + '的具体数量' + (u ? '（' + u + '）' : '')
              : u && ['位', '名', '人', '个人'].includes(u)
                ? '具体人数'
                : u === '度'
                  ? '具体度数'
                  : role === properties[0]
                    ? '具体间距或间隔'
                    : '所问的数值' + (u && u !== '个' ? '（' + u + '）' : '');
  return {
    label,
    distance: !bound && origin && u ? { origin, unit: u } : undefined,
    boundUnit: !origin && bound && u ? u : undefined,
    supports: (text) => {
      const original = key(text);
      if (
        bound &&
        /例如|比如|举例|假如|示例|原定|作废|已取消|假设|上次|曾经|并非|并不是|不再|已废止|已失效|[?？]/.test(
          original,
        )
      )
        return false;
      return original.split(/[,;。]/).some((s) => {
        if (origin && (!s.includes(origin.slice(-2)) || !/距|离|相隔/.test(s))) return false;
        if (bound && (!bound.test(s) || (attached && !s.includes(attached)))) return false;
        if (concurrent && !/同时|同一时刻|同一时间|同一时段|并发|在借|未归还/.test(s)) return false;
        if (!origin && role && !role.test(s)) return false;
        if (span && !span.test(s) && !(period === '秒' && metric?.name === '帧率')) return false;
        if (u === '%' && /百分之[零一二三四五六七八九十百\d]/.test(s)) return true;
        for (const hit of s.matchAll(new RegExp(number.source, 'g'))) {
          const rest = s.slice(hit.index + hit[0].length);
          if (metric && !metric.supports(s, hit.index, rest)) continue;
          if (far && !distanceUnit.test(rest)) continue;
          if (u) {
            const books = item === '书' && u === '本' && /^本(?:图书|$|以内|以下|以上)/.test(rest);
            if (
              item &&
              !books &&
              !s.slice(0, hit.index).includes(item) &&
              !rest.slice(u.length).startsWith(item)
            )
              continue;
            if (measures[u]?.test(rest) ?? rest.startsWith(u)) return true;
          } else if (
            far ||
            /[\d零〇两二三四五六七八九十百千万]/.test(hit[0]) ||
            unit.test(rest) ||
            classifier.test(rest)
          )
            return true;
        }
        return false;
      });
    },
  };
}

// “Which of X and Y has more Z?” needs a comparison *of Z* between those
// two things. Lexical overlap on a shared setting, or even the two names
// together in a sentence about a third thing, is not a comparison.
function namedOrder(question: string): Need | undefined {
  const match =
    /(?:^|[,;:。])(?:请问|对比|比较)?([a-z0-9\p{Script=Han}]{2,16}?)(?:和|跟|与|、)([a-z0-9\p{Script=Han}]{2,16}?),?(?:哪一?[个种项边方]|谁)的?(\p{Script=Han}{2,6}?)(?:更|比较|较|要更|相对)?[多少大小高低长短快慢贵](?:一些|一点|些)?[呢呀]?[?。]?$/u.exec(
      question,
    );
  if (!match) return;
  const [, a, b, property] = match;
  if (a === b || /[和与跟、]/.test(b)) return;
  const axis = [/留白|空白|间距|间隔/, /用时|耗时|时长/, /气温|温度/, /价钱|价格/, /费用|花费/].find(
    (set) => set.exec(property)?.[0] === property,
  );
  // All variable names above contain Han letters and ASCII alphanumerics
  // only. One side may omit a repeated attribute, but not both. An
  // explicit relational verb must separate the non-overlapping names.
  const prop = '(的?(?:' + (axis?.source ?? property) + '))?';
  const verb = '(大于|小于|高于|低于|多于|少于|长于|短于|快于|慢于|等于|[><=]|比)';
  const adjective = '((?:更|还要|还|要)?[高低大小长短多少快慢贵])?';
  const sides = (x: string, y: string) => {
    const middle = '(?:应当|需要|应该|要|应|会)?' + verb + '(?:同一|每一|各)?';
    return new RegExp('^' + x + prop + middle + y + prop + adjective + '!?$', 'u');
  };
  const patterns = [sides(a, b), sides(b, a)];
  return {
    label: '直接比较「' + a + '」和「' + b + '」' + property + '的原句',
    namedOrder: true,
    supports: (s) =>
      key(s)
        .split(/[,;。:]/)
        .some((piece) =>
          patterns.some((pattern) => {
            const result = pattern.exec(piece);
            return !!result && !!(result[1] || result[3]) && (result[2] === '比') === !!result[4];
          }),
        ),
  };
}

export function requirement(question: string, q: Request): Need | undefined {
  const text = key(question);
  // "去哪里查 X 有多少" and "X 有多少，看哪张表" ask for a
  // source; a matching number or a description of X is not sufficient.
  if (
    /(?:去|上|从|到)?哪(?:里|儿|个网站|个平台|个渠道|个地方|个数据库)(?:能|可以|去|找|来)?(?:查|找|获取|查询|下载|搜|了解|看到|获知)|(?:通过|用)什么(?:渠道|网站|平台)(?:查|找|获取|了解|搜)/.test(
      text,
    )
  )
    return {
      label: '可供查询的来源或渠道',
      supports: (s) =>
        /(?:登录|查阅|参阅|查询|检索|下载|获取|访问|可查|网站|网址|官网|公众号|数据库|服务台|图书馆|工作站|咨询|数据来源|发布平台)/.test(
          s,
        ),
    };
  if (
    /(?:看|核对|参照|参考|以|查|依据|对照|找)(?:哪一?(?:份|张|本|个|项|条|种)|什么)[^?。]{0,10}(?:记录|表|单|凭证|清单|资料|报道|文档|文献|文件|报告|数据|为准)/.test(
      text,
    )
  )
    return {
      label: '可核对的记录或依据',
      supports: (s) =>
        /(?:以.{2,40}为准|依据|对照|核对|核查|记录|凭证|清单|数据来源|见表|参考|查阅|查验)/.test(s),
    };
  if (
    /(?:交|发|拿|递|转|送|报|提交)(?:给|到|交给)谁|由谁|请谁|谁来(?:审核|负责|处理|保管|签字|审批)/.test(text)
  )
    return {
      label: '负责接收或处理的人',
      supports: (s) =>
        /交给|给.{1,14}(?:审|读|看|检查|处理|签字|确认)|发给|递给|提交至|送至|转交|负责|由.{1,16}(?:审|签|处理|接收)|联系|接收人|收件人/.test(
          s,
        ),
    };
  if (
    /(?:什么|哪个|哪一?个|哪种|提交到|发送到|寄到).{0,5}(?:邮箱|电子邮件)|邮箱(?:地址)?(?:是|填|写|用|要)/.test(
      text,
    )
  )
    return {
      label: '对应的邮箱地址',
      supports: (s) => /[^\s@]+@[^\s@]+\.[\w-]+|(?:邮箱|收件地址)[是为:：]|发送至.{2,15}邮箱/.test(s),
    };
  if (
    /(?:什么|哪种|哪个|哪款|怎样的|哪些).{0,4}(?:颜色|色号|配色)|(?:配色|颜色|色号)(?:是|怎么|如何|选|用)/.test(
      text,
    )
  )
    return {
      label: '用色的具体要求',
      supports: (s) =>
        /颜色|配色|色彩|色号|色调|[红橙黄绿青蓝紫黑白灰粉棕金银暖冷深浅]色|#[0-9a-f]{6}|rgb\(/i.test(s),
    };
  const recommend =
    /(?:有|有没有|有什么|有无|有什么值得)推荐的?([\p{Script=Han}]{2,12}?)(?:吗|么|呢)?[?。]?$/u.exec(
      text,
    )?.[1];
  if (recommend)
    return {
      label: '对「' + recommend + '」的推荐',
      supports: (s) => s.includes(recommend) && /推荐|建议|首选|优先|可选|可以用/.test(s),
    };
  if (
    /(?:允许|能|可不可以|可以|能不能|准不准|可否)(?:自带|携带|带(?!来|动|给|走|出|领|入公式|着?我(?:们)?(?:一起)?(?:算|做|看|读|学|过|推|理解|分析|复习|练|想|梳理|走一遍|操作)))/.test(
      text,
    )
  )
    return {
      label: '是否允许携带的规定',
      supports: (s) => /携带|带入|带进|带上|自带|禁带|(?:可以|能|不准|允许|不得)带|开卷|闭卷/.test(s),
    };
  if (asksForMethod(text))
    return {
      label: '所问的统计或计算方法',
      supports: (s) =>
        /去重|(?:只?计[算数]?|统计|合并).{0,14}(?:不重复|不同|相同)|相同的?.{0,12}(?:一次|合并)|按.{1,18}(?:统计|计算|计数|汇总)|求和|相加|相减|除以|乘以|计入|只(?:计|算|数)|(?:取|统计).{1,18}(?:总数|行数|个数|次数|人数)|count\s*\(|[=÷×]/i.test(
          s,
        ),
    };
  const value = namedAmount(question) ?? namedOrder(text);
  if (value) return value;
  // Asking for an origin is different from asking which fields to record.
  // A date elsewhere on the page, or a list of timestamps, won't suffice.
  if (
    /(?:从|由)(?:哪[儿里]|哪一?[处刻点]|何处|何时|什么时候)(?:起|开始)?(?:算起?|计时|计数|计算)(?!到)|(?:零点|起算点)(?:是|取|在哪)/.test(
      text,
    )
  )
    return {
      label: '开始计量的起点',
      supports: (s) =>
        /(?:从|由)[^，,。；;]{1,34}(?:起算|算起|起计|计起|开始(?:算|计算|计时|计数)|(?:起点|开头|起始|开始|时刻|头)算)|以.{1,26}为(?:起点|零点|起算点)|(?:零点|起算点)(?:是|在|为)/.test(
          s,
        ),
    };
  // The ordinary rule does not settle ties or prescribe a selection order.
  // An explicit request for a policy needs the qualifying rule, not a
  // worked example that happened to choose one of the possible orders.
  const tie = /(?<!不|非|未|没有|并非)(?:并列|一样|相同|同分|相等|打平|同时到达)|不分先后/;
  if (tie.test(text) && /谁先|哪个先|先[选挑排做处理]|怎么选|怎么排|如何选|谁优先|优先选|怎样排/.test(text))
    return {
      label: '条件相同时的先后规则',
      supports: (s) => tie.test(s) && /先|优先|顺序|选择|任选|随机|再按/.test(s),
    };
  if (/按(?:什么|哪种|怎样的?)顺序(?:选|取|挑|决定)|(?:怎么|如何)决定.{0,12}(?:顺序|先后)/.test(text))
    return {
      label: '在这些选项中决定先后的规则',
      supports: (s) =>
        (!/顺序[选取挑]/.test(text) || /[选取挑]|抽签|随机/.test(s)) &&
        /按.{1,24}(?:选|顺序|序排列|先后)|(?:优先|先后|依次)(?:取|挑|选)|从.{1,9}到.{1,9}(?:选|挑|取)|任选|随机(?:选|取)/.test(
          s,
        ),
    };
  const item =
    /(?:哪一?款|什么型号的?|哪个品牌的?)([\p{Script=Han}]{2,8}?)(?=做|作|当|来|去|拍摄|用于|用来|适合|更|最|能|[?。，,]|$)/u.exec(
      text,
    )?.[1];
  if (item)
    return {
      label: '指定的「' + item + '」' + (/型号/.test(text) ? '型号' : /品牌/.test(text) ? '品牌' : ''),
      supports: (s) =>
        (s.includes(item) || /品牌|型号|牌子|款式/.test(s)) &&
        /指定|[a-z]\d|\d[a-z]|型号[为是：:]|使用|用.{2,}|选择|采用|推荐|选定|为[「“]|[「“].{2,}[」”]/i.test(
          s,
        ),
    };
  const attribute =
    /(?:选|用|按|要|换成|设置成|设置为)(?:什么|哪种)(\p{Script=Han}{2,8}?)的(?=[\p{Script=Han}])/u.exec(
      text,
    )?.[1];
  if (attribute && !/时候|情况|条件|方式|方法|方面|东西|地方|顺序/.test(attribute))
    return { label: '关于「' + attribute + '」的要求', supports: (s) => s.includes(attribute) };
  if (
    /谁(?:来|去|负责|担任|提出|设计|发明|写的|[?。]|$)|叫什么名字|哪一?位(?:老师|同学|教授|作者)/.test(text)
  )
    return {
      label: '对应的人名或身份',
      supports: (s) =>
        /(?:由|作者|负责人|负责|主持|老师|教授|同学|工号|姓名|主管|名叫|名字|提出|撰写|发明|担任|联系人|设计者)/.test(
          s,
        ),
    };
  const attr = /(?:的|有哪些)([\p{Script=Han}]{2,10})$/u.exec(q.name)?.[1];
  if (
    attr &&
    /(?:费用|价[格钱]|编号|名单|电话|地址|邮箱|网址|日期|来源|作者|教材|参考书|书目|姓名|地点|校区|教室|排名|型号|应用|举例|用途|后果|缺点|优点)$/.test(
      attr,
    )
  ) {
    const field = attr.slice(-2);
    return { label: '关于「' + field + '」的说明', supports: (s) => s.includes(field) };
  }
}
