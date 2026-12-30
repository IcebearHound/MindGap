import { useEffect, useId, useState } from 'react';
import { ArrowRight, Bookmark, QrCode, ShieldCheck } from 'lucide-react';
import { sheet, work } from '../core/navigation.ts';
import { Code, ReadCode } from '../network/Code.tsx';
import { Btn } from '../ui/common.tsx';
import { bookmark } from './marks.ts';
import { readBookmark } from './bookmark.ts';

import type { Lesson, Voice } from '../core/model.ts';
import { useClip } from '../voice/Player.tsx';
import { pcmSamples } from './clip.ts';
import './listen.css';

function Show({ value, seconds }: { value: string; seconds: number }) {
  return (
    <div className="ls ls-book">
      <p className="ls-title">在另一份录音中找到这 {seconds.toFixed(1)} 秒</p>
      <div className="ls-privacy">
        <ShieldCheck size={17} />
        <p>书签含时长、节奏和频谱特征，不含原音、文字、课名或原时间。请只与获准比对录音的人分享。</p>
      </div>
      <Code value={value} caption="声音书签内容" bookmark />
      <p className="ls-help">
        在另一台设备打开同一来源的录音，进入「原声精听 → 以声定位 → 读取声音书签」。录音起点可以不同。
      </p>
    </div>
  );
}
export function shareBookmark(pcm: Int16Array) {
  work(() => sheet('声音书签', <Show value={bookmark(pcm)} seconds={pcm.length / 16000} />, 'm'));
}

// Reuse the card's actual checked clip (including its recording stamp).
// A replaced or unavailable track must never produce a new code silently.
export default function FromCard({ l, voice }: { l: Lesson; voice: Voice }) {
  const load = useClip(l, voice);
  const [view, set] = useState<{ source: Blob; value?: string; error?: string }>();
  const source = load.ready?.clipped ? load.ready.source : undefined;
  useEffect(() => {
    if (!source) return;
    let gone = false;
    source
      .arrayBuffer()
      .then((bytes) => {
        if (!gone) set({ source, value: bookmark(pcmSamples(bytes)) });
      })
      .catch((e) => {
        if (!gone) set({ source, error: e instanceof Error ? e.message : '未能生成书签。' });
      });
    return () => {
      gone = true;
    };
  }, [source]);
  const current = view?.source === source ? view : undefined;
  const error = load.error || load.ready?.limitation || current?.error;
  if (error)
    return (
      <div className="stack">
        <p role="alert">{error}</p>
        <Btn onClick={load.retry}>重新核对录音</Btn>
      </div>
    );
  if (!current?.value) return <p role="status">正在核对原声选段 · {load.progress}%</p>;
  return <Show value={current.value} seconds={(voice.to - voice.from) / 10} />;
}

export function ImportBookmark({ onUse }: { onUse: (value: string) => void }) {
  const [text, set] = useState('');
  const [error, fail] = useState('');
  const [expanded, toggle] = useState(false);
  const id = useId();
  function fill(s: string) {
    set(s);
    fail('');
  }
  function match() {
    const value = text.trim();
    try {
      readBookmark(value);
      onUse(value);
    } catch (e) {
      fail(e instanceof Error ? e.message : '无法读取这份书签。');
    }
  }
  return (
    <div className="ls-mark">
      <button
        className="ls-mark-toggle"
        aria-expanded={expanded}
        type="button"
        onClick={() => toggle(!expanded)}
      >
        <QrCode size={18} />
        读取声音书签
        <ArrowRight size={16} />
      </button>
      {expanded && (
        <div className="ls-mark-input">
          <p className="ls-help" id={id}>
            从另一台设备扫码、选择书签图片，或者粘贴书签内容。在当前录音中查找，无需配对。
          </p>
          <ReadCode bookmark accept={fill} />
          <label>
            <span>
              <Bookmark size={15} />
              声音书签内容
            </span>
            <textarea
              rows={2}
              aria-describedby={id}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              maxLength={560}
              placeholder="MG-EAR1.…"
              value={text}
              onChange={(e) => fill(e.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <Btn tone="accent" disabled={!text.trim()} onClick={match}>
            用书签定位
          </Btn>
        </div>
      )}
    </div>
  );
}
