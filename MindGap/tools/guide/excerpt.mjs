// Package only the two approved cues around the marker. Derive every bar
// from the same PCM samples as the playable clip, without browser scripts.
export function excerpt(wav, sample) {
  const source = JSON.parse(
    sample
      .trim()
      .replace(/^window\.MGSample\s*=\s*/, '')
      .replace(/;$/, ''),
  );
  const first = source.cues.findIndex((cue) => cue.start < 48 && cue.end > 48);
  const a = source.cues[first],
    b = source.cues[first + 1];
  if (
    !a ||
    !b ||
    a.start < 45 ||
    a.end > b.start ||
    b.end < 60 ||
    b.end > 61 ||
    !a.text.includes('左连接') ||
    !b.text.includes('课程号')
  ) {
    throw Error('请核对第 48 秒前后的两句课堂字幕。');
  }
  const rate = wav.readUInt32LE(24);
  if (
    wav.toString('ascii', 0, 4) !== 'RIFF' ||
    wav.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
    wav.readUInt32LE(16) !== 16 ||
    wav.readUInt16LE(20) !== 1 ||
    wav.readUInt16LE(22) !== 1 ||
    rate !== 22050 ||
    wav.readUInt16LE(32) !== 2 ||
    wav.readUInt16LE(34) !== 16 ||
    wav.toString('ascii', 36, 40) !== 'data' ||
    wav.readUInt32LE(40) !== wav.length - 44
  ) {
    throw Error('课堂录音的格式已改变，请重新核对选段。');
  }
  const start = Math.round(a.start * rate),
    end = Math.round(b.end * rate);
  const pcm = wav.subarray(44 + start * 2, 44 + end * 2);
  if (pcm.length !== (end - start) * 2) throw Error('课堂录音缺少选段。');
  const clip = Buffer.concat([wav.subarray(0, 44), pcm]);
  clip.writeUInt32LE(clip.length - 8, 4);
  clip.writeUInt32LE(pcm.length, 40);
  const bars = Array.from({ length: 96 }, (_, i) => {
    const left = Math.floor(((end - start) * i) / 96);
    const right = Math.floor(((end - start) * (i + 1)) / 96);
    let sum = 0;
    for (let n = left; n < right; n++) sum += pcm.readInt16LE(n * 2) ** 2;
    return Math.sqrt(sum / (right - left));
  });
  const peak = Math.max(...bars);
  if (!peak) throw Error('课堂选段没有音频信号。');
  const path = bars
    .map((value, i) => {
      const h = Math.max(1, Math.round(22 * (value / peak) ** 0.67));
      return 'M' + (4 * i + 2) + ' ' + (26 - h) + 'v' + 2 * h;
    })
    .join('');
  const escape = (line) => line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return {
    voice: 'data:audio/wav;base64,' + clip.toString('base64'),
    waveform: path,
    marker: ((384 * (48 * rate - start)) / (end - start)).toFixed(2),
    firstCue: escape(a.text),
    secondCue: escape(b.text),
  };
}
