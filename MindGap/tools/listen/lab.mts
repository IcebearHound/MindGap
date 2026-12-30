import { judge, fps, type Peak, type Print } from '../../studio/src/listen/acoustic.ts';
import { readBookmark } from '../../studio/src/listen/bookmark.ts';
import { findBookmark } from '../../studio/src/listen/marks.ts';
import { changedExample, clipFile, pcmSamples, testSignal, tick } from '../../studio/src/listen/clip.ts';
import { pair } from '../../studio/src/listen/pair.ts';
import { align, type Alignment } from '../../studio/src/listen/align.ts';
import { hz, wave } from '../../studio/src/handout/pcm.ts';
import { profile } from './sample.mts';

function node<T extends HTMLElement = HTMLElement>(id: string) {
  const el = document.getElementById(id);
  if (!el) throw Error('缺少界面元素 ' + id);
  return el as T;
}
const input = (id: string) => node<HTMLInputElement>(id);
const btn = (id: string) => node<HTMLButtonElement>(id);
const value = (id: string, s: string) => {
  node(id).textContent = s;
};
function clock(t: number) {
  const n = Math.round(t * 10);
  return String(Math.floor(n / 600)).padStart(2, '0') + ':' + ((n % 600) / 10).toFixed(1).padStart(4, '0');
}

function file(pcm: Int16Array) {
  const out = wave(pcm.length / hz);
  new Int16Array(out.buffer, 44).set(pcm);
  return new Blob([out], { type: 'audio/wav' });
}
function download(pcm: Int16Array, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file(pcm));
  a.download = '知隙-' + name + '.wav';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// The generated path and its bands accept only finite, local numeric data.
function draw(id: string, samples: Int16Array, peaks: Peak[], choice: number) {
  const wide = id === 'long-wave';
  const width = wide ? 660 : 360,
    height = wide ? 94 : 64;
  const rects = peaks
    .map(({ frame }, i) => {
      const left = (width * frame * hz) / fps / samples.length;
      const span = (width * 64 * tick) / samples.length;
      return (
        '<rect x="' +
        left +
        '" width="' +
        span +
        '" height="' +
        (height - 2) +
        '" y="1" fill="currentColor" stroke="currentColor" stroke-width="' +
        (choice === i ? '2.5' : '1.3') +
        '" rx="4" fill-opacity="' +
        (choice === i ? '.24' : '.055') +
        '"/>'
      );
    })
    .join('');
  const n = wide ? 165 : 90;
  let path = '';
  for (let i = 0; i < n; i++) {
    const left = Math.floor((i * samples.length) / n);
    const right = Math.floor(((i + 1) * samples.length) / n);
    let sum = 0;
    for (let j = left; j < right; j++) sum += samples[j] * samples[j];
    const h = Math.round(
      Math.max(
        1,
        Math.min(height / 2 - 6, height * 1.24 * Math.sqrt(Math.sqrt(sum / (right - left)) / 32768)),
      ),
    );
    path += 'M' + (i * 4 + 2) + ' ' + (height / 2 - h) + 'v' + 2 * h;
  }
  node(id).innerHTML =
    rects +
    '<path d="' +
    path +
    '" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" opacity=".89"/><path class="cursor" opacity="0" stroke="currentColor" stroke-width="3" d="M0 0V' +
    height +
    '"/>';
}
function cursor(side: 'short-wave' | 'long-wave', ratio?: number) {
  const path = node(side).querySelector('.cursor');
  if (!path) return;
  path.setAttribute('opacity', ratio === undefined ? '0' : '1');
  if (ratio !== undefined)
    path.setAttribute(
      'transform',
      'translate(' + Math.min(1, Math.max(ratio, 0)) * (side === 'long-wave' ? 660 : 360) + ' 0)',
    );
}

let active: { audio: HTMLAudioElement; key: string; url: string; label: string; step: number } | undefined;
function label(key: string, s: string) {
  btn(key).setAttribute('aria-label', s);
  if (key === 'listen') btn(key).title = s;
  else btn(key).querySelector('span')!.textContent = s;
}
function stop() {
  if (!active) return;
  const { audio, key, url, label: previous, step } = active;
  active = undefined;
  cancelAnimationFrame(step);
  audio.onended = audio.onerror = audio.onpause = null;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  URL.revokeObjectURL(url);
  btn(key).dataset.playing = 'false';
  label(key, previous);
  cursor('long-wave');
  cursor('short-wave');
}

