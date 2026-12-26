import { useState } from 'react';
import { ArrowRight, Check, GitFork, Minus, Plus, RotateCcw, Equal } from 'lucide-react';
import { type Lesson, type Turn } from '../core/model.ts';
import { sheet } from '../core/navigation.ts';
import {
  calc,
  countExample,
  readColumn,
  type Example,
  type Counter,
  type Quadratic,
} from '../intelligence/checked.ts';
import { Callout, Btn, IconBtn, Field, ErrorLine } from './common.tsx';
import { Rich } from './Rich.tsx';
import { ask } from './Chat.tsx';

type At = { l: Lesson; h: Turn };
export function openExperiment(l: Lesson, h: Turn, q: Example) {
  sheet('换条件验证', q.kind === 'slope' ? <Limit l={l} h={h} q={q} /> : <Table l={l} h={h} q={q} />, 'm');
}
function again({ l, h }: At, question: string) {
  ask(l, h.page, question, { parentId: h.id, time: h.time, note: h.note });
}
function Limit({ l, h, q }: At & { q: Quadratic }) {
  const [input, set] = useState(String(q.x));
  const [k, step] = useState(2);
  const valid = /^[+-]?\d{1,4}$/.test(input);
  const x = valid ? Number(input) : q.x;
  const value = calc({ ...q, x });
  const delta = 10 ** -k;
  const left = (value.m - q.a * delta).toFixed(k),
    right = (value.m + q.a * delta).toFixed(k);
  return (
    <div className="stack checked-lab">
      <div className="between">
        <Rich lesson={l} page={h.page} text={'$f(x)=' + value.fn + '$'} />
        <Btn
          small
          icon={RotateCcw}
          tone="quiet"
          onClick={() => {
            set(String(q.x));
            step(2);
          }}
        >
          原条件
        </Btn>
      </div>
      <Field label="切点的横坐标" hint="换一个整数，比较同样的增量带来的变化。">
        <div className="row">
          <IconBtn icon={Minus} label="横坐标减一" onClick={() => set(String(x - 1))} disabled={x <= -9999} />
          <input
            value={input}
            aria-label="切点横坐标"
            type="text"
            inputMode="text"
            maxLength={20}
            onChange={(e) =>
              set(e.target.value.replace(/[０-９＋－]/g, (v) => v.normalize('NFKC')).replace('−', '-'))
            }
          />
          <IconBtn icon={Plus} label="横坐标加一" onClick={() => set(String(x + 1))} disabled={x >= 9999} />
        </div>
      </Field>
      {valid ? (
        <>
          <div
            className={'check-values' + (Math.max(left.length, right.length) > 8 ? ' check-long' : '')}
            role="status"
          >
            {[
              ['左侧差商', left],
              ['切线斜率', String(value.m)],
              ['右侧差商', right],
            ].map(([title, v]) => (
              <div key={title}>
                <small>{title}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <Field label={'增量 |h| = ' + delta.toFixed(k)} hint="向右拖动，让左右两侧的差商靠近同一个值。">
            <input
              type="range"
              min={0}
              max={5}
              step={1}
              aria-label="逐渐缩小增量"
              value={k}
              onChange={(e) => step(+e.target.value)}
            />
          </Field>
          <Callout icon={Equal}>
            <Rich
              lesson={l}
              page={h.page}
              text={
                '差商是 $' +
                value.quotient +
                '$，离极限还有 $' +
                (Math.abs(q.a) * delta).toFixed(k) +
                '$。\n切点：$(' +
                x +
                ',' +
                value.fx +
                ')$，切线：$y=' +
                value.line +
                '$。'
              }
            />
          </Callout>
          <Btn
            icon={GitFork}
            tone="soft"
            onClick={() => again({ l, h }, '请逐步求 y=' + value.fn + ' 在 x=' + x + ' 处的切线斜率。')}
          >
            用这组条件追问
            <ArrowRight size={15} />
          </Btn>
        </>
      ) : (
        <ErrorLine message="请输入 −9999 至 9999 之间的整数。" />
      )}
    </div>
  );
}
function Table({ l, h, q }: At & { q: Counter }) {
  const original = (q.tokens ?? q.rows.map((v) => (v === null ? 'NULL' : "'" + v + "'"))).join(', ');
  const [input, set] = useState(original);
  const values = readColumn(input);
  const result = values && countExample({ ...q, ...values });
  function append(first: boolean) {
    if (values && values.rows.length < 40)
      set([...values.tokens, first ? values.tokens[0] : 'NULL'].join(', '));
  }
  return (
    <div className="stack checked-lab">
      <Field
        label={q.column + ' · 一列数据'}
        hint="用逗号分隔同一列的值，最多 40 行。NULL 是空值，'NULL' 是文本。"
      >
        <textarea
          value={input}
          aria-label="计数数据"
          maxLength={1400}
          rows={3}
          onChange={(e) => set(e.target.value)}
        />
      </Field>
      <div className="actions">
        <Btn icon={Plus} small disabled={!values || values.rows.length >= 40} onClick={() => append(false)}>
          加一行 NULL
        </Btn>
        <Btn icon={Plus} small disabled={!values || values.rows.length >= 40} onClick={() => append(true)}>
          重复第一行
        </Btn>
        <Btn icon={RotateCcw} small tone="quiet" onClick={() => set(original)}>
          原条件
        </Btn>
      </div>
      {values && result ? (
        <>
          <div className="check-values" role="status">
            <div>
              <small>所有行</small>
              <b>{result.total}</b>
            </div>
            <div>
              <small>非空行</small>
              <b>{result.nonempty.length}</b>
            </div>
            <div>
              <small>不同非空值</small>
              <b>{result.unique.length}</b>
            </div>
          </div>
          <div className="check-table">
            <table>
              <thead>
                <tr>
                  <th>值</th>
                  <th>计行</th>
                  <th>计列</th>
                  <th>去重</th>
                </tr>
              </thead>
              <tbody>
                {values.rows.map((v, i) => (
                  <tr key={i}>
                    <td>{values.tokens[i]}</td>
                    <td>
                      <Check size={16} aria-label="计入" />
                    </td>
                    <td>{v === null ? '空值' : <Check size={16} aria-label="计入" />}</td>
                    <td>
                      {v === null ? (
                        '空值'
                      ) : values.rows.indexOf(v) !== i ? (
                        '重复'
                      ) : (
                        <Check size={16} aria-label="计入" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small className="sub">按同一组数据计算。文本完全相同才算重复，不模拟特定数据库的排序规则。</small>
          <Btn
            icon={GitFork}
            tone="soft"
            onClick={() =>
              again(
                { l, h },
                q.column +
                  '=[' +
                  values.tokens.join(', ') +
                  ']，COUNT(*)、COUNT(' +
                  q.column +
                  ') 和 COUNT(DISTINCT ' +
                  q.column +
                  ') 分别是多少？',
              )
            }
          >
            用这组条件追问
            <ArrowRight size={15} />
          </Btn>
        </>
      ) : (
        <ErrorLine message="请用同类型的值。数字编号和文本同列时加单引号，例如 '01', A, NULL。避免大小写歧义、空项或超过 40 行。" />
      )}
    </div>
  );
}
