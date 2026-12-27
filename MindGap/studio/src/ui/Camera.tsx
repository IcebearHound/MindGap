import { useEffect, useRef, useState } from 'react';
import { Camera, Image, RotateCcw } from 'lucide-react';
import { type Lesson } from '../core/model.ts';
import { clock } from '../core/time.ts';
import { currentPlace, isBusy, pause } from '../core/media.ts';
import { getLesson } from '../core/vault.ts';
import { askPhoto } from '../link/Peer.tsx';
import { Smartphone } from 'lucide-react';
import { sheet, close, work } from '../core/navigation.ts';
import { Btn, ErrorLine, Row, useLayer } from './common.tsx';
import { noteEditor, photoNote } from './Notes.tsx';

export function windowsPhoto(l: Lesson) {
  if (!isBusy()) pause();
  sheet(
    '添加课堂照片',
    <div className="stack">
      <div>
        <Row
          icon={Image}
          title="选择图片"
          sub="从这台电脑打开照片或截图"
          onClick={() => {
            close();
            photoNote(getLesson(l.id));
          }}
        />
        <Row
          icon={Smartphone}
          title="用手机拍板书"
          sub="配对后请手机回图，翻页也能对齐邀请时的位置"
          onClick={() => {
            close();
            work(askPhoto);
          }}
        />
        <Row
          icon={Camera}
          title="打开摄像头"
          sub="只预览画面，拍一张后关闭"
          onClick={() => {
            close();
            sheet('拍摄课堂照片', <CameraView lesson={l} />, 'l');
          }}
        />
      </div>
      <small className="sub">在课堂页按 Ctrl + V，也可以直接粘贴截图。</small>
    </div>,
    's',
  );
}
function CameraView({ lesson }: { lesson: Lesson }) {
  const video = useRef<HTMLVideoElement>(null);
  const layer = useLayer();
  const [status, set] = useState<'opening' | 'ready' | 'saving' | 'error'>('opening');
  const [error, warn] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let alive = true,
      stream: MediaStream | undefined;
    const screen = video.current!;
    function shutdown() {
      alive = false;
      stream?.getTracks().forEach((t) => t.stop());
      screen.srcObject = null;
    }
    function hide() {
      if (!document.hidden || !alive) return;
      shutdown();
      set('error');
      warn('窗口已切到后台，摄像头已关闭。');
    }
    async function open() {
      set('opening');
      warn('');
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (!alive) {
          shutdown();
          return;
        }
        const track = stream.getVideoTracks()[0];
        track.onended = () => {
          if (alive) {
            warn('摄像头已断开。');
            set('error');
            shutdown();
          }
        };
        screen.srcObject = stream;
        await screen.play();
        if (alive) set('ready');
      } catch (e) {
        if (!alive) return;
        warn(
          e instanceof DOMException && e.name === 'NotAllowedError'
            ? '未获得本次摄像头授权。可重试或选择已有图片。'
            : '暂时无法打开摄像头，请检查连接、占用与系统相机设置。',
        );
        set('error');
        shutdown();
      }
    }
    void open();
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      shutdown();
    };
  }, [attempt]);
  function capture() {
    const el = video.current!;
    const frame = document.createElement('canvas');
    frame.width = el.videoWidth;
    frame.height = el.videoHeight;
    const ctx = frame.getContext('2d');
    if (!ctx || !frame.width || !frame.height) {
      warn('还没有收到画面，请稍后拍摄。');
      return;
    }
    const l = getLesson(lesson.id),
      place = currentPlace(l);
    ctx.drawImage(el, 0, 0);
    set('saving');
    frame.toBlob(
      (b) => {
        if (!el.isConnected) return;
        if (!b) {
          warn('未能保存截图。请重试。');
          set('ready');
          return;
        }
        const image = new File([b], '课堂照片-' + clock(place.time).replaceAll(':', '-') + '.jpg', {
          type: b.type,
        });
        close(layer);
        noteEditor(getLesson(l.id), { image, type: 'photo', text: '课堂照片', place });
      },
      'image/jpeg',
      0.95,
    );
  }
  return (
    <div className="stack">
      <video
        ref={video}
        aria-label="摄像头预览"
        muted
        playsInline
        hidden={status === 'error'}
        style={{
          width: '100%',
          maxHeight: '53dvh',
          minHeight: 130,
          objectFit: 'contain',
          background: '#171822',
          borderRadius: 14,
        }}
      />
      <ErrorLine message={error} />
      {status === 'opening' && <p className="sub">等待摄像头授权和画面…</p>}
      <div className="between wrap">
        <Btn
          icon={Image}
          onClick={() => {
            close(layer);
            photoNote(getLesson(lesson.id));
          }}
        >
          改用图片
        </Btn>
        {status === 'error' ? (
          <Btn key="retry" icon={RotateCcw} onClick={() => retry((n) => n + 1)}>
            重试
          </Btn>
        ) : (
          <Btn key="shoot" icon={Camera} tone="accent" disabled={status !== 'ready'} onClick={capture}>
            拍一张
          </Btn>
        )}
      </div>
    </div>
  );
}
