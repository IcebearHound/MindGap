import { readValue, type Target } from './value.ts';

type Feedback = {
  ready: () => void;
  warning: (message: string) => void;
  failed: (message: string) => void;
  found: (text: string) => void;
};
const lost = '摄像头已断开。请检查设备连接后再试。';
const unavailable = '暂时无法打开摄像头。请检查系统相机设置，或改用图片。';
const decoderError = '无法启动扫码识别，请检查网络或改用图片。';
export function cameraMessage(error: unknown) {
  switch ((error as { name?: string })?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '未获得摄像头权限。请在系统或浏览器设置中允许使用摄像头。';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return '没有找到可用摄像头。请连接摄像头，或改用图片。';
    case 'NotReadableError':
    case 'AbortError':
      return '摄像头被占用或未能启动。请关闭使用相机的其他应用后再试。';
    default:
      return unavailable;
  }
}

// Only called after the explicit scan button. The owner must dispose this
// session even if the browser has not resolved its permission prompt yet.
export function scan(video: HTMLVideoElement, target: Target, feedback: Feedback) {
  let live = true,
    stream: MediaStream | undefined,
    worker: Worker | undefined;
  let next: number,
    timeout: number,
    warning: number,
    frame = 0;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  const ended = () => stop(lost);
  const hidden = () => stop('已离开扫码界面，摄像头已关闭。');
  const visibility = () => {
    if (document.hidden) hidden();
  };
  // A native permission prompt can blur its parent before granting access.
  const blur = () => {
    if (stream) hidden();
  };
  function stop(message?: string) {
    if (!live) return;
    live = false;
    clearTimeout(timeout);
    clearTimeout(next);
    clearTimeout(warning);
    document.removeEventListener('visibilitychange', visibility);
    document.removeEventListener('freeze', hidden);
    window.removeEventListener('pagehide', hidden);
    window.removeEventListener('blur', blur);
    window.removeEventListener('mg-closing', hidden);
    video.removeEventListener('error', ended);
    if (worker) {
      worker.terminate();
      worker = undefined;
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        track.removeEventListener('ended', ended);
        track.stop();
      }
      stream = undefined;
    }
    video.pause();
    video.srcObject = null;
    canvas.width = 0;
    canvas.height = 0;
    if (message) feedback.failed(message);
  }
  function sample() {
    if (!live || !ctx || !worker) return;
    if (document.hidden) {
      hidden();
      return;
    }
    const width = video.videoWidth,
      height = video.videoHeight,
      side = Math.min(width, height);
    if (video.readyState < 2 || !side) {
      next = window.setTimeout(sample, 180);
      return;
    }
    try {
      // Try the whole visible square first. If it failed, sample its middle
      // at 2x scale on the next frame, then use the full, denser square for
      // long offers. Never change the actual camera zoom or queue frames.
      const phase = ++frame % 3;
      const source = phase === 2 ? Math.floor(side / 2) : side;
      const n = Math.min(side, phase === 0 ? 1200 : 720);
      if (canvas.width !== n) canvas.width = canvas.height = n;
      ctx.drawImage(video, (width - source) / 2, (height - source) / 2, source, source, 0, 0, n, n);
      const image = ctx.getImageData(0, 0, n, n);
      worker.postMessage(image, [image.data.buffer]);
    } catch {
      stop('无法读取摄像头画面，请改用二维码图片。');
    }
  }
  function decoded(event: MessageEvent<string>) {
    if (!live) return;
    if (document.hidden) {
      hidden();
      return;
    }
    if (event.data) {
      let text = '';
      try {
        text = readValue(event.data, target);
      } catch (error) {
        feedback.warning(error instanceof Error ? error.message : '请重新对准知隙二维码。');
        clearTimeout(warning);
        warning = window.setTimeout(() => feedback.warning(''), 2600);
      }
      if (text) {
        stop();
        feedback.found(text);
        return;
      }
    }
    next = window.setTimeout(sample, 180);
  }
  async function start() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      stop('实时扫码需要支持摄像头的安全页面，请用 HTTPS 打开或选择图片。');
      return;
    }
    if (document.hidden) {
      hidden();
      return;
    }
    if (!ctx) {
      stop('此设备无法读取图像，请改为手动输入。');
      return;
    }
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('freeze', hidden);
    window.addEventListener('pagehide', hidden);
    window.addEventListener('blur', blur);
    window.addEventListener('mg-closing', hidden);
    timeout = window.setTimeout(
      () => stop('一分钟内没有识别到所需二维码，扫码已停止。请在另一端放大后重试。'),
      60000,
    );
    try {
      const source = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (!live) {
        for (const track of source.getTracks()) track.stop();
        return;
      }
      stream = source;
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState === 'ended') {
        ended();
        return;
      }
      track.addEventListener('ended', ended);
      video.addEventListener('error', ended);
      video.srcObject = stream;
      await video.play();
    } catch (error) {
      stop(cameraMessage(error));
      return;
    }
    if (!live) return;
    try {
      worker = new Worker(new URL('./frame.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = (e) => {
        e.preventDefault();
        stop(decoderError);
      };
      worker.onmessageerror = () => stop(decoderError);
      worker.onmessage = decoded;
    } catch {
      stop(decoderError);
      return;
    }
    feedback.ready();
    sample();
  }
  void start();
  return () => stop();
}
