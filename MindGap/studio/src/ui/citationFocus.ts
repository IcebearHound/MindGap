import type { Lesson, Source } from '../core/model.ts';
import { ui } from '../core/navigation.ts';
import { openLesson, openSource } from '../core/open.ts';
import { citationTime, type Citation } from './citation.ts';

// Rich may split a sentence into several clickable terms. Find it in the
// rendered text without replacing any nodes, listeners or text selection.
function flashQuote(host: Element, quote: string) {
  const text = host.textContent ?? '';
  const from = text.indexOf(quote);
  if (from < 0 || from !== text.lastIndexOf(quote)) return;
  const to = from + quote.length;
  const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let i = 0;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const end = i + (node.textContent?.length ?? 0);
    if (i <= from && from < end) range.setStart(node, from - i);
    if (end >= to) {
      range.setEnd(node, to - i);
      break;
    }
    i = end;
  }
  const line = range.getClientRects()[0];
  if (!line) return;
  const desk = host.closest('.desk');
  const viewport = desk && desk.scrollHeight > desk.clientHeight ? desk : host.closest('.lesson-body');
  if (desk && viewport) {
    const bounds = viewport.getBoundingClientRect();
    if (line.top < bounds.top || line.bottom > bounds.bottom)
      viewport.scrollBy(0, line.top - bounds.top - bounds.height / 3);
  }
  if (!CSS.highlights) return;
  const flash = new Highlight(range);
  CSS.highlights.set('citation', flash);
  setTimeout(() => {
    if (CSS.highlights.get('citation') === flash) CSS.highlights.delete('citation');
  }, 6000);
}

export function returnToCitation(l: Lesson, s: Source, result: Citation) {
  if (result.state === 'unavailable') return;
  const previous = ui().route;
  if ((s.kind === '课件' || s.kind === '词条') && !citationTime(l, s)) openLesson(l, { page: s.page });
  else openSource(s);
  const route = ui().route;
  if (route === previous) return;
  requestAnimationFrame(() => {
    if (ui().route !== route) return;
    if (s.note) {
      document.getElementById('note-' + s.note)?.scrollIntoView({ block: 'center' });
      return;
    }
    if (s.kind === '转写') {
      const cues = Array.from(document.querySelectorAll('.lesson-room .cue.speaking'));
      const matches =
        cues.length > 1
          ? cues.filter((el) => el.querySelector('.rich')?.textContent?.includes(s.quote))
          : cues;
      if (matches.length === 1) matches[0].scrollIntoView({ block: 'center' });
      return;
    }
    if (result.state !== 'found' || s.kind !== '课件') return;
    const host = document.querySelector(
      result.label === '页标题'
        ? '.lesson-room .slide-h h2'
        : '.lesson-room :is(.paper-slide, .example-slide) > .rich',
    );
    if (host) flashQuote(host, result.match.quote);
  });
}
