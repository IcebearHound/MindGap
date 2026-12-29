import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Captions, Check, Headphones, RotateCcw, UserRound } from 'lucide-react';
import type { Lesson, Note } from '../core/model.ts';
import { sample } from '../core/engines.ts';
import { useTextExample } from '../pwa/status.ts';
import { openLesson } from '../core/open.ts';
import { useData } from '../core/vault.ts';
import { Btn } from '../ui/common.tsx';
import { boundsOf } from '../rewind/session.ts';
import { SaveVoice } from './Create.tsx';
import { exampleQuestion } from './intro.tsx';
import { ClipView, useClip } from './Player.tsx';
import './trial.css';

const answers = [
  [0, 0],
  [1, 0],
  [1, 1],
] as const;
const variants = ['没选课', '选了 1 门', '重修同一门'];
const cues = sample.cues.slice(7, 9);
// These two bundled lines have half a second of silence on either side.
// Give the first and last syllables room inside an exact 15-second sample.
const span = boundsOf({ start: cues[0].start - 0.1, end: cues[1].end + 0.2 });

function startAt(heading: HTMLHeadingElement | null) {
  if (!heading) return;
  const content = heading.closest('.sheet-content');
  if (content) content.scrollTop = 0;
  heading.focus({ preventScroll: true });
}

function SampleClip({ l }: { l: Lesson }) {
  const selection = { audio: l.audio, duration: l.duration, ...span };
  const load = useClip(l, selection);
  return <ClipView l={l} load={load} clip={selection} />;
}

function Experiment({ l, n, guess, reset }: { l: Lesson; n: Note; guess: number; reset: () => void }) {
  const [index, select] = useState(0);
  const [captions, show] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const textOnly = useTextExample();
  const ids = index === 2 ? ['DB01', 'DB01'] : index === 1 ? ['DB01'] : [];
  const rows = ids.length ? ids : [null];
  const counts = [rows.length, ids.length, new Set(ids).size];
  const reason = [
    '没有匹配的选课记录，左连接仍为小林保留一行。课程号是空值，按课程号数就得到 0。',
    '这一行有课程号。数行、数非空课程号，结果都是 1。',
    '两次选课有两行、两个非空课程号。它们都是 DB01，去重后只剩一门。',
  ][index];
  useLayoutEffect(() => startAt(heading.current), []);
  return (
    <div className="stack tc-check">
      <div className="tc-answer">
        <h2 ref={heading} tabIndex={-1}>
          {guess === 1 ? '答对了。' : guess === 0 ? '别漏掉左边这一行。' : '空值不算课程号。'}数行是
          1，数课程号是 0。
        </h2>
        <p>你选了 {answers[guess].join(' 和 ')} · 试答不计成绩</p>
      </div>
      <div>
        {textOnly ? (
          <p className="small-text sub">示例录音未缓存，先读两句原话。</p>
        ) : (
          <>
            <SampleClip l={l} />
            <button
              className="tc-captions"
              type="button"
              aria-expanded={captions}
              onClick={() => show(!captions)}
            >
              <Captions size={17} />
              {captions ? '收起原话' : '读两句原话'}
            </button>
          </>
        )}
        {(captions || textOnly) && (
          <div className="tc-words">
            {cues.map((c) => (
              <p key={c.start}>{c.text}</p>
            ))}
          </div>
        )}
      </div>
      <div className="tc-lab">
        <h3>换个条件，计数怎么变？</h3>
        <div role="group" aria-label="小林的选课情况" className="tc-tabs">
          {variants.map((name, i) => (
            <button key={name} aria-pressed={i === index} onClick={() => select(i)}>
              {name}
            </button>
          ))}
        </div>
        <div className="tc-live" aria-live="polite" aria-atomic="true">
          <div className="tc-table" aria-label="左连接的结果" role="group">
            {rows.map((code, i) => (
              <div className="tc-line" key={i}>
                <span>
                  <UserRound size={15} />
                  小林
                </span>
                <span className={code ? '' : 'tc-null'}>{code ?? 'NULL（空值）'}</span>
              </div>
            ))}
          </div>
          <div className="tc-counts">
            {['行数', '非空课程号', '去重后'].map((name, i) => (
              <div key={name}>
                <span>{name}</span>
                <b key={counts[i]}>{counts[i]}</b>
              </div>
            ))}
          </div>
          <p>{reason}</p>
        </div>
      </div>
      {!textOnly && (
        <div>
          <SaveVoice l={l} n={n} cut={span} selected={false} />
          <p className="small-text sub">想再练这道题，存卡后可在「复习」里找到。</p>
        </div>
      )}
      <div className="between wrap">
        <Btn tone="quiet" icon={RotateCcw} onClick={reset}>
          再猜一次
        </Btn>
        <Btn tone="soft" icon={BookOpen} onClick={() => openLesson(l, { page: 3, time: 48 })}>
          {textOnly ? '查看课件原文' : '回到第 48 秒'}
        </Btn>
      </div>
    </div>
  );
}

export default function Trial({ id, note }: { id: string; note: string }) {
  const textOnly = useTextExample();
  const l = useData().lessons.find((x) => x.id === id);
  const n = l && exampleQuestion(l);
  const [guess, choose] = useState(-1);
  const prompt = useRef<HTMLHeadingElement>(null);
  const restarting = useRef(false);
  useLayoutEffect(() => {
    if (guess === -1 && restarting.current) {
      startAt(prompt.current);
      restarting.current = false;
    }
  }, [guess]);
  if (!l || !n || n.id !== note) return <p>示例课堂已经变化。请从「今日」打开自己的疑问。</p>;
  if (guess !== -1)
    return (
      <Experiment
        l={l}
        n={n}
        guess={guess}
        reset={() => {
          restarting.current = true;
          choose(-1);
        }}
      />
    );
  return (
    <div className="tc-first stack">
      <div className="tc-scene">
        <div className="tc-source">
          <Headphones size={15} />
          聚合与分组 · 第 48 秒
        </div>
        <h2 ref={prompt} tabIndex={-1}>
          小林一门课也没选。
          <br />
          统计时，他还在表里吗？
        </h2>
        <div className="tc-join" role="img" aria-label="学生表里有小林，选课表没有他，做左连接">
          <div>
            <span>学生表</span>
            <strong>
              <UserRound size={18} />
              小林
            </strong>
          </div>
          <span>
            左连接
            <ArrowRight size={19} />
          </span>
          <div>
            <span>选课表</span>
            <strong>无记录</strong>
          </div>
        </div>
      </div>
      <div>
        <h3>左连接后，只看小林，两种计数各是多少？</h3>
        <div className="tc-formulas">
          <div>
            <code>COUNT(*)</code>
            <span>数行</span>
          </div>
          <div>
            <code>COUNT(course_id)</code>
            <span>数非空课程号</span>
          </div>
        </div>
        <div className="tc-options" role="group" aria-label="先选行数，再选非空课程号的数量">
          {answers.map((pair, i) => (
            <button
              key={i}
              type="button"
              aria-label={'行数 ' + pair[0] + '，非空课程号 ' + pair[1]}
              onClick={() => choose(i)}
            >
              <b>{pair[0]}</b>
              <span>和</span>
              <b>{pair[1]}</b>
            </button>
          ))}
        </div>
      </div>
      <p className="tc-foot">
        <Check size={16} />
        {textOnly ? '先猜，再读两句课堂原话。试答不计成绩。' : '先猜，再听约 15 秒合成讲解。试答不计成绩。'}
      </p>
    </div>
  );
}
