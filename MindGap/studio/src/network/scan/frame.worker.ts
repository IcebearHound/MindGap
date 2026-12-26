import jsQR from 'jsqr';

// A single in-flight frame. Return just the text, never an image or decoder
// metadata. Ignore undecodable frames and continue on the next sample.
self.onmessage = (event: MessageEvent<ImageData>) => {
  const { width, height, data } = event.data;
  let text = '';
  try {
    text = jsQR(data, width, height, { inversionAttempts: 'dontInvert' })?.data ?? '';
  } catch {
    // The next frame may be in focus.
  }
  self.postMessage(text);
};
