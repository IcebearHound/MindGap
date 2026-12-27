import type { Cue } from '../core/model.ts';

// A function word is not a slide-specific programming identifier. Enable
// this vocabulary only for spoken English, not snippets of code in Chinese
// or an isolated acronym in a slide title.
const grammar = new Set(
  (
    'a an the are is was were been be being ' +
    'am do does did has have had can could would should shall will may might must ' +
    'it its they their them i me our we us my you your he him his her she ' +
    'these this those that there here than then which who what when where why how ' +
    'of on in out at by as with about for from into to up through ' +
    'any all and if or so but not no also now just still more very some much even ' +
    'really actually well like because one first last other'
  ).split(' '),
);

export const functionWord = (word: string) => grammar.has(word);
export function spokenEnglish(cues: Cue[]) {
  let prose = 0,
    latin = 0,
    han = 0;
  const sample = Math.min(cues.length, 64);
  for (let i = 0; i < sample; i++) {
    const text = cues[Math.floor((i * cues.length) / sample)].text;
    const words = text.match(/[a-zA-Z]+/g) ?? [];
    han += (text.match(/\p{Script=Han}/gu) ?? []).length;
    latin += words.length;
    if (words.length >= 4 && words.some((w) => w !== w.toUpperCase() && grammar.has(w.toLowerCase())))
      prose++;
  }
  return prose >= 3 && latin > han && prose * 3 >= sample;
}
