import { useState } from 'react';
import { ArrowRight, Orbit, RotateCw } from 'lucide-react';
import type { Lesson, Turn } from '../core/model.ts';
import { sheet } from '../core/navigation.ts';
import { Btn } from '../ui/common.tsx';
import { challenge, restore } from './practice.ts';
import { next, occupied, status, type Ring } from './queue.ts';
import css from './check.module.css';

export function RingCheck({ lesson, turn }: { lesson: Lesson; turn: Turn }) {
  const start = restore(lesson, turn);
  if (!start) return null;
  return (
    <Btn icon={Orbit} tone="soft" onClick={() => sheet('换条件 · 选出 rear', <Lab start={start} />, 'm')}>
      换条件试一圈
    </Btn>
  );
}

function Lab({ start }: { start: Ring }) {
  const [round, setRound] = useState(0);
  const [rear, choose] = useState<number>();
  const { size, front, count, goal } = challenge(start, round);
  const slots = Array.from({ length: size }, (_, i) => i);
  const state = rear === undefined ? undefined : { size, front, rear };
  const filled = state ? occupied(state) : [];
  const right = !!state && filled.length === count;
  const small = size <= 10;
  const why = !state
    ? '先看两个指针是否重合。若不重合，就从 front 数到 rear 之前。'
    : !filled.length
      ? '两个指针重合，没有格子被占用。'
      : filled.length === size - 1
        ? 'rear 再走一步到 ' + next(state.rear, size) + '，正好碰到 front。'
        : '从 ' +
          front +
          ' 数到 ' +
          filled.at(-1) +
          '，共 ' +
          filled.length +
          ' 格。rear 指向下次写入的位置。';
  return (
    <div className={'stack ' + css.lab}>
      <div>
        <p className="sub">共 {size} 格 · 留一格不用</p>
        <strong>
          固定 front = {front}。{goal}时，rear 应指向哪一格？
        </strong>
      </div>
      {small ? (
        <div className={css.dial} role="group" aria-label="按顺时针排列的下标，选择 rear">
          <div className={css.pointers} aria-hidden="true">
            <RotateCw size={20} />
            <span>front = {front}</span>
            <b>rear = {rear ?? '?'}</b>
          </div>
          {slots.map((slot) => {
            const angle = (2 * Math.PI * slot) / size;
            return (
              <button
                type="button"
                key={slot}
                aria-label={slot + ' 号格' + (slot === front ? '，front' : '')}
                aria-pressed={slot === rear}
                data-front={slot === front}
                data-filled={filled.includes(slot)}
                style={{ left: 50 + Math.sin(angle) * 40 + '%', top: 50 - Math.cos(angle) * 40 + '%' }}
                onClick={() => choose(slot)}
              >
                {slot}
              </button>
            );
          })}
        </div>
      ) : (
        <label>
          rear
          <select value={rear ?? ''} onChange={(e) => choose(+e.currentTarget.value)}>
            <option disabled value="">
              选择一个下标
            </option>
            {slots.map((slot) => (
              <option key={slot} value={slot}>
                {slot} 号格
              </option>
            ))}
          </select>
        </label>
      )}
      <div className={css.feedback} data-right={right} role="status" aria-atomic="true">
        <b>
          {state
            ? (right ? '选对了' : '再试试') + ' · 当前' + status(state)
            : small
              ? '点一个下标试试'
              : '选一个下标试试'}
        </b>
        <p>{why}</p>
      </div>
      <Btn
        icon={ArrowRight}
        tone="accent"
        disabled={!right}
        onClick={() => {
          choose(undefined);
          setRound(round + 1);
        }}
      >
        换个条件
      </Btn>
    </div>
  );
}
