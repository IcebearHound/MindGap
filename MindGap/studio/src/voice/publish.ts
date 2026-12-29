import { encodeChunk } from '../core/native.ts';
import { spokenPrompt } from '../core/voice.ts';
import { waveform } from '../ui/waveform.ts';
import { envelope } from './cut.ts';
import markup from './postcard.html?raw';
import styles from './postcard.css?inline';
import script from './postcard.js?raw';

// Only the selected, resampled PCM and the two visible text fields enter the
// standalone file. No course title, source paths, timestamps or note history.
export async function makePostcard(wav: Blob, sample: boolean) {
  const frames = (wav.size - 44) / 2;
  if (!Number.isInteger(frames) || frames < 6400 || frames > 26 * 16000 || wav.type !== 'audio/wav')
    throw Error('请重新截取原声。');
  const [bars, bytes] = await Promise.all([envelope(wav, 128), encodeChunk(wav)]);
  const d = document.implementation.createHTMLDocument('知隙 · 离线原声卡');
  d.documentElement.lang = 'zh-CN';
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const charset = d.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  d.head.prepend(charset);
  const policy = d.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content =
    "default-src 'none'; style-src 'nonce-" +
    nonce +
    "'; script-src 'nonce-" +
    nonce +
    "'; media-src data:; img-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  const viewport = d.createElement('meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width,initial-scale=1,viewport-fit=cover';
  const style = d.createElement('style');
  style.setAttribute('nonce', nonce);
  style.textContent = styles;
  d.head.append(policy, viewport, style);
  d.body.innerHTML = markup;
  const $ = (id: string) => d.getElementById(id)!;
  $('source').textContent = sample ? '合成示例' : '课堂原声';
  $('duration').textContent = (frames / 16000).toFixed(1) + ' 秒';
  $('waveform').setAttribute('d', waveform(bars, 128));
  $('voice').setAttribute('src', 'data:audio/wav;base64,' + bytes);
  const runner = d.createElement('script');
  runner.setAttribute('nonce', nonce);
  runner.textContent = script;
  d.body.append(runner);
  return (question: string, back: string) => {
    if (!question.trim()) throw Error('请填写题目。');
    $('question').textContent = question.trim();
    const spoken = spokenPrompt(question.trim());
    if (spoken) $('question').setAttribute('aria-label', spoken);
    else $('question').removeAttribute('aria-label');
    $('question').classList.toggle('long', question.trim().length > 80);
    $('key').textContent = back.trim();
    $('back').hidden = !back.trim();
    return new Blob(['<!doctype html>\n', d.documentElement.outerHTML], { type: 'text/html' });
  };
}
