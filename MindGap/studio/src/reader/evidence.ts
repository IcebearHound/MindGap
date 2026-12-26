// A template can repeat a phrase from an OCR draft or speaker note. Check
// the slide's own XML as well as the displayed runs, only on citation jumps.
export const slideBody = new WeakMap<Element, () => string>();

function unique(text: string, quote: string) {
  const at = text.indexOf(quote);
  return at >= 0 && text.indexOf(quote, at + 1) === -1 ? at : -1;
}

/** Translate one exact, verified quote to live DOM ranges. Each range stays
 * within a text run: no selection of intervening shapes or chart controls. */
export function pageRanges(paper: Element, quote: string, source: string): Range[] {
  if (!quote.trim() || /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u.test(quote)) return [];
  const layer = paper.querySelector('.mg-reader-layer');
  if (!layer) {
    const body = source.split(/(?:^|\n)演讲者备注：\n/, 1)[0];
    const read = slideBody.get(paper);
    if (!read || unique(body, quote) < 0 || unique(read(), quote) < 0) return [];
  }

  // PDF.js and PPTX both use adjacent spans for font changes. Explicit
  // breaks and separate paragraphs are structural; never strip spaces,
  // punctuation, or join the ends of two unrelated text boxes.
  const walker = document.createTreeWalker(layer ?? paper, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  const runs: { node: Text; at: number }[] = [];
  let text = '';
  let block: Element | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof HTMLBRElement) text += '\n';
    if (!(node instanceof Text) || !node.length) continue;
    const parent = node.parentElement!;
    const next = layer ?? parent.closest('div, p, td, th');
    if (block && block !== next && !text.endsWith('\n')) text += '\n';
    block = next;
    runs.push({ node, at: text.length });
    text += node.data;
  }
  const start = unique(text, quote);
  if (start < 0) return [];
  const end = start + quote.length;
  const bounds = paper.getBoundingClientRect();
  const ranges: Range[] = [];
  for (const { node, at } of runs) {
    if (at >= end) break;
    if (at + node.length <= start) continue;
    const parent = node.parentElement!;
    if (
      !(parent instanceof HTMLSpanElement) ||
      !parent.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })
    )
      return [];
    const range = new Range();
    range.setStart(node, Math.max(0, start - at));
    range.setEnd(node, Math.min(node.length, end - at));
    const box = range.getBoundingClientRect();
    if (
      !box.width ||
      !box.height ||
      box.left < bounds.left - 1 ||
      box.right > bounds.right + 1 ||
      box.top < bounds.top - 1 ||
      box.bottom > bounds.bottom + 1
    )
      return [];
    ranges.push(range);
  }
  return ranges;
}
