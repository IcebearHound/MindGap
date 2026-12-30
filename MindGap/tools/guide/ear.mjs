import QRCode from 'qrcode';
import { fps, judge } from '../../studio/src/listen/acoustic.ts';
import { readBookmark } from '../../studio/src/listen/bookmark.ts';
import { bookmark, findBookmark } from '../../studio/src/listen/marks.ts';
import { clipFile } from '../../studio/src/listen/clip.ts';
import { hz } from '../../studio/src/handout/pcm.ts';
import { example, profile } from '../listen/sample.mts';

function clock(seconds) {
  const mm = Math.floor(seconds / 60);
  return String(mm).padStart(2, '0') + ':' + (seconds - 60 * mm).toFixed(1).padStart(4, '0');
}

// A waveform of each actual edited tape. The coordinate of a highlight comes
// from the matcher. Only the self-check below knows where we cut the example.
function shape(track, positions, span) {
  const count = 144;
  const bars = Array.from({ length: count }, (_, i) => {
    const start = Math.floor((i * track.length) / count);
    const end = Math.floor(((i + 1) * track.length) / count);
    let level = 0;
    for (let p = start; p < end; p++) level += track[p] * track[p];
    const dy = Math.max(
      1,
      Math.min(28, Math.round(85 * Math.sqrt(Math.sqrt(level / (end - start)) / 32768))),
    );
    return 'M' + (i * 3 + 1.5) + ' ' + (32 - dy) + 'v' + 2 * dy;
  }).join('');
  const scale = (432 * hz) / track.length;
  const markers = positions
    .map(
      (t) =>
        '<rect x="' +
        (t * scale).toFixed(2) +
        '" y="1" width="' +
        (span * scale).toFixed(2) +
        '" height="62" rx="4" fill="#086854" fill-opacity=".18" stroke="#086854" stroke-width="1.8"/>',
    )
    .join('');
  return (
    '<svg viewBox="0 0 432 64" aria-hidden="true"><path d="' +
    bars +
    '" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.8"/>' +
    markers +
    '</svg>'
  );
}

async function playable(pcm) {
  const bytes = Buffer.from(await clipFile(pcm).arrayBuffer());
  return 'data:audio/wav;base64,' + bytes.toString('base64');
}

export async function byEar(wav) {
  const { track, phrase, noisy } = await example(wav);
  const token = bookmark(phrase);
  const mark = readBookmark(token);
  const trimmed = track.slice(7.5 * hz, 67.5 * hz);
  const loop = new Int16Array(2 * trimmed.length);
  loop.set(trimmed);
  loop.set(trimmed, trimmed.length);
  const scenarios = [
    ['full', '整段录音', track, [33], '原录音中，这句话在第 3 页。'],
    ['skip', '剪掉开头', trimmed, [25.5], '从 7.5 秒开始保留一分钟。这句话也提前了 7.5 秒。'],
    ['twice', '重复一遍', loop, [25.5, 85.5], '把裁好的录音接两遍。两处一样像，需要听上下文。'],
    ['gone', '删掉这句', track.slice(0, 25 * hz), [], '只保留前 25 秒，片段已经不在录音里了。'],
  ];
  const selectors = [],
    panels = [];
  const inputs = [profile(phrase), profile(noisy)];
  for (const [key, title, tape, expected, reason] of scenarios) {
    selectors.push(
      '<input id="ear-' +
        key +
        '" type="radio" name="recording" aria-describedby="ear-result-' +
        key +
        '"' +
        (key === 'full' ? ' checked' : '') +
        '><label for="ear-' +
        key +
        '">' +
        title +
        '</label>',
    );
    const full = profile(tape);
    const results = [...inputs.map((clip) => judge(full, clip)), findBookmark(full, mark)];
    const positions = results.map((result) =>
      result.peaks.map((match) => match.frame / fps).sort((a, b) => a - b),
    );
    if (
      positions.some(
        (times) => times.length !== expected.length || times.some((v, i) => Math.abs(expected[i] - v) > 0.02),
      )
    )
      throw Error('请核对声音定位示例 ' + key + ' ' + JSON.stringify(positions));
    const status = expected.length === 0 ? 'missing' : expected.length === 1 ? 'found' : 'multiple';
    if (results.some((result) => result.kind !== status)) throw Error('请核对声音书签的定位状态');
    const times = positions[0];
    const label = times.length ? times.map(clock).join(' 和 ') : '没有可靠的匹配';
    panels.push(
      '<output id="ear-result-' +
        key +
        '"><span>录音 · ' +
        clock(tape.length / hz) +
        '</span>' +
        shape(tape, times, phrase.length / hz) +
        '<b>' +
        label +
        '</b><span>' +
        reason +
        '</span></output>',
    );
  }
  return {
    earOptions: selectors.join(''),
    earResults: panels.join('\n'),
    earAudio: await playable(phrase),
    earNoise: await playable(noisy),
    earCode: token,
    earQr: await QRCode.toDataURL(token, {
      width: 684,
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: '#171935' },
    }),
  };
}
