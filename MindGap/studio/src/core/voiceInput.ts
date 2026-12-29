// Both the short check and classroom capture should exercise the same codec,
// microphone selection and encoder settings, even when a meter is unavailable.
export function voiceMime() {
  return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : 'audio/webm';
}

export function voiceInput(audio: MediaStream, mimeType = voiceMime()) {
  if (!MediaRecorder.isTypeSupported(mimeType))
    throw Error('当前浏览器不支持 WebM 录音，请使用客户端或 Chrome、Edge。');
  return new MediaRecorder(audio, { mimeType, audioBitsPerSecond: 64000 });
}

export const stopInput = (audio: MediaStream) => audio.getTracks().forEach((track) => track.stop());

export function requestInput(signal: AbortSignal) {
  // A browser can leave its permission prompt open indefinitely. Cancel now
  // and stop a late grant without starting a recorder.
  signal.throwIfAborted();
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia)
    throw Error('当前环境不支持录音，请在正式客户端或支持录音的浏览器里打开。');
  return new Promise<MediaStream>((resolve, reject) => {
    let closed = false;
    const cancel = () => {
      cleanup();
      reject(signal.aborted ? signal.reason : Error('等待麦克风授权超时，请重新开始。'));
    };
    const timeout = window.setTimeout(cancel, 90000);
    function cleanup() {
      closed = true;
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    }
    signal.addEventListener('abort', cancel, { once: true });
    navigator.mediaDevices.getUserMedia({ audio: true }).then(
      (audio) => {
        if (closed) return stopInput(audio);
        cleanup();
        resolve(audio);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
}
