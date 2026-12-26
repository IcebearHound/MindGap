(() => {
  const print = document.querySelector('.print');
  print.hidden = false;
  print.onclick = () => window.print();
  const audio = document.querySelector('audio');
  if (!audio) return;
  const label = document.querySelector('.state');
  const initial = label.textContent;
  let active = null;
  function reset() {
    if (active) {
      active.setAttribute('aria-pressed', 'false');
      active.textContent = '回听片段';
    }
    active = null;
    label.textContent = initial;
  }
  function stop() {
    audio.pause();
    reset();
  }
  for (const button of document.querySelectorAll('.play')) {
    button.hidden = false;
    button.onclick = () => {
      if (active === button) return stop();
      reset();
      active = button;
      button.setAttribute('aria-pressed', 'true');
      button.textContent = '暂停片段';
      label.textContent = button.nextElementSibling.textContent;
      audio.currentTime = Number(button.dataset.at);
      audio.play().catch(() => {
        if (active === button) {
          reset();
          label.textContent = '请用播放控件试听';
        }
      });
    };
  }
  function check() {
    if (active && audio.currentTime >= Number(active.dataset.until)) stop();
  }
  audio.addEventListener('timeupdate', check);
  audio.addEventListener('pause', reset);
  audio.addEventListener('ended', reset);
  audio.addEventListener('error', () => {
    reset();
    label.textContent = '此浏览器无法播放原声';
  });
})();