function play(key: string, source: Blob, tick: (at: number) => void) {
  const same = active?.key === key;
  stop();
  if (same || document.hidden) return;
  value('error', '');
  const audio = new Audio();
  const url = URL.createObjectURL(source);
  const previous = btn(key).getAttribute('aria-label') || btn(key).textContent!.trim();
  active = { audio, key, url, label: previous, step: 0 };
  btn(key).dataset.playing = 'true';
  label(key, key === 'listen' ? '停止试听' : key === 'ab' ? '停止对听' : '停止原声');
  const failed = () => {
    if (active?.audio !== audio) return;
    stop();
    value('error', '无法播放，请检查浏览器的音频设置。');
  };
  audio.onended = audio.onpause = () => {
    if (active?.audio === audio) stop();
  };
  audio.onerror = failed;
  audio.src = url;
  function frame() {
    if (active?.audio !== audio) return;
    tick(audio.currentTime);
    active.step = requestAnimationFrame(frame);
  }
  void audio.play().catch(failed);
  frame();
}

function start(pcm: Int16Array, noisy: Int16Array) {
  const clean = pcm.slice(330 * tick, 394 * tick);
  const edited = changedExample(clean, pcm.subarray(48 * hz));
  const mark = readBookmark(node<HTMLTextAreaElement>('token').value);
  const crop = input('crop');
  let key = '',
    index: Print | undefined,
    track = pcm,
    query = noisy;
  let found: Peak[] = [],
    current = 0,
    part = 0;
  let timer: number | undefined;
  let panel = false;
  const isMark = () => input('mark').checked;
  const offset = () => (found[current] ? Math.round((found[current].frame * hz) / fps) : 0);
  const excerpt = () => track.subarray(offset(), offset() + query.length);
  let fit: Alignment | undefined,
    narrow = false;
  const slice = () => pair(query, excerpt(), fit?.offset ?? 0, part, narrow ? fit?.change : undefined);
  btn('zoom').onclick = () => {
    stop();
    narrow = !narrow;
    choosePart();
  };

  function choosePart() {
    const change = fit?.change;
    node('focus').hidden = !change || change.part !== part;
    if (fit && change)
      value('spot', '变化处 ' + clock(offset() / hz + Math.max(0, fit.offset) + change.first / hz));
    btn('zoom').setAttribute('aria-pressed', String(narrow));
    for (let i = 0; i < 5; i++) btn('part-' + i).setAttribute('aria-pressed', String(part === i));
    const p = slice();
    if (p) value('interval', clock(offset() / hz + p.b.from) + ' – ' + clock(offset() / hz + p.b.to));
  }
  for (let i = 0; i < 5; i++) {
    const button = document.createElement('button');
    button.id = 'part-' + i;
    button.textContent = String(i + 1);
    button.setAttribute('aria-label', '对听第 ' + (i + 1) + ' 段');
    button.onclick = () => {
      stop();
      part = i;
      narrow = false;
      choosePart();
    };
    node('parts').append(button);
  }
  function setPanel(show: boolean) {
    panel = show;
    narrow = false;
    node('pair').hidden = !show;
    btn('compare').setAttribute('aria-expanded', String(show));
    if (show) choosePart();
  }

  function show() {
    const candidate = found[current],
      multiple = found.length > 1;
    fit = candidate && !isMark() ? align(query, excerpt(), 0) : undefined;
    const review = fit?.change?.part ?? candidate?.review;
    const buttons = node('candidates');
    draw('long-wave', track, found, current);
    buttons.hidden = !multiple;
    [...buttons.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === current)));
    node('time').classList.toggle('absent', !candidate);
    value(
      'state',
      candidate
        ? multiple
          ? '找到 ' + found.length + ' 处相似声音'
          : '找到一处相似声音'
        : '片段不完整或差异过大',
    );
    value('time', candidate ? clock(candidate.frame / fps) : '没有可靠的匹配');
    value(
      'mini',
      candidate
        ? (multiple ? '共 ' + found.length + ' 处 · ' : '找到 ') + clock(candidate.frame / fps)
        : '未找到完整片段',
    );
    value(
      'help',
      !candidate
        ? '试着少剪掉几秒，让整句话留在录音里。'
        : isMark()
          ? '书签只带声音特征。听自己的录音，核对数字和条件。'
          : review !== undefined
            ? '第 ' + (review + 1) + ' 段差异较大，点「逐段对听」核对原句。'
            : multiple
              ? '两处都有这句话，选个位置试听。'
              : candidate.groups + ' / 5 段特征相似。试试「换一小段」，再逐段对听。',
    );
    node('buttons').hidden = !candidate;
    node('compare').hidden = isMark();
    part = review ?? 0;
    setPanel(false);
  }

  function match() {
    window.clearTimeout(timer);
    stop();
    const trimmed = crop.valueAsNumber;
    const repeat = input('loop').checked;
    const next = trimmed + '-' + repeat;
    const now = performance.now();
    const reused = next === key;
    if (!index || !reused) {
      const one = pcm.subarray(trimmed * tick);
      track = repeat ? new Int16Array(one.length * 2) : one;
      if (repeat) {
        track.set(one);
        track.set(one, one.length);
      }
      index = profile(track);
      key = next;
    }
    query = input('noise').checked ? noisy : input('change').checked ? edited : clean;
    const when = performance.now();
    // No text or coordinates are passed to either search entry point.
    const result = isMark() ? findBookmark(index, mark) : judge(index, profile(query));
    const elapsed = performance.now();
    found = result.peaks.slice().sort((a, b) => a.frame - b.frame);
    current = 0;
    const frameCount = index.n.toLocaleString('zh-CN');
    value('frames', 'B · ' + frameCount + ' 帧');
    value(
      'ms',
      (reused ? '复用索引' : '建索引 ' + Math.round(when - now) + ' ms') +
        '　查找 ' +
        (elapsed - when).toFixed(1) +
        ' ms',
    );
    value('end', clock(track.length / hz));
    value(
      'effect',
      isMark()
        ? '本次只用原句书签查找。试听 A 不影响书签。'
        : input('change').checked
          ? '第 3 秒起的 0.26 秒换成了另一句的声音。'
          : input('clean').checked
            ? '原句取自课堂第 33 秒，长 6.4 秒。'
            : '保留 42% 音量，再加少量底噪。',
    );
    draw('short-wave', query, [], 0);
    node('candidates').replaceChildren(
      ...found.map((p, i) => {
        const b = document.createElement('button');
        b.textContent = clock(p.frame / fps);
        b.onclick = () => {
          stop();
          current = i;
          show();
        };
        return b;
      }),
    );
    show();
  }
  function adjust(immediate: boolean) {
    stop();
    window.clearTimeout(timer);
    const label = (crop.valueAsNumber / 10).toFixed(1) + ' 秒';
    crop.setAttribute('aria-valuetext', label);
    value('cut', label);
    if (immediate) match();
    else timer = window.setTimeout(match, 80);
  }

  crop.oninput = () => adjust(false);
  crop.onchange = () => adjust(true);
  btn('reset').onclick = () => {
    crop.value = '75';
    input('loop').checked = false;
    input('noise').checked = input('piece').checked = true;
    adjust(true);
  };
  btn('remove').onclick = () => {
    crop.value = '400';
    adjust(true);
  };
  for (const el of document.querySelectorAll<HTMLInputElement>('input[type=radio],input[type=checkbox]')) {
    el.onchange = () => {
      if (el.name === 'signal') input('piece').checked = true;
      adjust(true);
    };
  }
  btn('listen').onclick = () =>
    play('listen', clipFile(query), (t) => cursor('short-wave', (t * hz) / query.length));
  btn('play').onclick = () =>
    play('play', clipFile(excerpt()), (t) => cursor('long-wave', (offset() + t * hz) / track.length));
  btn('compare').onclick = () => {
    stop();
    setPanel(!panel);
  };
  btn('ab').onclick = () => {
    const piece = slice();
    if (!piece) return;
    play('ab', piece.clip, (t) => {
      cursor('short-wave', t < piece.seconds ? ((piece.a.from + t) * hz) / query.length : undefined);
      cursor(
        'long-wave',
        t >= piece.secondAt
          ? (offset() + (piece.b.from + t - piece.secondAt) * hz) / track.length
          : undefined,
      );
    });
  };
  btn('export-a').onclick = () => download(query, '片段A');
  btn('export-b').onclick = () => download(track, '课堂B');
  btn('show-code').onclick = () => {
    const area = node<HTMLTextAreaElement>('token');
    area.hidden = !area.hidden;
    btn('show-code').setAttribute('aria-expanded', String(!area.hidden));
    value('show-code', area.hidden ? '查看书签内容' : '收起书签内容');
    if (!area.hidden) {
      area.focus();
      area.select();
    }
  };
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
  adjust(true);
}

async function load() {
  const template = node<HTMLTemplateElement>('source');
  const raw = atob(template.content.textContent!.trim());
  template.remove();
  const data = Uint8Array.from(raw, (x) => x.charCodeAt(0));
  const pcm = new Int16Array(data.buffer);
  const noisy = testSignal(pcm.slice(330 * tick, 394 * tick));
  start(pcm, pcmSamples(await noisy.arrayBuffer()));
}
void load().catch(() => value('error', '无法打开本地示例，请检查文件是否下载完整。'));
