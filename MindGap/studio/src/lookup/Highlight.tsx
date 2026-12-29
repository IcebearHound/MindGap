import type { ReactNode } from 'react';
import { literalSpans } from '../intelligence/search/passages.ts';

export function highlight(value: string, query: string) {
  if (!query) return value;
  const parts: ReactNode[] = [];
  let previous = 0;
  for (const { start, end } of literalSpans(value, query)) {
    if (start > previous) parts.push(value.slice(previous, start));
    parts.push(
      <mark key={start} className="match-word">
        {value.slice(start, end)}
      </mark>,
    );
    previous = end;
  }
  if (!previous) return value;
  if (previous < value.length) parts.push(value.slice(previous));
  return parts;
}
