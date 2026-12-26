import { useState } from 'react';
import { Check } from 'lucide-react';
import type { Workspace } from '../core/model.ts';
import { sizeOf } from '../core/time.ts';
import { Btn } from '../ui/common.tsx';
import { overview, type Decisions, type Difference } from './reconcile.ts';
import type { Change, comparison } from './changes.ts';

export function Overview({
  left,
  right,
  result,
  peer = '云端',
}: {
  left: Workspace;
  right?: Workspace;
  result?: Workspace;
  peer?: string;
}) {
  const a = overview(left),
    b = right && overview(right),
    c = result && overview(result);
  return (
    <table className="sync-table">
      <thead>
        <tr>
          <th>资料</th>
          <th>本机</th>
          <th>{peer}</th>
          <th>同步后</th>
        </tr>
      </thead>
      <tbody>
        {(
          [
            ['lessons', '课堂'],
            ['notes', '笔记'],
            ['turns', '对话'],
            ['cards', '复习卡'],
            ['events', '日程'],
            ['journals', '日报'],
            ['bytes', '附件'],
          ] as const
        ).map(([k, title]) => (
          <tr key={k}>
            <td>{title}</td>
            {[a, b, c].map((v, i) => (
              <td key={i}>{!v ? '—' : k === 'bytes' ? sizeOf(v.bytes) : v[k]}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function List({ heading, records }: { heading: string; records: Change[] }) {
  const [count, show] = useState(18);
  const removed = records.filter((r) => r.action === '移除');
  const arranged = [...removed, ...records.filter((r) => r.action !== '移除')];
  if (!records.length) return null;
  return (
    <div className="change-side">
      <b>
        {heading} · {records.length} 项
      </b>
      {arranged.slice(0, count).map((r, i) => (
        <div key={i}>
          <span className={r.action === '移除' ? 'bad' : r.action === '新增' ? 'good' : 'brand-ink'}>
            {r.action}
          </span>
          <span>{r.title}</span>
        </div>
      ))}
      {records.length > count && (
        <Btn small tone="quiet" onClick={() => show((n) => n + 36)}>
          继续展开（余 {records.length - count} 项）
        </Btn>
      )}
    </div>
  );
}
export function ChangeList({
  value,
  peer = '云端',
  both = true,
}: {
  value: ReturnType<typeof comparison>;
  peer?: string;
  both?: boolean;
}) {
  if (!value) return null;
  const total = value.left.length + (both ? value.right.length : 0);
  const removed = both ? value.removed : value.left.filter((c) => c.action === '移除').length;
  if (!total) return <small className="good">没有需要更改的条目。</small>;
  return (
    <details className="changes">
      <summary>
        查看变更明细 · {total} 项 {removed > 0 && <b className="bad">含 {removed} 项移除</b>}
      </summary>
      <List heading="本机会发生的变化" records={value.left} />
      {both && <List heading={peer + '会发生的变化'} records={value.right} />}
    </details>
  );
}
export function Conflicts({
  conflicts,
  choose,
  peer = '云端',
}: {
  conflicts: Difference[];
  choose: (v: Decisions | ((old: Decisions) => Decisions)) => void;
  peer?: string;
}) {
  const pending = conflicts.filter((c) => !c.decision).length;
  const keys = ['device', 'cloud'] as const;
  return (
    <div className="stack">
      <div className="between wrap">
        <h3>两端都改过 · {pending} 项待核对</h3>
        <div className="actions">
          {keys.map((k) => (
            <Btn small key={k} onClick={() => choose(new Map(conflicts.map((c) => [c.id, k])))}>
              {k === 'device' ? '冲突选本机' : '冲突选' + peer}
            </Btn>
          ))}
        </div>
      </div>
      <div className="conflicts">
        {conflicts.map((c) => (
          <div key={c.id} className="conflict">
            <b>{c.title}</b>
            <div>
              {keys.map((k) => (
                <button
                  type="button"
                  key={k}
                  aria-pressed={c.decision === k}
                  onClick={() => choose((old) => new Map(old).set(c.id, k))}
                >
                  <b>
                    {k === 'device' ? '本机' : peer}
                    {c.decision === k && <Check size={14} />}
                  </b>
                  <span>{c[k]}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
