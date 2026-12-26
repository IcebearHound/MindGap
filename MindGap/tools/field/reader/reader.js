const byId = (id) => document.getElementById(id);
const contents = byId('contents');
const menu = byId('menu');
const paper = byId('paper');
const articles = [...paper.children];
const pages = [...contents.querySelectorAll('button')];
const cueList = byId('cues');
const cues = [...cueList.children];
const audio = byId('sound');
const play = byId('play');
const seek = byId('seek');
const rate = byId('rate');
const follow = byId('follow');
const query = byId('query');

// Move just the target pane, without moving the other source or the whole window.
function reveal(target, pane) {
  const box = target.getBoundingClientRect();
  const view = pane.getBoundingClientRect();
  if (box.top < view.top || box.bottom > view.bottom) {
    pane.scrollTop += box.top - view.top - (view.height - box.height) / 2;
  }
}

let page = 0;
function showPage(index) {
  if (!articles[index]) return;
  page = index;
  articles.forEach((article, i) => {
    article.hidden = i !== page;
    if (i === page) pages[i].setAttribute('aria-current', 'page');
    else pages[i].removeAttribute('aria-current');
  });
  byId('page').textContent = 'P' + (page + 1) + ' / ' + pages.length;
  byId('prev').disabled = page === 0;
  byId('next').disabled = page === pages.length - 1;
  paper.scrollTop = 0;
  reveal(pages[page], contents);
}

function toggleMenu(open) {
  contents.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
  if (open) pages[page].focus();
}
menu.onclick = () => toggleMenu(!contents.classList.contains('open'));
pages.forEach((button, index) => {
  button.onclick = () => {
    showPage(index);
    if (contents.classList.contains('open')) {
      toggleMenu(false);
      menu.focus();
    }
  };
});
function closeOutside(event) {
  if (!contents.contains(event.target) && !menu.contains(event.target)) toggleMenu(false);
}
document.addEventListener('pointerdown', closeOutside);
document.addEventListener('focusin', closeOutside);
byId('prev').onclick = () => showPage(page - 1);
byId('next').onclick = () => showPage(page + 1);

// Only the SRT timecodes are tied to playback. Audio never selects a slide.
function stamp(seconds) {
  const two = (n) => String(Math.floor(n)).padStart(2, '0');
  return two(seconds / 60) + ':' + two(seconds % 60);
}
let currentCue;
function setFollow(on) {
  follow.setAttribute('aria-pressed', String(on));
  if (on && currentCue) reveal(currentCue, cueList);
}
const following = () => follow.getAttribute('aria-pressed') === 'true';
follow.onclick = () => setFollow(!following());
for (const event of ['wheel', 'touchmove']) {
  cueList.addEventListener(event, () => setFollow(false), { passive: true });
}
cueList.onpointerdown = (event) => {
  if (event.target === cueList) setFollow(false);
};
cueList.onkeydown = (event) => {
  if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) setFollow(false);
};

function syncTime() {
  if (!Number.isFinite(audio.duration)) return;
  const time = audio.currentTime;
  const elapsed = stamp(time);
  byId('elapsed').textContent = elapsed;
  seek.value = time;
  seek.setAttribute('aria-valuetext', elapsed);
  seek.parentElement.style.setProperty('--played', (time / audio.duration) * 100 + '%');
  const active = cues.find((row) => time >= +row.dataset.start && time < +row.dataset.end);
  if (active !== currentCue) {
    currentCue?.removeAttribute('aria-current');
    currentCue = active;
    if (active) {
      active.setAttribute('aria-current', 'time');
      if (following()) reveal(active, cueList);
    }
  }
}
function ready() {
  seek.max = audio.duration;
  byId('duration').textContent = stamp(audio.duration);
  syncTime();
}
function syncPlay() {
  const action = audio.paused ? '播放' : '暂停';
  play.classList.toggle('playing', !audio.paused);
  play.setAttribute('aria-label', action);
  play.title = action + '（空格）';
}
async function start() {
  byId('error').hidden = true;
  try {
    await audio.play();
  } catch (error) {
    if (error.name !== 'AbortError') byId('error').hidden = false;
  }
}
function jump(seconds) {
  audio.currentTime = Math.max(0, Math.min(seconds, audio.duration || seconds));
  syncTime();
}
audio.onloadedmetadata = ready;
audio.onerror = () => (byId('error').hidden = false);
audio.ontimeupdate = syncTime;
audio.onplay = audio.onpause = syncPlay;
if (audio.readyState) ready();
play.onclick = () => (audio.paused ? start() : audio.pause());
byId('back').onclick = () => jump(audio.currentTime - 5);
byId('forward').onclick = () => jump(audio.currentTime + 5);
rate.onchange = () => (audio.playbackRate = +rate.value);
seek.oninput = () => jump(+seek.value);
seek.onkeydown = (event) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    jump(audio.currentTime + (['ArrowLeft', 'ArrowDown'].includes(event.key) ? -1 : 1));
  }
};
cues.forEach((row) => {
  row.onclick = () => {
    jump(+row.dataset.start);
    setFollow(true);
    start();
  };
});

