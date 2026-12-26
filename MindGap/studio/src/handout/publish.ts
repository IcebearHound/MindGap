import type { Plan } from './plan.ts';
import { stamp } from './plan.ts';
import style from './paper.css?inline';
import player from './player.js?raw';

export type Media = { photos: Map<string, string>; audio?: string };
export type Paper = { file: Blob; main: HTMLElement };

const format = (n: number) => String(n).padStart(2, '0');

// Detached HTML document: user material is always a text node. The sole
// runnable script and stylesheet are fixed, local, non-templated assets.
export function publish(plan: Plan, media: Media): Paper {
  const doc = document.implementation.createHTMLDocument('');
  doc.documentElement.lang = 'zh-CN';
  doc.title = plan.title;
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const meta = doc.createElement('meta');
  meta.setAttribute('charset', 'utf-8');
  doc.head.prepend(meta);
  function add<K extends keyof HTMLElementTagNameMap>(parent: Element, tag: K, cls = '', text = '') {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  const policy = add(doc.head, 'meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; media-src data:; img-src data:; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'`;
  const viewport = add(doc.head, 'meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  const css = add(doc.head, 'style', '', style);
  css.setAttribute('nonce', nonce);
  const main = add(doc.body, 'main', 'folio');
  const mast = add(main, 'header', 'mast');
  const line = add(mast, 'div', 'identity');
  add(line, 'span', 'emblem');
  add(line, 'strong', '', '知隙');
  add(line, 'span', 'division', '随课讲义');
  const print = add(line, 'button', 'print', '打印 / PDF');
  print.type = 'button';
  print.hidden = true;
  add(mast, 'h1', '', plan.title);
  const stats = [plan.chapters.length + ' 个课件页', plan.total + ' 条记录'];
  if (plan.images.size) stats.push(plan.images.size + ' 张配图');
  if (media.audio) stats.push('原声 ' + stamp(plan.duration));
  add(mast, 'div', 'stats', stats.join('　·　'));

  if (media.audio) {
    if (!media.audio.startsWith('data:audio/wav;base64,')) throw Error('录音未能转换为独立片段。');
    const player = add(main, 'div', 'player');
    const info = add(player, 'div', 'track');
    add(info, 'strong', '', plan.whole ? '整段原声' : '课堂原声');
    add(info, 'span', 'state', plan.clips.length + ' 段 · 按原时间拼接');
    const audio = add(player, 'audio');
    audio.controls = true;
    audio.preload = 'metadata';
    audio.src = media.audio;
  }
  const layout = add(main, 'div', 'layout');
  const index = add(layout, 'nav', 'index');
  index.setAttribute('aria-label', '页码目录');
  add(index, 'strong', '', '目录');
  const links = add(index, 'div', 'links');
  const pages = add(layout, 'div', 'pages');
  for (const chapter of plan.chapters) {
    const number = chapter.page + 1;
    const anchor = 'page-' + number;
    const section = add(pages, 'section', 'chapter');
    section.id = anchor;
    const link = add(links, 'a', '', 'P' + number);
    link.setAttribute('href', '#' + anchor);
    const heading = add(section, 'h2');
    add(heading, 'span', 'page', 'P' + format(number));
    add(heading, 'span', 'amount', chapter.notes.length + ' 条记录');
    if (chapter.point) {
      const quote = add(section, 'aside', 'slide');
      add(quote, 'strong', '', '课件摘录');
      add(quote, 'p', '', chapter.point);
    }
    for (const note of chapter.notes) {
      const record = add(section, 'article', note.question ? 'record doubt' : 'record');
      if (note.old) record.classList.add('superseded');
      const bar = add(record, 'div', 'note-info');
      add(bar, 'b', 'kind', note.kind);
      if (note.pair) add(bar, 'span', 'visit', '对照 ' + note.pair);
      else if (note.old) add(bar, 'span', 'visit', '未附对应订正');
      add(bar, 'time', 'time', stamp(note.time));
      if (note.visit) add(bar, 'span', 'visit', '第 ' + note.visit + ' 次到本页');
      if (note.text) add(record, 'p', '', note.text);
      if (note.image) {
        const uri = media.photos.get(note.image);
        if (!uri || !/^data:image\/(?:png|jpeg);base64,/.test(uri)) throw Error('配图不完整，请重新生成。');
        const img = add(record, 'img');
        img.alt = 'P' + number + ' · ' + note.kind;
        img.src = uri;
      }
      if (note.clip) {
        const c = note.clip;
        const clip = add(record, 'div', 'snippet');
        const button = add(clip, 'button', 'play', '回听片段');
        button.hidden = true;
        button.type = 'button';
        button.dataset.at = c.at.toFixed(3);
        button.dataset.until = (c.at + c.to - c.from).toFixed(3);
        button.setAttribute('aria-pressed', 'false');
        add(clip, 'span', 'range', '原声 ' + stamp(c.from) + ' – ' + stamp(c.to));
      }
    }
  }
  add(main, 'footer', '', '知隙 MindGap　/　随课讲义');
  const script = add(doc.body, 'script', '', player);
  script.setAttribute('nonce', nonce);
  const file = new Blob(['<!doctype html>\n', doc.documentElement.outerHTML], { type: 'text/html' });
  return { file, main };
}

/** Reuse the exact article in an isolated style scope. The Studio does
 * not run a generated file or import its scripts, even for the preview. */
export function preview(host: HTMLElement, paper: Paper) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  const sheet = document.createElement('style');
  sheet.textContent = style;
  const main = document.importNode(paper.main, true);
  for (const image of main.querySelectorAll('img')) image.loading = 'lazy';
  root.replaceChildren(sheet, main);
  const audio = main.querySelector('audio');
  root.querySelectorAll('a').forEach((link) => {
    link.onclick = (event) => {
      event.preventDefault();
      root.getElementById(link.hash.slice(1))?.scrollIntoView({ block: 'start' });
    };
  });
  if (audio) {
    let active: HTMLButtonElement | undefined;
    function reset() {
      if (!active) return;
      active.textContent = '回听片段';
      active.setAttribute('aria-pressed', 'false');
      active = undefined;
    }
    for (const button of main.querySelectorAll<HTMLButtonElement>('.play')) {
      button.hidden = false;
      button.onclick = () => {
        if (active === button) {
          audio.pause();
          reset();
          return;
        }
        reset();
        active = button;
        active.textContent = '暂停片段';
        active.setAttribute('aria-pressed', 'true');
        audio.currentTime = Number(button.dataset.at);
        void audio.play().catch(() => {
          reset();
          main.querySelector('.state')!.textContent = '请用播放控件试听';
        });
      };
    }
    audio.onpause = reset;
    audio.ontimeupdate = () => {
      if (active && audio.currentTime >= Number(active.dataset.until)) {
        audio.pause();
        reset();
      }
    };
  }
  return () => {
    audio?.pause();
    root.replaceChildren();
  };
}
