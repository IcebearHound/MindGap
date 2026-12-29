// A number is evidence only for the property it describes. Keep distinct
// measurements distinct even when a slide gives them in the same units.
type Property = { name: string; words: RegExp; unit?: RegExp };
const frequency = /^(?:[kmg]?hz(?![a-z])|[千兆吉]?赫兹|次(?:\/秒|每秒))/;
const dimensions = /^(?:毫米|厘米|米|千米|公里|英寸|英尺|[cmk]?m(?![a-z])|像素|px)/;
const properties: Property[] = [
  { name: '采样率', words: /(?:采样|取样)(?:频率|率)/, unit: frequency },
  { name: '帧率', words: /帧率|每秒帧数/, unit: /^(?:fps|帧(?:每秒|\/秒)?)/ },
  { name: '码率', words: /码率|比特率/, unit: /^(?:[kmg]?b(?:it)?(?:ps|\/s)|[千兆]?比特)/ },
  { name: '分辨率', words: /分辨率/, unit: /^(?:[x×*]\d|[pi](?![a-z])|dpi|ppi|像素|px)/ },
  { name: '频率', words: /频率/, unit: frequency },
  { name: '速度', words: /速度|速率|车速|时速/ },
  {
    name: '时长',
    words: /时长|用时|耗时|历时/,
    unit: /^(?:毫?秒|分钟|小时|天|日|年|ms(?![a-z])|[sh](?![a-z]))/,
  },
  { name: '纸张克重', words: /克重|纸张定量/, unit: /^(?:克|g(?![a-z]))/ },
  ...['长度', '宽度', '高度', '厚度', '直径', '半径', '边长'].map((name) => ({
    name,
    words: new RegExp(
      name.length === 2 && name.endsWith('度')
        ? name + '|(?<!时|组|队|院|校|学|增|延|生)' + name[0] + '(?=约|为|是|[0-9一二三四五六七八九十])'
        : name,
    ),
    unit: dimensions,
  })),
];
// Capture the matching property in context. A shortened “高” or “长”
// cannot be classified again without the number that follows it.
const names = new RegExp(properties.map((p) => '(' + p.words.source + ')').join('|'), 'g');
const section = /封面|封底|扉页|内页|正文|插页|彩页/g;
function paperWeight(left: string, rest: string) {
  // “纸上写着五十克茶叶” tells us nothing about the paper.
  return (
    /^(?:克|g)(?:重)?的?[\p{Script=Han}]{0,5}纸/u.test(rest) ||
    (/纸(?:张|材)?(?:的)?(?:定量|克重|重|用|使用|采用|选用|选)?(?:为|是|约|:)?$/.test(left) &&
      /^(?:克|g)(?:$|以上|以下|左右|即可|\/平方米|\/m2)/.test(rest))
  );
}
function namedIn(text: string) {
  return Array.from(text.matchAll(names), (m) => ({
    at: m.index,
    end: m.index + m[0].length,
    kind: properties.find((_, i) => m[i + 1] !== undefined)!,
  }));
}

export function measurement(before: string, suffix: string, unit?: string) {
  const span = before.split(/[,。;?]/).at(-1)!;
  const property = namedIn(span).at(-1);
  const paper =
    (unit === '克' || unit === 'g') &&
    (/纸(?:张|材)?(?:重|用|选用|选)?$/.test(span) || /^(?:克|g)(?:重)?的?.{0,4}纸/.test(suffix));
  const wanted = paper ? properties.find((p) => p.name === '纸张克重') : property?.kind;
  if (!wanted || (!paper && property && span.length - property.end > 9)) return;
  // A topic can occur earlier than a different request: “按高度分组，有多少人？”
  if (unit && wanted.unit && !wanted.unit.test(unit)) return;

  return {
    name: wanted.name,
    supports(s: string, position: number, rest: string) {
      if (wanted.name === '纸张克重') {
        const context = s.slice(0, position);
        const target = span.match(section)?.at(-1);
        const part = context.match(section)?.at(-1);
        if (target && part && target !== part) return false;
        if (/未定|未知|未给|并非|不是|待定|不再/.test(context)) return false;
        if (paperWeight(context, rest)) return true;
        if (paper) return false;
      }
      const terms = namedIn(s);
      const left = terms.filter((t) => t.end <= position).at(-1);
      const right = terms.find((t) => t.at >= position);
      const following =
        !left &&
        right?.kind === wanted &&
        right.at - position <= 15 &&
        !/^(?:待定|未定|尚未|不适用|已取消|已废止)/.test(s.slice(right.end))
          ? s.slice(s.length - rest.length, right.at)
          : undefined;
      const adjacent =
        left?.kind === wanted
          ? s.slice(left.end, position)
          : following && (/的$|作为|对应|表示/.test(following) || wanted.unit?.exec(rest)?.[0] === following)
            ? following
            : undefined;
      if (
        adjacent === undefined ||
        adjacent.length > 20 ||
        /尚未|没有|未定|未知|不详|未给|并非|不是|未写|未标|待定|不再|见表|见图|参考表/.test(adjacent)
      ) {
        return false;
      }
      if (wanted.name === '速度' && /^(?:秒|小时|分钟|毫秒|天)/.test(rest)) return false;
      // Unitless settings like “采样率设为48000” are usable as written.
      // An explicit, incompatible unit cannot be used for the requested fact.
      return (
        !wanted.unit ||
        wanted.unit.test(rest) ||
        (!/图|表|附件|示例|页|章节/.test(adjacent) && /^(?:$|以上|以下|左右|即可|为宜|[。;,)])/u.test(rest))
      );
    },
  };
}
