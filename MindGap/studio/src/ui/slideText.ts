import type { Slide } from '../core/model.ts';

// Keep the offsets of both visible fields. A Markdown heading (or the first
// line of plain text) is often also stored separately as the slide title.
export function displayText({ title, text }: Slide) {
  const raw = text.trim();
  const line = raw.split('\n', 1)[0];
  const heading = line.replace(/^#{1,6}\s+/, '').trim();
  if (heading !== title.trim()) return { body: text, bodyAt: 0 };
  const body = raw.slice(line.length).trimStart();
  const start = text.length - text.trimStart().length;
  return {
    body,
    bodyAt: start + raw.length - body.length,
    heading: {
      at: start + line.lastIndexOf(heading),
      size: heading.length,
      inset: title.indexOf(heading),
    },
  };
}

export type Fragment = { text: string; from: number; to: number };
export type SlideTarget = { title?: Fragment; body?: Fragment };

// Clip the exact source interval against the reader's visible intervals.
// Never search for a shorter suffix of the quote on the rendered page.
export function slideTarget(slide: Slide, quote: string, titleOnly: boolean, example = false): SlideTarget {
  if (!quote || /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u.test(quote)) return {};
  const text = titleOnly ? slide.title : slide.text;
  const at = text.indexOf(quote);
  if (at < 0 || text.indexOf(quote, at + 1) >= 0) return {};
  const end = at + quote.length;
  if (titleOnly) return { title: { text, from: at, to: end } };
  if (example) return { body: { text, from: at, to: end } };
  const { body, bodyAt, heading } = displayText(slide);
  const result: SlideTarget = {};
  if (heading) {
    const from = Math.max(at - heading.at, 0);
    const to = Math.min(end - heading.at, heading.size);
    if (to > from) result.title = { text: slide.title, from: heading.inset + from, to: heading.inset + to };
  }
  const from = Math.max(0, at - bodyAt);
  const to = Math.min(end - bodyAt, body.length);
  if (to > from) result.body = { text: body, from, to };
  return result;
}
