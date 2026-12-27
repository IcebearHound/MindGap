// Keep a measurement together: in “15 mL / 150 mL” the important change
// isn't an isolated zero. These are reading cues, not a unit converter.
const number = /[+±−-]?(?:\p{Nd}+(?:[.．,]\p{Nd}+)*|[.．]\p{Nd}+)(?:e[+−-]?\p{Nd}+)?/u;
const numberZh = /[零〇一二两三四五六七八九十百千万]+/;
const unitsZh = /摄氏度|分钟|小时|毫秒|秒|天|周|次|份|位|毫升|升|毫克|千克|公斤|克|千米|公里|毫米|厘米|米/;
const units =
  /[％%‰℃℉]|°[CF]?|(?:[μµmunck]?(?:mol|Hz|[sglmWVA])|min|h|Pa|rpm|GB|MB)(?:\/[a-zμµ]+)?[²³]?(?![a-z])/;
const amount = number.source + '(?:[ \\t]*(?:' + units.source + '|' + unitsZh.source + '))?';
const qualifier =
  /不得|严禁|禁止|不允许|允许|不需要|需要|无需|不必|必须|不可|可以|不能|不再|不应|不|未|无|仅限|至少|至多|超过|低于|高于|以上|以下|以内|[<>≤≥≠]=?|\b(?:not|never|no|must|without)\b/;
const cues = [amount, numberZh.source + '(?:' + unitsZh.source + ')', qualifier.source];
const pattern = new RegExp('(' + cues.join('|') + ')|[a-z]+|\\s+|.\\p{M}*', 'gisu');
export type Part = { text: string; style: 'same' | 'changed' | 'key' };

function tokens(value: string) {
  return Array.from(value.matchAll(pattern), (hit) => ({ text: hit[0], key: !!hit[1] }));
}

// Longest common subsequence within the two search extracts, never across
// entire pages. The model caps Source.quote at 2,000 UTF-16 code units.
export function differences(left: string, right: string) {
  const a = tokens(left),
    b = tokens(right);
  const width = b.length + 1;
  const lengths = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const k = i * width + j;
      lengths[k] =
        a[i].text === b[j].text ? lengths[k + width + 1] + 1 : Math.max(lengths[k + width], lengths[k + 1]);
    }
  }
  const parts: [Part[], Part[]] = [[], []];
  function append(side: Part[], token: (typeof a)[number], same = false) {
    const style = same ? 'same' : token.key ? 'key' : 'changed';
    const last = side.at(-1);
    if (last?.style === style) last.text += token.text;
    else side.push({ text: token.text, style });
  }
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    const k = i * width + j;
    if (a[i]?.text === b[j]?.text) {
      append(parts[0], a[i++], true);
      append(parts[1], b[j++], true);
    } else if (j === b.length || (i < a.length && lengths[k + width] >= lengths[k + 1])) {
      append(parts[0], a[i++]);
    } else append(parts[1], b[j++]);
  }
  return parts;
}
