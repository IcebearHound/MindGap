import { useEffect, useRef, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { isDemoAudio, type Lesson, type Card, type Voice } from '../core/model.ts';
import { change, getLesson } from '../core/vault.ts';
import { pause } from '../core/media.ts';
import { platform, saveAs } from '../core/native.ts';
import { sheet, toast, useUI } from '../core/navigation.ts';
import { clipLength } from '../core/voice.ts';
import { Field, Form, useLayer } from '../ui/common.tsx';
import { useClip } from './Player.tsx';
import { makePostcard } from './publish.ts';

type Copy = { url: string; build: Awaited<ReturnType<typeof makePostcard>> };
function ExportVoice({ l, c, v }: { l: Lesson; c: Card; v: Voice }) {
  const layer = useLayer();
  const active = useUI((s) => s.layers.at(-1)?.id === layer);
  const player = useRef<HTMLAudioElement>(null);
  const load = useClip(l, v);
  const [copy, setCopy] = useState<Copy>();
  const [issue, setIssue] = useState('');
  const [include, select] = useState(false);
  const [points, write] = useState(c.answer);
  const [ready, enable] = useState(false);
  const [dirty, edit] = useState(false);
  const sample = isDemoAudio({ ...l, audio: v.audio });
  useEffect(() => {
    if (!active) player.current?.pause();
  }, [active]);
  useEffect(() => {
    const audio = player.current;
    const stop = () => {
      if (document.hidden) audio?.pause();
    };
    document.addEventListener('visibilitychange', stop);
    return () => {
      audio?.pause();
      document.removeEventListener('visibilitychange', stop);
    };
  }, [copy]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url = '';
    setCopy(undefined);
    enable(false);
    setIssue('');
    async function build() {
      if (!load.ready) return;
      if (!load.ready.clipped) throw Error(load.ready.limitation || '无法截取原声。');
      const file = load.ready.source;
      signal.throwIfAborted();
      const build = await makePostcard(file, sample);
      signal.throwIfAborted();
      url = URL.createObjectURL(file);
      setCopy({ url, build });
    }
    build().catch((error) => {
      if (!signal.aborted) setIssue(error instanceof Error ? error.message : '没有生成选段，请重试。');
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [load.ready, v, sample]);
  function peek() {
    const card = getLesson(l.id).cards.find((x) => x.id === c.id);
    if (card && card.voice === v && card.support !== 'solution') {
      change(l.id, (x) => {
        x.cards.find((a) => a.id === c.id)!.support = 'solution';
      });
    }
  }
  async function save(form: FormData) {
    if (!copy || !ready) throw Error('请先核对选段。');
    const live = getLesson(l.id);
    if (!live.cards.some((card) => card.id === c.id && card.voice === v) || live.files !== l.files)
      throw Error('课堂文件或原声卡已更新，请重新打开。');
    player.current?.pause();
    const file = copy.build(String(form.get('question')), include ? String(form.get('back') ?? '') : '');
    try {
      await saveAs('知隙-原声卡-' + ((v.to - v.from) / 10).toFixed(1) + '秒.html', file);
    } catch (e) {
      if (e instanceof Error && e.message === '已取消保存。') return false;
      throw e;
    }
    toast(platform === 'web' ? '已请求下载单张原声卡。' : '单张原声卡已保存。', 'ok');
  }
  const error = load.error || issue;
  return (
    <Form
      className="vc-export"
      label="保存 HTML"
      onSubmit={save}
      icon={Download}
      dirty={dirty}
      protect={dirty}
      disabled={!copy || !ready || !!error}
    >
      <div className="vc-export-sound">
        <div className="between wrap">
          <b>
            {sample ? '合成示例' : '原声选段'} · {clipLength(v)}
          </b>
          <small className="sub">只含这一小段</small>
        </div>
        {error ? (
          <div className="vc-error" role="alert">
            {error}
            <button type="button" className="link" onClick={load.retry}>
              <RotateCcw size={14} />
              重新核对
            </button>
          </div>
        ) : copy ? (
          <audio
            ref={player}
            controls
            src={copy.url}
            preload="metadata"
            aria-label="试听导出的选段"
            onLoadedMetadata={() => enable(true)}
            onError={() => setIssue('无法播放导出的选段。')}
            onPlay={(e) => {
              if (active && !document.hidden) peek();
              else e.currentTarget.pause();
            }}
          />
        ) : (
          <small role="status">
            {load.ready || load.preparing ? '正在截取原声…' : '正在核对录音 · ' + load.progress + '%'}
          </small>
        )}
        <small className="sub">试听或查看核对要点后，下次练习会注明已查看答案。</small>
      </div>
      <Field label="导出题目" hint="这里的修改只用于本次导出。">
        <textarea
          required
          rows={2}
          name="question"
          defaultValue={c.question}
          maxLength={2000}
          onChange={() => edit(true)}
        />
      </Field>
      {c.answer.trim() && (
        <label className="row vc-include">
          <input
            type="checkbox"
            checked={include}
            onChange={(e) => {
              if (e.currentTarget.checked) peek();
              select(e.currentTarget.checked);
            }}
          />
          附上卡背的核对要点
        </label>
      )}
      {include && (
        <Field label="导出要点">
          <textarea
            rows={3}
            name="back"
            value={points}
            maxLength={12000}
            onChange={(e) => {
              write(e.currentTarget.value);
              edit(true);
            }}
          />
        </Field>
      )}
      <p className="small-text sub">
        HTML
        文件未加密，有文件的人都能阅读和回听。保存前请核对题目和声音，确认可以留存这段录音。不会附加其他课堂资料。
      </p>
    </Form>
  );
}
export function exportVoice(l: Lesson, c: Card) {
  if (!c.voice?.audio) throw Error('原录音已移除。');
  pause();
  sheet('导出单张原声卡', <ExportVoice l={l} c={c} v={c.voice} />, 'm');
}
