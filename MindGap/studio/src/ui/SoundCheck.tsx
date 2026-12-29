import { useLayoutEffect, useRef, useState } from 'react';
import { AudioLines, Headphones, Mic, Pause, Play, RotateCcw, Square, ShieldCheck } from 'lucide-react';
import { checkMic, checkSeconds, inspectSample } from '../core/soundCheck.ts';
import { isBusy, pause, player } from '../core/media.ts';
import { isAndroid, MicPermissionError, openMicSettings } from '../core/native.ts';
import { close, sheet, toast, work } from '../core/navigation.ts';
import { data } from '../core/vault.ts';
import { Btn, ErrorLine, useLayer } from './common.tsx';
import './sound-check.css';

export function openSoundCheck() {
  if (isBusy() || data().pending) return toast('请先处理课堂录音。', 'info');
  if (player().playing) pause();
  sheet('麦克风试音', <SoundCheck />, 's');
}

export function TryMic() {
  return (
    <Btn small tone="quiet" icon={AudioLines} className="try-mic" onClick={openSoundCheck}>
      试音 5 秒
    </Btn>
  );
}

type Phase = 'ready' | 'asking' | 'live' | 'review';
type Meter = Awaited<ReturnType<typeof inspectSample>>;

function SoundCheck() {
  const id = useLayer();
  const [phase, setPhase] = useState<Phase>('ready');
  const [meter, setMeter] = useState<Meter>();
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [fraction, advance] = useState(0);
  const active = useRef<AbortController | undefined>(undefined);
  const permission = useRef(false);
  const clip = useRef<HTMLAudioElement | undefined>(undefined);
  const asking = phase === 'asking',
    live = phase === 'live',
    review = phase === 'review';

  function dispose() {
    permission.current = false;
    active.current?.abort();
    active.current = undefined;
    const audio = clip.current;
    if (audio) {
      clip.current = undefined;
      audio.onpause = audio.onplay = audio.onended = audio.ontimeupdate = audio.onerror = null;
      audio.pause();
      URL.revokeObjectURL(audio.src);
      audio.removeAttribute('src');
      audio.load();
    }
  }

  function reset() {
    dispose();
    setPhase('ready');
    setPlaying(false);
    setMeter(undefined);
    setError('');
    setDenied(false);
    advance(0);
  }

  useLayoutEffect(() => {
    const leave = () => {
      if (active.current || clip.current) reset();
    };
    const visibility = () => {
      // Android can hide the WebView while displaying its permission sheet.
      // The host separately rejects a grant after Activity.onStop.
      if (document.hidden && !(isAndroid && permission.current)) leave();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', leave);
      dispose();
    };
  }, []);

  async function begin() {
    if (asking || live || isBusy() || data().pending) return;
    reset();
    const controller = new AbortController();
    const signal = controller.signal;
    active.current = controller;
    permission.current = true;
    setPhase('asking');
    let timer: number | undefined;
    try {
      const sample = await checkMic(signal, () => {
        permission.current = false;
        const start = performance.now();
        setPhase('live');
        timer = window.setInterval(
          () => advance(Math.min(1, (performance.now() - start) / (checkSeconds * 1000))),
          100,
        );
      });
      signal.throwIfAborted();
      window.clearInterval(timer);
      const audio = new Audio();
      clip.current = audio;
      audio.ontimeupdate = () =>
        advance(
          Math.min(
            1,
            audio.currentTime /
              (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : checkSeconds),
          ),
        );
      audio.onplay = () => setPlaying(true);
      audio.onpause = () => setPlaying(false);
      audio.onended = () => {
        setPlaying(false);
        advance(0);
      };
      audio.onerror = () => {
        reset();
        setError('无法回放这段试音。请检查设备的录音格式。');
      };
      audio.src = URL.createObjectURL(sample);
      advance(0);
      setPhase('review');
      const shape = await inspectSample(sample);
      if (!signal.aborted) setMeter(shape);
    } catch (err) {
      if (signal.aborted) return;
      reset();
      setDenied(err instanceof MicPermissionError);
      setError(err instanceof Error ? err.message : '未能试音，请检查麦克风后重试。');
    } finally {
      window.clearInterval(timer);
    }
  }

  async function toggle() {
    const audio = clip.current;
    if (!audio) return;
    setError('');
    if (!audio.paused) return audio.pause();
    try {
      await audio.play();
    } catch {
      if (audio === clip.current) setError('未能回放，请再试一次。');
    }
  }

  const status = asking
    ? '等待麦克风授权'
    : live
      ? '正在试录'
      : review
        ? meter?.level === 'quiet'
          ? '几乎没有录到声音'
          : meter?.level === 'high'
            ? '部分声音接近上限'
            : '试录完成'
        : '上课前，先听听收音效果';
  const tip = asking
    ? '仅在你允许后开始，可随时取消。'
    : live
      ? '用平常说话的音量，读一句课件。'
      : review
        ? meter?.level === 'quiet'
          ? '检查静音开关和输入设备，再靠近麦克风说一句话。'
          : meter?.level === 'high'
            ? '回听时留意有无失真，必要时离麦克风远一些。'
            : '戴上耳机回听，确认人声清楚、没有明显杂音。'
        : '请先征得在场人员同意。点下方按钮后说一句话，约 5 秒自动结束。';
  const Icon = review ? Headphones : Mic;
  return (
    <div className="stack sound-check">
      <div className={'sound-stage ' + phase}>
        <span className="sound-symbol">
          <Icon size={25} aria-hidden />
        </span>
        <b role="status">{status}</b>
        {review && meter && (
          <div className="sample-wave" aria-hidden>
            {meter.peaks.map((peak, i) => (
              <i
                key={i}
                className={i < fraction * meter.peaks.length ? 'heard' : ''}
                style={{ height: Math.max(3, Math.round(100 * Math.sqrt(peak))) + '%' }}
              />
            ))}
          </div>
        )}
        {(live || (review && !meter)) && (
          <progress aria-label={live ? '试录进度' : '回放进度'} max={1} value={fraction} />
        )}
        <p>{tip}</p>
      </div>
      <div className="sample-private">
        <ShieldCheck aria-hidden size={18} />
        <span>只在本机试听，不上传、不存入课堂。退出试音或切到后台即清除。</span>
      </div>
      <ErrorLine message={error} />
      {denied && (
        <Btn
          onClick={() => {
            reset();
            work(openMicSettings);
          }}
        >
          打开应用设置
        </Btn>
      )}
      {asking || live ? (
        <Btn icon={Square} onClick={reset}>
          取消试音
        </Btn>
      ) : review ? (
        <>
          <Btn tone="accent" icon={playing ? Pause : Play} onClick={() => work(toggle)}>
            {playing ? '暂停试音' : '回听试音'}
          </Btn>
          <div className="row sample-back">
            <Btn tone="quiet" icon={RotateCcw} onClick={() => work(begin)}>
              重新试录
            </Btn>
            <Btn onClick={() => close(id)}>清除并返回</Btn>
          </div>
        </>
      ) : (
        <Btn tone="accent" icon={Mic} onClick={() => work(begin)}>
          已获同意，试录 5 秒
        </Btn>
      )}
    </div>
  );
}