// Find literal occurrences in the original text, not the duplicate TOC labels.
const textBlocks = [...document.querySelectorAll('article h2, article p, #cues span')];
let hits = [];
let selected = -1;
function visit(offset) {
  if (!hits.length) return;
  hits[selected]?.classList.remove('current');
  selected = (selected + offset + hits.length) % hits.length;
  const hit = hits[selected];
  hit.classList.add('current');
  const article = hit.closest('article');
  if (article) {
    showPage(articles.indexOf(article));
    reveal(hit, paper);
  } else {
    // Let the reader inspect this line without seeking or starting the sound.
    setFollow(false);
    reveal(hit.closest('button'), cueList);
  }
  byId('count').textContent = (article ? '课件 ' : '字幕 ') + (selected + 1) + '/' + hits.length;
}
function search() {
  const word = query.value.trim();
  const pattern = new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  hits = [];
  selected = -1;
  for (const block of textBlocks) {
    const text = block.textContent;
    block.replaceChildren();
    let end = 0;
    if (word) {
      for (const match of text.matchAll(pattern)) {
        const mark = document.createElement('mark');
        mark.textContent = match[0];
        block.append(text.slice(end, match.index), mark);
        end = match.index + match[0].length;
        hits.push(mark);
      }
    }
    block.append(text.slice(end));
  }
  pages.forEach((button, i) => button.classList.toggle('match', !!articles[i].querySelector('mark')));
  byId('results').hidden = !query.value;
  document.querySelector('kbd').hidden = !!query.value;
  byId('prevHit').disabled = byId('nextHit').disabled = !hits.length;
  byId('count').textContent = '无结果';
  visit(1);
}
query.oninput = search;
byId('nextHit').onclick = () => visit(1);
byId('prevHit').onclick = () => visit(-1);
byId('clear').onclick = () => {
  query.value = '';
  search();
  query.focus();
};
document.addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  const key = event.key;
  if (key === 'Escape' && contents.classList.contains('open')) {
    toggleMenu(false);
    menu.focus();
  } else if (key === 'Escape' && query.value) {
    byId('clear').click();
  } else if (((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'f') || (key === '/' && event.target !== query)) {
    event.preventDefault();
    query.focus();
    query.select();
  } else if (event.target === query) {
    if (key === 'Enter') visit(event.shiftKey ? -1 : 1);
  } else if (!event.altKey && !event.ctrlKey && !event.metaKey && event.target !== seek && event.target !== rate) {
    if (key === 'ArrowLeft') showPage(page - 1);
    if (key === 'ArrowRight') showPage(page + 1);
    if (key === ' ' && !event.target.closest('button')) {
      event.preventDefault();
      play.click();
    }
  }
});

function reset() {
  audio.pause();
  audio.currentTime = 0;
  rate.value = '1';
  audio.playbackRate = 1;
  query.value = '';
  search();
  toggleMenu(false);
  showPage(0);
  syncTime();
  syncPlay();
  setFollow(true);
  cueList.scrollTop = contents.scrollTop = 0;
  window.scrollTo(0, 0);
}
byId('reset').onclick = reset;
reset();
