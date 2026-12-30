import jsQR from 'jsqr';
import { localContrast } from './contrast.ts';

// A single in-flight frame. Return just the text, never an image or decoder
// metadata. Ignore undecodable frames and continue on the next sample.
self.onmessage = (event: MessageEvent<ImageData | { picture: ImageData }>) => {
  const still = 'picture' in event.data;
  const { width, height, data } = still ? event.data.picture : event.data;
  let text = '';
  try {
    const read = () =>
      jsQR(data, width, height, { inversionAttempts: still ? 'attemptBoth' : 'dontInvert' })?.data ?? '';
    text = read();
    // A valid decode always wins. Retry at most once and never infer, edit
    // or complete a payload. The recipient still validates its own format.
    if (!text && localContrast(data, width, height)) text = read();
  } catch {
    // The next frame may be in focus.
  }
  self.postMessage(text);
};
