import { isAndroid } from '../core/native.ts';
import reading from './reading.svg?inline';

// One drawing. The WebView uses a local pre-render to avoid compiling blur
// shaders on the first frame. The browser keeps the vector in the entry bundle.
export function ReadingArt() {
  return (
    <img
      className="reading-art"
      src={isAndroid ? './reading-android.png' : reading}
      alt=""
      aria-hidden="true"
      draggable={false}
      width={424}
      height={306}
    />
  );
}
export function WaveIcon() {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
      {[5, 13, 8, 18, 11, 5].map((h, i) => (
        <rect key={i} x={1 + i * 3.9} y={12 - h / 2} width="2.4" height={h} rx="1.2" />
      ))}
    </svg>
  );
}
