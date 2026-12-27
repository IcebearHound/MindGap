import { Badge } from '../ui/common.tsx';
import type { Brief } from '../study/partner.ts';
import './partner.css';

export function Topic({ brief }: { brief: Omit<Brief, 'text' | 'partial'> }) {
  return (
    <div className="partner-topic">
      <div className="row">
        <Badge>P{brief.page + 1}</Badge>
        <b>{brief.title}</b>
      </div>
      <p className="prompt-box pre" tabIndex={0}>
        {brief.question}
      </p>
      <small className="sub">
        讲解要求 · {brief.level} · {brief.style} · {brief.depth}
      </small>
    </div>
  );
}

export function Extracts({
  brief,
  insert,
  expand,
}: {
  brief: Brief;
  insert?: (mark: string) => void;
  expand?: boolean;
}) {
  const rows = brief.text.split('\n');
  return (
    <details className="partner-extracts" open={expand || !!insert}>
      <summary>
        {insert ? '原文选段' : '查看全部文字'} · {rows.length} 条{brief.partial && ' · 节选'}
        {insert && <small>点一条插入编号</small>}
      </summary>
      <div className="scroll" tabIndex={0}>
        {rows.map((row, i) => {
          const mark = '[E' + (i + 1) + ']';
          const line = (
            <>
              <strong>{mark}</strong>
              {row.slice(mark.length)}
            </>
          );
          return insert ? (
            <button key={i} type="button" onClick={() => insert(mark)}>
              {line}
            </button>
          ) : (
            <p key={i}>{line}</p>
          );
        })}
      </div>
    </details>
  );
}
