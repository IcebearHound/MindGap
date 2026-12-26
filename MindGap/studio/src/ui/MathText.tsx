import { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
export default function MathText({ equation }: { equation: string }) {
  const html = useMemo(
    () =>
      katex.renderToString(equation.replace(/^\$\$?|\$\$?$/g, ''), {
        displayMode: equation.startsWith('$$'),
        throwOnError: false,
        strict: 'ignore',
        trust: false,
        output: 'html',
        maxExpand: 200,
        maxSize: 14,
      }),
    [equation],
  );
  return <span className="math" aria-label={equation} dangerouslySetInnerHTML={{ __html: html }} />;
}
