import { useEffect, useRef, useState } from 'react';
import { CameraOff, LoaderCircle, RotateCcw, ScanLine } from 'lucide-react';
import { close, ui, useUI } from '../../core/navigation.ts';
import { Btn, ErrorLine, useLayer } from '../../ui/common.tsx';
import { scan } from './camera.ts';
import type { Target } from './value.ts';
import './scan.css';

export function Live({ target, found }: { target: Target; found: (value: string) => void }) {
  const id = useLayer();
  const video = useRef<HTMLVideoElement>(null);
  const [phase, phaseTo] = useState<'starting' | 'live' | 'off'>('starting');
  const [message, report] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const active = () => ui().layers.at(-1)?.id === id;
    if (!active()) return;
    phaseTo('starting');
    report('');
    const failed = (text: string) => {
      phaseTo('off');
      report(text);
    };
    const stop = scan(video.current!, target, {
      ready: () => phaseTo('live'),
      warning: report,
      failed,
      found(value) {
        if (active()) {
          close(id);
          found(value);
        }
      },
    });
    const off = useUI.subscribe(() => {
      if (active()) return;
      stop();
      if (ui().layers.some((l) => l.id === id)) failed('扫码已暂停，摄像头已关闭。');
    });
    return () => {
      off();
      stop();
    };
  }, [id, attempt, target, found]);
  return (
    <div className="stack mg-scan">
      <div className="mg-camera" hidden={phase === 'off'}>
        <video ref={video} aria-label="实时扫码取景框" playsInline muted disablePictureInPicture />
        {phase === 'starting' ? (
          <span className="mg-opening" role="status">
            <LoaderCircle size={24} className="spin" />
            等待相机授权和画面…
          </span>
        ) : (
          <div className="mg-target" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
        )}
      </div>
      {phase === 'off' && <CameraOff size={32} className="dim" />}
      {message ? (
        <ErrorLine message={message} />
      ) : (
        <p className="row small-text">
          <ScanLine size={19} className="brand-ink" />
          完整放入框内，长码请先放大。
        </p>
      )}
      <small className="sub">只在本机识别，不保存画面。扫码后仍需你确认。</small>
      <div className="end">
        <Btn onClick={() => close(id)}>{phase === 'off' ? '返回' : '停止扫码'}</Btn>
        {phase === 'off' && (
          <Btn icon={RotateCcw} tone="accent" onClick={() => retry((a) => a + 1)}>
            重新扫码
          </Btn>
        )}
      </div>
    </div>
  );
}
