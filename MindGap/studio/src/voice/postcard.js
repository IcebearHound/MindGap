// No storage, network, imports or user-provided code. Reading, opening the
// answer and the native audio controls also work when scripting is disabled.
(() => {
  const $ = (id) => document.getElementById(id);
  const voice = $('voice');
  const reply = $('reply');
  const flip = $('flip');
  const rates = [1, 1.25, 1.5, 2, 0.75, 0.5];
  function status(text) {
    $('status').textContent = text;
    $('status').hidden = !text;
  }
  function mark() {
    const t = Number.isFinite(voice.duration) ? voice.currentTime / voice.duration : 0;
    $('elapsed').setAttribute('width', String(Math.max(0, Math.min(512, 512 * t)) || 0));
  }
  function halt() {
    voice.pause();
  }
  function typed() {
    $('clear').hidden = !reply.value;
  }
  reply.oninput = () => {
    typed();
    status('');
  };
  $('clear').onclick = () => {
    reply.value = '';
    reply.focus();
    typed();
    status('');
  };
  $('tools').hidden = $('end').hidden = false;
  $('repeat').onclick = () => {
    voice.loop = !voice.loop;
    $('repeat').setAttribute('aria-pressed', String(voice.loop));
  };
  $('speed').onclick = () => {
    voice.playbackRate = rates[(rates.indexOf(voice.playbackRate) + 1) % rates.length];
  };
  voice.onratechange = () => {
    $('speed').textContent = voice.playbackRate + '× 速度';
  };
  $('again').onclick = () => {
    voice.currentTime = 0;
    voice.play().catch(() => {
      $('message').hidden = false;
      $('message').textContent = '请用上方播放控件试听。';
    });
  };
  voice.onplay = () => {
    if (!flip.open || document.hidden) return halt();
    $('message').hidden = true;
  };
  voice.ontimeupdate = voice.onseeked = voice.onloadedmetadata = mark;
  flip.ontoggle = () => {
    if (!flip.open) halt();
    else status('');
  };
  $('redo').onclick = () => {
    halt();
    flip.open = false;
    voice.currentTime = 0;
    reply.focus();
    reply.select();
    status('再讲一遍，试着补上刚才漏掉的条件。');
  };
  $('done').onclick = () => {
    halt();
    flip.open = false;
    flip.querySelector('summary').focus();
    status('本次练习完成。下次试着换个例子讲给自己听。');
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) halt();
  });
  window.addEventListener('pagehide', halt);
  typed();
  mark();
})();
