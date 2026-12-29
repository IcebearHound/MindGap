import{i as e}from"./rolldown-runtime-COiEfhsA.js";import{Bs as t,Fa as n,Ka as r,Oo as i,Pa as a,al as o,ao as s,co as c,cr as l,eo as u,fr as d,jc as f,ko as p,na as m,oa as h,pa as g,qa as _,ro as v,rs as y,sr as b,to as x,wo as S}from"./home-Dt0R0oEQ.js";var C=e(o(),1),w=`<main>
  <header>
    <div class="logo">
      <svg aria-hidden="true" viewBox="0 0 128 128" fill="none" width="36" height="36">
        <defs><linearGradient id="iris" x1="12" y1="8" x2="112" y2="128" gradientUnits="userSpaceOnUse"><stop stop-color="#826aff"/><stop offset="1" stop-color="#4938c3"/></linearGradient></defs>
        <rect width="128" height="128" rx="34" fill="url(#iris)"/>
        <path d="M22 39c15 0 30 4 37 13v49C48 93 38 90 22 90z" fill="#fff"/>
        <path d="M106 50c-17-1-27 3-37 12v39c11-8 22-11 37-11z" fill="#e2dfff"/>
        <path d="M80 15Q82 30 96 33Q82 35 80 51Q77 35 63 33Q77 30 80 15" fill="#a4ffe2"/>
      </svg>
      <b>知隙 <span>MindGap</span></b>
    </div>
    <span class="offline"><svg aria-hidden="true"><use href="#headphones"/></svg>离线原声卡</span>
  </header>
  <article aria-labelledby="question">
    <section class="front">
      <div class="ripple" aria-hidden="true"><span></span><i></i><b></b></div>
      <div class="begin"><b>先想一想</b><span id="source"></span></div>
      <h1 id="question"></h1>
      <div class="ribbon" aria-hidden="true">
        <svg viewBox="0 0 512 36" preserveAspectRatio="none">
          <path id="waveform"/><clipPath id="position"><rect id="elapsed" width="0" height="36"/></clipPath>
          <use href="#waveform" clip-path="url(#position)"/>
        </svg>
      </div>
    </section>
    <section class="paper">
      <div class="row">
        <label for="reply">用自己的话解释</label>
        <button type="button" id="clear" hidden>清空</button>
      </div>
      <textarea id="reply" rows="3" autocomplete="off" spellcheck="false" placeholder="可以写在这里，也可以直接说出来。" maxlength="4000"></textarea>
      <details id="flip">
        <summary>
          <span><svg aria-hidden="true"><use href="#headphones"/></svg><b class="closed">翻开听原声</b><b class="open">收起原声</b></span>
          <span class="tag"><span id="duration"></span><svg aria-hidden="true"><use href="#chevron"/></svg></span>
        </summary>
        <div class="player">
          <audio id="voice" preload="metadata" controls>请用支持播放 WAV 的浏览器打开。</audio>
          <div class="buttons" id="tools" hidden>
            <button type="button" id="repeat" aria-pressed="false"><svg aria-hidden="true"><use href="#loop"/></svg>循环</button>
            <button type="button" id="speed">1× 速度</button>
            <button type="button" id="again">从头听</button>
          </div>
          <p id="message" role="status" hidden></p>
        </div>
        <section id="back" hidden>
          <h2>核对要点</h2><p id="key"></p>
        </section>
        <div class="end" id="end" hidden>
          <b>刚才讲清楚了吗？</b>
          <div class="buttons">
            <button type="button" id="redo">再想一次</button>
            <button type="button" id="done">讲清楚了</button>
          </div>
        </div>
      </details>
      <div id="status" role="status" hidden></div>
    </section>
  </article>
  <footer>可断网练习 · 回答只留在当前页面</footer>
</main>
<svg aria-hidden="true" width="0" height="0" class="symbols" fill="none" xmlns="http://www.w3.org/2000/svg">
 <symbol id="headphones" viewBox="0 0 24 24"><path d="M3 16v-4a9 9 0 0 1 18 0v4M3 14h4v7H6a3 3 0 0 1-3-3zm18 0h-4v7h1a3 3 0 0 0 3-3z"/></symbol>
 <symbol id="chevron" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></symbol>
 <symbol id="loop" viewBox="0 0 24 24"><path d="M3 12V9a4 4 0 0 1 4-4h13m-3-3 3 3-3 3m4 4v3a4 4 0 0 1-4 4H4m3 3-3-3 3-3"/></symbol>
</svg>
`,T=`:root{--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light dark;--floor:#f3f4fb;--paper:#fff;--text:#171932;--sub:#5d627b;--line:#e1e3ef;--wash:#f7f8fc;--link:#5441c6;--tint:#efedff;--mint:#94f4d7;background:var(--floor);color:var(--text);font:16px/1.65 Manrope,Segoe UI Variable Text,Noto Sans SC,PingFang SC,Microsoft YaHei UI,Microsoft YaHei,system-ui,sans-serif}@media (prefers-color-scheme:dark){:root{--lightningcss-light: ;--lightningcss-dark:initial;--floor:#10121f;--paper:#1f2134;--text:#f1f2ff;--sub:#bdc2de;--line:#3f4260;--wash:#191b2d;--link:#c1baff;--tint:#343254}}*{box-sizing:border-box}[hidden]{display:none!important}body,h1,h2,p{margin:0}body{background:radial-gradient(at 50% 0,#7164ee12,#0000 66%);min-height:100vh;padding:clamp(18px,6vh,76px) clamp(12px,4vw,44px) 18px}main{overflow-wrap:anywhere;max-width:760px;margin:auto}button,textarea{font:inherit;color:inherit}button{appearance:none;background:0 0;border:none;padding:0}button,summary{cursor:pointer;touch-action:manipulation}button:focus-visible,summary:focus-visible,audio:focus-visible,textarea:focus-visible{outline:3px solid var(--link);outline-offset:3px}header,.logo,.offline,.row,.begin,summary,summary span,.buttons,.buttons button,.end{align-items:center;display:flex}header,.row,.begin,summary,.end{justify-content:space-between;gap:10px}header,.begin,.row,summary,.end,.buttons{flex-wrap:wrap}header{padding:0 3px 22px;line-height:1.4}.logo{gap:10px;font-size:1.18rem}.logo span{color:var(--link);font-size:.87rem;font-weight:610}.offline{color:var(--sub);gap:6px;font-size:.88rem;font-weight:600}svg:not(.logo svg,.ribbon svg,.symbols){fill:none;stroke:currentColor;stroke-width:1.9px;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0;width:1.1em;height:1.1em}.symbols{position:absolute;top:0;left:0}article{background:var(--paper);--pad:clamp(21px, 5.6vw, 46px);border-radius:30px;box-shadow:0 24px 80px #16134712,0 2px 4px #16134708}.front{isolation:isolate;color:#fff;border-radius:inherit;padding:clamp(23px, 4vw, 35px) var(--pad) 25px;background:radial-gradient(at 100% 0,#6e58e0 0%,#0000 69%),linear-gradient(117deg,#211e57,#463693 74%,#423796);border-end-end-radius:0;border-end-start-radius:0;position:relative;overflow:hidden}.ripple{pointer-events:none;z-index:-1;position:absolute;inset:0;overflow:hidden}.ripple>*{aspect-ratio:1;border:1px solid #ffffff27;border-radius:50%;width:225px;position:absolute;top:-103px;right:-54px}.ripple>i{transform:scale(1.37)}.ripple>b{transform:scale(1.83)}.ripple:after{content:"";filter:blur(31px);background:#b4a4ff50;border-radius:50%;width:89px;height:89px;position:absolute;top:-15%;right:6%}.begin{color:#f1eeff;font-size:.88rem;font-weight:550}.begin b{color:var(--mint);align-items:center;gap:10px;display:flex}.begin b:before{content:"";background:var(--mint);border-radius:50%;width:8px;height:8px;box-shadow:0 0 0 5px #91f9dc1f}h1{letter-spacing:-.025em;text-wrap:balance;white-space:pre-wrap;text-wrap:pretty;max-width:98%;margin:18px 0 24px;font-size:clamp(1.34rem,4.6vw,2.12rem);line-height:1.49}h1.long{font-size:clamp(1.12rem,3.1vw,1.4rem)}.ribbon{align-items:center;width:100%;height:44px;display:flex;overflow:hidden}.ribbon svg{width:100%;height:100%;stroke:var(--mint);stroke-width:2.3px;stroke-linecap:round}.ribbon svg>path{stroke:#c0baff}.paper{padding:23px var(--pad) 30px}.row{min-height:42px;font-weight:720}#clear{min-width:44px;min-height:40px;color:var(--link);font-size:.88rem;font-weight:600}textarea{resize:vertical;background:var(--wash);border:1px solid var(--line);border-radius:15px;width:100%;max-width:100%;min-height:100px;margin:10px 0 21px;padding:13px 17px;line-height:1.7;display:block}textarea::placeholder{color:var(--sub);opacity:1}summary{color:#fff;background:#5543cc;border-radius:16px;min-height:58px;padding:12px 20px;line-height:1.45;list-style:none;box-shadow:0 5px 15px #42329d20}summary::-webkit-details-marker{display:none}summary span{gap:9px}summary .tag{color:#eeecff;font-variant-numeric:tabular-nums;font-size:.88rem;font-weight:650}details:not([open]) .open,details[open] .closed{display:none}details[open] summary .tag svg{transform:rotate(180deg)}details[open] summary{background:var(--tint);color:var(--link);box-shadow:none}details[open] .tag{color:inherit}.player{padding-block:18px 0}audio{outline-offset:3px;width:100%;min-width:0;margin:0 0 14px;display:block}.buttons{gap:9px}.buttons button{border:1px solid var(--line);background:var(--paper);border-radius:13px;justify-content:center;gap:6px;min-height:44px;padding:8px 16px;font-weight:650;line-height:1.4}.buttons button[aria-pressed=true]{background:var(--tint);color:var(--link);border-color:var(--link)}#tools{justify-content:flex-end}#tools button{padding:8px 12px;font-size:.87rem}#tools button:first-child{margin-right:auto}#done{color:#fff;background:#5340c6;border-color:#0000}#back{background:var(--wash);border-radius:15px;margin-top:22px;padding:16px 19px}h2{color:var(--link);margin-bottom:7px;font-size:.86rem}#key{white-space:pre-wrap;line-height:1.8}.end{border-top:1px solid var(--line);margin-top:23px;padding-top:19px}#status,#message{color:var(--link);margin-top:12px;font-size:.9rem}footer{text-align:center;color:var(--sub);padding:21px 0 8px;font-size:.83rem}@media (hover:hover){.buttons button:hover{border-color:var(--link);color:var(--link)}#clear:hover{text-decoration:underline}details:not([open]) summary:hover,#done:hover{background:#4634b1}}@media (width<=540px){body{padding-top:19px}header{padding:0 4px 16px}article{border-radius:23px}.front{padding-bottom:19px}h1{margin:13px 0 16px}.ribbon{height:35px}.paper{padding:13px var(--pad) 21px}textarea{margin:5px 0 17px;padding:12px}summary{min-height:52px;padding:10px 15px}.end{gap:15px}.buttons{gap:7px;width:100%}.buttons button{flex:1 0 auto}#tools button{padding:6px 9px}}@media (width<=359px){article{--pad:16px}.logo span{display:none}#tools button{font-size:.79rem}}@media (forced-colors:active){article,summary{border:1px solid buttontext}.ribbon,.ripple{display:none}}@media print{body{background:#fff;padding:0}.front{color:#111;background:0 0}.begin,.begin b,.logo span{color:#333}.ribbon,.ripple,.player,.offline,summary,.end,.buttons,footer,#clear{display:none}article{box-shadow:none;border:1px solid gray}}`,E=`// No storage, network, imports or user-provided code. Reading, opening the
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
`;async function D(e,t){let n=(e.size-44)/2;if(!Number.isInteger(n)||n<6400||n>416e3||e.type!==`audio/wav`)throw Error(`请重新截取原声。`);let[r,i]=await Promise.all([l(e,128),S(e)]),a=document.implementation.createHTMLDocument(`知隙 · 离线原声卡`);a.documentElement.lang=`zh-CN`;let o=crypto.randomUUID().replaceAll(`-`,``),s=a.createElement(`meta`);s.setAttribute(`charset`,`utf-8`),a.head.prepend(s);let c=a.createElement(`meta`);c.httpEquiv=`Content-Security-Policy`,c.content=`default-src 'none'; style-src 'nonce-`+o+`'; script-src 'nonce-`+o+`'; media-src data:; img-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;let u=a.createElement(`meta`);u.name=`viewport`,u.content=`width=device-width,initial-scale=1,viewport-fit=cover`;let f=a.createElement(`style`);f.setAttribute(`nonce`,o),f.textContent=T,a.head.append(c,u,f),a.body.innerHTML=w;let p=e=>a.getElementById(e);p(`source`).textContent=t?`合成示例`:`课堂原声`,p(`duration`).textContent=(n/16e3).toFixed(1)+` 秒`,p(`waveform`).setAttribute(`d`,d(r,128)),p(`voice`).setAttribute(`src`,`data:audio/wav;base64,`+i);let m=a.createElement(`script`);return m.setAttribute(`nonce`,o),m.textContent=E,a.body.append(m),(e,t)=>{if(!e.trim())throw Error(`请填写题目。`);p(`question`).textContent=e.trim();let n=h(e.trim());return n?p(`question`).setAttribute(`aria-label`,n):p(`question`).removeAttribute(`aria-label`),p(`question`).classList.toggle(`long`,e.trim().length>80),p(`key`).textContent=t.trim(),p(`back`).hidden=!t.trim(),new Blob([`<!doctype html>
`,a.documentElement.outerHTML],{type:`text/html`})}}var O=_();function k({l:e,c:o,v:l}){let u=r(),d=v(e=>e.layers.at(-1)?.id===u),h=(0,C.useRef)(null),g=b(e,l),[_,S]=(0,C.useState)(),[w,T]=(0,C.useState)(``),[E,k]=(0,C.useState)(!1),[A,j]=(0,C.useState)(o.answer),[M,N]=(0,C.useState)(!1),[P,F]=(0,C.useState)(!1),I=y({...e,audio:l.audio});(0,C.useEffect)(()=>{d||h.current?.pause()},[d]),(0,C.useEffect)(()=>{let e=h.current,t=()=>{document.hidden&&e?.pause()};return document.addEventListener(`visibilitychange`,t),()=>{e?.pause(),document.removeEventListener(`visibilitychange`,t)}},[_]),(0,C.useEffect)(()=>{let e=new AbortController,{signal:t}=e,n=``;S(void 0),N(!1),T(``);async function r(){if(!g.ready)return;if(!g.ready.clipped)throw Error(g.ready.limitation||`无法截取原声。`);let e=g.ready.source;t.throwIfAborted();let r=await D(e,I);t.throwIfAborted(),n=URL.createObjectURL(e),S({url:n,build:r})}return r().catch(e=>{t.aborted||T(e instanceof Error?e.message:`没有生成选段，请重试。`)}),()=>{e.abort(),n&&URL.revokeObjectURL(n)}},[g.ready,l,I]);function L(){let t=c(e.id).cards.find(e=>e.id===o.id);t&&t.voice===l&&t.support!==`solution`&&s(e.id,e=>{e.cards.find(e=>e.id===o.id).support=`solution`})}async function R(t){if(!_||!M)throw Error(`请先核对选段。`);let n=c(e.id);if(!n.cards.some(e=>e.id===o.id&&e.voice===l)||n.files!==e.files)throw Error(`课堂文件或原声卡已更新，请重新打开。`);h.current?.pause();let r=_.build(String(t.get(`question`)),E?String(t.get(`back`)??``):``);try{await p(`知隙-原声卡-`+((l.to-l.from)/10).toFixed(1)+`秒.html`,r)}catch(e){if(e instanceof Error&&e.message===`已取消保存。`)return!1;throw e}x(i===`web`?`已请求下载单张原声卡。`:`单张原声卡已保存。`,`ok`)}let z=g.error||w;return(0,O.jsxs)(n,{className:`vc-export`,label:`保存 HTML`,onSubmit:R,icon:f,dirty:P,protect:P,disabled:!_||!M||!!z,children:[(0,O.jsxs)(`div`,{className:`vc-export-sound`,children:[(0,O.jsxs)(`div`,{className:`between wrap`,children:[(0,O.jsxs)(`b`,{children:[I?`合成示例`:`原声选段`,` · `,m(l)]}),(0,O.jsx)(`small`,{className:`sub`,children:`只含这一小段`})]}),z?(0,O.jsxs)(`div`,{className:`vc-error`,role:`alert`,children:[z,(0,O.jsxs)(`button`,{type:`button`,className:`link`,onClick:g.retry,children:[(0,O.jsx)(t,{size:14}),`重新核对`]})]}):_?(0,O.jsx)(`audio`,{ref:h,controls:!0,src:_.url,preload:`metadata`,"aria-label":`试听导出的选段`,onLoadedMetadata:()=>N(!0),onError:()=>T(`无法播放导出的选段。`),onPlay:e=>{d&&!document.hidden?L():e.currentTarget.pause()}}):(0,O.jsx)(`small`,{role:`status`,children:g.ready||g.preparing?`正在截取原声…`:`正在核对录音 · `+g.progress+`%`}),(0,O.jsx)(`small`,{className:`sub`,children:`试听或查看核对要点后，下次练习会注明已查看答案。`})]}),(0,O.jsx)(a,{label:`导出题目`,hint:`这里的修改只用于本次导出。`,children:(0,O.jsx)(`textarea`,{required:!0,rows:2,name:`question`,defaultValue:o.question,maxLength:2e3,onChange:()=>F(!0)})}),o.answer.trim()&&(0,O.jsxs)(`label`,{className:`row vc-include`,children:[(0,O.jsx)(`input`,{type:`checkbox`,checked:E,onChange:e=>{e.currentTarget.checked&&L(),k(e.currentTarget.checked)}}),`附上卡背的核对要点`]}),E&&(0,O.jsx)(a,{label:`导出要点`,children:(0,O.jsx)(`textarea`,{rows:3,name:`back`,value:A,maxLength:12e3,onChange:e=>{j(e.currentTarget.value),F(!0)}})}),(0,O.jsx)(`p`,{className:`small-text sub`,children:`HTML 文件未加密，有文件的人都能阅读和回听。保存前请核对题目和声音，确认可以留存这段录音。不会附加其他课堂资料。`})]})}function A(e,t){if(!t.voice?.audio)throw Error(`原录音已移除。`);g(),u(`导出单张原声卡`,(0,O.jsx)(k,{l:e,c:t,v:t.voice}),`m`)}export{A as exportVoice};